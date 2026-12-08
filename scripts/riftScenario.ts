import { TICK_MS } from '../src/engine/data';
import { observeLootReceipts } from '../src/engine/lootReceiptObserver';
import { exportSaveString, importSaveString } from '../src/engine/persistence';
import { isSeed } from '../src/engine/random';
import { createInitialGameState, rebuildSimWorld, stepSimulation } from '../src/engine/simulation';
import type { GambitSlot, GameState, LootFilterConfig } from '../src/engine/types';

type Rules = { gambits?: GambitSlot[]; filter?: Partial<LootFilterConfig> };
export interface SimulationOptions extends Rules {
  seed: number;
  count: number;
  maxSeconds: number;
  save?: string;
  compare?: Rules;
}

function prepareState(seed: number, baseline: GameState | undefined, rules: Rules): GameState {
  const state = baseline
    ? { ...structuredClone(baseline), rngState: seed }
    : createInitialGameState({ seed, savedAt: 0 });
  if (rules.gambits !== undefined || rules.filter !== undefined) {
    // Reuse save validation/migration instead of applying raw rules to the simulation.
    const options = structuredClone(rules);
    state.gambits = options.gambits ?? state.gambits;
    if (options.filter) {
      state.lootFilter = {
        ...state.lootFilter,
        ...options.filter,
        autoSalvageRarities: {
          ...state.lootFilter.autoSalvageRarities,
          ...options.filter.autoSalvageRarities,
        },
        weights: { ...state.lootFilter.weights, ...options.filter.weights },
      };
    }
    return importSaveString(exportSaveString(state, 0));
  }
  return state;
}

function trial(state: GameState, maxTicks: number) {
  state.ecoMode = true;
  state.paused = false;
  const before = {
    tick: state.tick,
    deaths: state.totalDeaths,
    riftShards: state.riftShards,
    salvageShards: state.salvageShards,
    itemsSalvaged: state.totalItemsSalvaged,
  };
  const lastClear = state.certifiedClears.at(-1);
  let kept = 0;
  let queued = 0;
  let lost = 0;
  const stop = observeLootReceipts(state, (outcome) => {
    if (outcome === 'kept' || outcome === 'equipped') kept++;
    if (outcome === 'queued_overflow') queued++;
    if (outcome === 'lost') lost++;
  });
  const world = rebuildSimWorld(state);
  try {
    let ticks = 0;
    while (state.certifiedClears.at(-1) === lastClear && ticks++ < maxTicks) {
      stepSimulation(state, world);
    }
    return {
      ticks: state.tick - before.tick,
      clears: Number(state.certifiedClears.at(-1) !== lastClear),
      deaths: state.totalDeaths - before.deaths,
      riftShards: state.riftShards - before.riftShards,
      salvageShards: state.salvageShards - before.salvageShards,
      itemsKept: kept,
      itemsQueued: queued,
      itemsLost: lost,
      itemsSalvaged: state.totalItemsSalvaged - before.itemsSalvaged,
    };
  } finally {
    stop();
  }
}

function runTrials(options: SimulationOptions, baseline: GameState | undefined, rules: Rules) {
  const totals = {
    ticks: 0,
    clears: 0,
    deaths: 0,
    riftShards: 0,
    salvageShards: 0,
    itemsKept: 0,
    itemsQueued: 0,
    itemsLost: 0,
    itemsSalvaged: 0,
  };
  const maxTicks = Math.floor((options.maxSeconds * 1000) / TICK_MS);
  for (let i = 0; i < options.count; i++) {
    // Odd increment permutes the uint32 seed space and keeps pairs aligned in A/B mode.
    const seed = (options.seed + Math.imul(i, 0x9e3779b9)) >>> 0;
    const result = trial(prepareState(seed, baseline, rules), maxTicks);
    for (const key of Object.keys(totals) as (keyof typeof totals)[]) totals[key] += result[key];
  }
  const seconds = (totals.ticks * TICK_MS) / 1000;
  return {
    ...totals,
    seconds,
    timeouts: options.count - totals.clears,
    floorsPerHour: Number(((totals.clears * 3600) / seconds).toFixed(2)),
  };
}

export function simulateRifts(options: SimulationOptions) {
  if (
    !isSeed(options.seed) ||
    !Number.isInteger(options.count) ||
    options.count < 1 ||
    options.count > 10_000 ||
    !Number.isInteger(options.maxSeconds) ||
    options.maxSeconds < 1 ||
    options.maxSeconds > 3600
  ) {
    throw new Error('Use a uint32 seed, 1–10,000 trials, and 1–3,600 seconds per trial.');
  }
  const baseline = options.save === undefined ? undefined : importSaveString(options.save);
  const a = runTrials(options, baseline, options);
  return {
    seed: options.seed,
    trials: options.count,
    maxSecondsPerTrial: options.maxSeconds,
    startFloor: baseline?.floor ?? 1,
    a,
    ...(options.compare && {
      comparison: compare(a, runTrials(options, baseline, { ...options, ...options.compare })),
    }),
  };
}

function compare(a: ReturnType<typeof runTrials>, b: ReturnType<typeof runTrials>) {
  const delta = Object.fromEntries(
    (Object.keys(a) as (keyof typeof a)[]).map((key) => [
      key,
      Number((b[key] - a[key]).toFixed(2)),
    ]),
  );
  return { b, delta };
}
