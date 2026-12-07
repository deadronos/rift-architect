import { TICK_SECONDS } from '../src/engine/data';
import { exportSaveString, importSaveString } from '../src/engine/persistence';
import { createPlayerActionHandler } from '../src/engine/playerActions';
import { createInitialGameState, createSimWorld, stepSimulation } from '../src/engine/simulation';
import { createSimulationDriver, type SimulationEvent } from '../src/engine/simulationDriver';
import { computeItemScore, xpRequiredForLevel } from '../src/engine/stats';
import type { GameState } from '../src/engine/types';

function seededRandom(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), seed | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function withSeed<T>(seed: number, run: () => T): T {
  const random = Math.random;
  Math.random = seededRandom(seed);
  try {
    return run();
  } finally {
    Math.random = random;
  }
}

function snapshotRewards(state: GameState) {
  let totalXp = state.xp;
  for (let level = 1; level < state.level; level++) totalXp += xpRequiredForLevel(level);
  return { xp: totalXp, salvage: state.salvageShards, rift: state.riftShards };
}

function integrateRewards(before: ReturnType<typeof snapshotRewards>, state: GameState) {
  const after = snapshotRewards(state);
  return {
    xp: after.xp - before.xp,
    salvage: after.salvage - before.salvage,
    rift: after.rift - before.rift,
  };
}

function prepareGear(runtime: { state: GameState; world: ReturnType<typeof createSimWorld> }) {
  const act = createPlayerActionHandler(runtime);
  const { state } = runtime;
  const { weights } = state.lootFilter;
  for (const item of state.inventory.slice()) {
    const equipped = state.equipment[item.slot];
    if (
      item.requiredLevel <= state.level &&
      (!equipped || computeItemScore(item, weights) > computeItemScore(equipped, weights))
    ) {
      act(['equipItem', item.id]);
    }
  }
  act(['salvageAllNonUnique']);
  act(['unlockFilterTier', 1]);
}

function prepareCheckpoints() {
  const state = createInitialGameState();
  state.ecoMode = true;
  const runtime = { state, world: createSimWorld(state) };
  const checkpoints: GameState[] = [];
  for (const target of [5, 17, 30]) {
    const deadline = state.tick + 18000 / TICK_SECONDS;
    let floor = state.floor;
    while (state.floor < target && state.tick < deadline) {
      stepSimulation(state, runtime.world);
      if (state.floor !== floor) {
        floor = state.floor;
        prepareGear(runtime);
      }
    }
    if (state.floor !== target) throw new Error(`Checkpoint F${target} stalled at F${state.floor}`);
    checkpoints.push(importSaveString(exportSaveString(state)));
  }
  return checkpoints;
}

function advanceFarm(
  runtime: { state: GameState; world: ReturnType<typeof createSimWorld> },
  until: (clears: number) => boolean,
) {
  const { state } = runtime;
  let clears = 0;
  let drops = 0;
  for (let tick = 0; !until(clears); tick++) {
    if (tick >= (13 * 3600) / TICK_SECONDS)
      throw new Error('Farm simulation did not finish in 13 hours');
    const before = runtime.world.floorItemsAcc;
    const floorStartedAt = state.floorStartedAtTick;
    const deaths = state.totalDeaths;
    stepSimulation(state, runtime.world);
    if (state.floorStartedAtTick !== floorStartedAt && state.totalDeaths === deaths) {
      clears++;
      drops += state.certifiedClears.at(-1)!.itemsDropped - before;
    } else if (state.totalDeaths === deaths) {
      drops += runtime.world.floorItemsAcc - before;
    }
  }
  return { clears, drops };
}

function measureOffline(state: GameState, elapsedSeconds: number) {
  const events: SimulationEvent[] = [];
  const driver = createSimulationDriver(
    (event) => events.push(event),
    () => ({ wallMs: 0, monotonicMs: 0 }),
    () => {
      throw new Error('Unexpected queued simulation');
    },
  );
  driver.receive({
    type: 'init',
    state: importSaveString(exportSaveString(state)),
    elapsedSeconds,
    visible: false,
  });
  const result = events.find((event) => event.type === 'offline-progress');
  const checkpoint = events.find((event) => event.type === 'checkpoint');
  if (!result || !checkpoint?.save) throw new Error('No saved offline progress');
  const gains = integrateRewards(snapshotRewards(state), checkpoint.state);
  if (
    gains.xp !== result.report.xpGained ||
    gains.salvage !== result.report.salvageShardsGained ||
    gains.rift !== result.report.riftShardsGained ||
    checkpoint.state.floor - state.floor !== result.report.floorsAdvanced
  ) {
    throw new Error('Offline report does not match the saved state');
  }
  return result.report;
}

export function runOfflineEconomyBenchmark() {
  const checkpoints = withSeed(46, prepareCheckpoints);
  return checkpoints.map((push) => {
    const farm = withSeed(460, () => {
      const state = structuredClone(push);
      const runtime = { state, world: createSimWorld(state) };
      createPlayerActionHandler(runtime)(['setFloorMode', 'farm', push.floor - 1]);
      advanceFarm(runtime, (clears) => clears === 3);
      return state;
    });

    return {
      pushFloor: push.floor,
      farmFloor: farm.floor,
      pushLevel: push.level,
      farmLevel: farm.level,
      results: withSeed(461, () => {
        const state = structuredClone(farm);
        const runtime = { state, world: createSimWorld(state) };
        const before = snapshotRewards(state);
        const start = state.tick;
        let drops = 0;
        let clears = 0;
        return [1, 12].map((hours) => {
          const interval = advanceFarm(
            runtime,
            () => state.tick - start >= (hours * 3600) / TICK_SECONDS,
          );
          drops += interval.drops;
          clears += interval.clears;
          return {
            hours,
            live: { ...integrateRewards(before, state), drops, clears },
            push: withSeed(462, () => measureOffline(push, hours * 3600)),
            farm: withSeed(462, () => measureOffline(farm, hours * 3600)),
          };
        });
      }),
    };
  });
}
