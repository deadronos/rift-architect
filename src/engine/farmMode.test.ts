import { describe, expect, it } from 'vitest';
import { PRESTIGE_UNLOCK_FLOOR } from './data';
import { exportSaveString, importSaveString } from './persistence';
import { createPlayerActionHandler } from './playerActions';
import {
  computeOfflineProgress,
  createInitialGameState,
  createSimWorld,
  stepSimulation,
} from './simulation';
import { createSimulationDriver, type SimulationEvent } from './simulationDriver';

const rng = () => 0.5;

function run() {
  const state = createInitialGameState();
  const runtime = { state, world: createSimWorld(state, rng) };
  const act = createPlayerActionHandler(runtime);

  function clearFloor() {
    const { world } = runtime;
    world.enemies = [];
    world.floorData.bossDefeated = true;
    world.hero.x = world.floorData.portalPos.x;
    world.hero.z = world.floorData.portalPos.z;
    stepSimulation(state, world, rng);
  }

  return { state, runtime, act, clearFloor };
}

describe('rift floor modes', () => {
  it('only allows cleared floors, and resumes pushing at the seasonal frontier', () => {
    const { state, runtime, act, clearFloor } = run();
    act(['setFloorMode', 'farm', 1]);
    expect(state.floorMode).toBe('push');
    clearFloor();
    clearFloor();
    act(['setFloorMode', 'farm', 3]);
    expect(state.floorMode).toBe('push');
    runtime.world.hero.hp = 5;
    runtime.world.hero.barrier = 7;
    runtime.world.hero.buffs.hasteTicks = 3;
    runtime.world.hero.skillCooldowns.health_potion = 25;
    state.floorDeaths = 2;
    act(['setFloorMode', 'farm', 1]);
    expect(state).toMatchObject({
      floorMode: 'farm',
      floor: 1,
      maxFloorThisSeason: 3,
      floorDeaths: 2,
    });
    expect(runtime.world.hero).toMatchObject({
      hp: 5,
      barrier: 7,
      buffs: { hasteTicks: 3 },
      skillCooldowns: { health_potion: 25 },
    });
    act(['setFloorMode', 'farm', 2]);
    expect(runtime.world.floorData.floorNumber).toBe(2);
    act(['setFloorMode', 'push']);
    expect(runtime.world.floorData.floorNumber).toBe(3);
    clearFloor();
    expect(state).toMatchObject({ floorMode: 'push', floor: 4, maxFloorThisSeason: 4 });
  });

  it('restarts the same floor with certified clears, streak and mods', () => {
    const { state, runtime, act, clearFloor } = run();
    clearFloor();
    act(['setFloorMode', 'farm', 1]);
    act(['activateRiftMod', 'dense_floors']);
    state.streak = 38;
    for (let i = 0; i < 3; i++) clearFloor();

    expect(state).toMatchObject({ floor: 1, streak: 40, activeRiftMods: ['dense_floors'] });
    const farmClears = state.certifiedClears.filter((clear) => clear.mode === 'farm');
    expect(farmClears.map((clear) => clear.floor)).toEqual([1, 1, 1]);
    expect(runtime.world.floorData.bossDefeated).toBe(false);
    expect(runtime.world.enemies.length).toBeGreaterThan(0);
    expect(importSaveString(exportSaveString(state))).toMatchObject({
      floorMode: 'farm',
      floor: 1,
      streak: 40,
      activeRiftMods: ['dense_floors'],
    });
    act(['setFloorMode', 'push']);
    expect(computeOfflineProgress(state, 60, rng)).toBeNull();
  });

  it('earns offline rewards from matching Farm clears without advancing or fabricating certification', () => {
    const { state, runtime, act, clearFloor } = run();
    clearFloor();
    clearFloor();
    clearFloor();
    act(['setFloorMode', 'farm', 3]);
    expect(computeOfflineProgress(state, 60, rng)).toBeNull();

    runtime.world.floorXpAcc = 27;
    clearFloor();
    runtime.world.floorXpAcc = 33;
    clearFloor();
    const history = [...state.certifiedClears];
    const report = computeOfflineProgress(state, 60, rng);
    expect(report).toMatchObject({ rewardEquivalentClears: 6, floorsAdvanced: 0, xpGained: 120 });
    expect(state).toMatchObject({
      floor: 3,
      maxFloorThisSeason: 4,
      streak: 20,
      certifiedClears: history,
    });
  });

  it('retains the last three Push records through Farm clears and save reload', () => {
    const { state, runtime, act, clearFloor } = run();
    for (let i = 0; i < 3; i++) clearFloor();
    act(['setFloorMode', 'farm', 1]);
    for (let i = 0; i < 4; i++) {
      runtime.world.floorXpAcc = 500;
      clearFloor();
    }
    runtime.state = importSaveString(exportSaveString(state));
    act(['setFloorMode', 'push']);
    expect(runtime.state.certifiedClears).toHaveLength(6);
    expect(computeOfflineProgress(runtime.state, 60, rng)).toMatchObject({
      rewardEquivalentClears: 3,
      floorsAdvanced: 3,
      xpGained: 0,
    });
  });

  it('leaves analytically skipped floors ineligible after saving and clearing a higher floor', () => {
    const { state, runtime, act, clearFloor } = run();
    clearFloor();
    clearFloor();
    clearFloor();
    computeOfflineProgress(state, 60, rng);
    expect(state.floor).toBe(7);
    runtime.world = createSimWorld(state, rng);
    clearFloor();
    runtime.state = importSaveString(exportSaveString(state));
    act(['setFloorMode', 'farm', 6]);
    expect(runtime.state.floorMode).toBe('push');
    act(['setFloorMode', 'farm', 7]);
    expect(runtime.state).toMatchObject({ floorMode: 'farm', floor: 7 });
  });

  it('replays a pending mode change once and immediately publishes later floor changes', () => {
    const { state, clearFloor } = run();
    clearFloor();
    const events: SimulationEvent[] = [];
    const driver = createSimulationDriver(
      (event) => events.push(structuredClone(event)),
      () => ({ wallMs: 1000, monotonicMs: 0 }),
      () => {
        throw new Error('No replay continuation expected');
      },
    );
    driver.receive({
      type: 'init',
      state,
      elapsedSeconds: 0,
      visible: true,
      pendingMutations: [{ type: 'action', mutationId: 1, action: ['setFloorMode', 'farm', 1] }],
    });
    expect(events.at(-1)).toMatchObject({
      type: 'checkpoint',
      appliedMutationId: 1,
      save: true,
      state: { floorMode: 'farm', floor: 1 },
    });

    driver.receive({ type: 'action', mutationId: 2, action: ['setFloorMode', 'push'] });
    expect(events.at(-2)?.type).toBe('render');
    expect(events.at(-1)).toMatchObject({ type: 'checkpoint', hud: { floorNumber: 2 } });
    driver.receive({ type: 'action', mutationId: 1, action: ['setFloorMode', 'farm', 1] });
    expect(events.at(-1)).toMatchObject({
      type: 'checkpoint',
      appliedMutationId: 2,
      save: true,
      state: { floorMode: 'push', floor: 2 },
    });
  });

  it('resets farm eligibility and returns to Push when a new season starts', () => {
    const { state, act, clearFloor } = run();
    clearFloor();
    act(['setFloorMode', 'farm', 1]);
    state.maxFloorThisSeason = PRESTIGE_UNLOCK_FLOOR;
    act(['performPrestige', state.heroClass]);
    act(['setFloorMode', 'farm', 1]);
    expect(state).toMatchObject({
      season: 2,
      floorMode: 'push',
      floor: 1,
      maxFloorThisSeason: 1,
      clearedFloorRanges: [],
      certifiedClears: [],
    });
  });

  it('defaults legacy saves to Push and uses certification to bound inferred cleared floors', () => {
    const { state, clearFloor } = run();
    clearFloor();
    clearFloor();
    clearFloor();
    computeOfflineProgress(state, 60, rng);
    const legacy = { ...state, floorMode: undefined, clearedFloorRanges: undefined };
    const imported = importSaveString(btoa(JSON.stringify({ v: 1, state: legacy })));
    const runtime = { state: imported, world: createSimWorld(imported, rng) };
    const act = createPlayerActionHandler(runtime);
    expect(imported.floorMode).toBe('push');
    act(['setFloorMode', 'farm', 4]);
    expect(imported.floorMode).toBe('push');
    act(['setFloorMode', 'farm', 1]);
    expect(imported).toMatchObject({ floorMode: 'farm', floor: 1 });
  });
});
