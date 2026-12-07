import {
  EQUIPMENT_SLOTS,
  INVENTORY_CAPACITY,
  LOOT_FILTER_UNLOCK_COSTS,
  PRESTIGE_UNLOCK_FLOOR,
  TICK_SECONDS,
} from '../src/engine/data';
import { getSalvageValue } from '../src/engine/loot';
import { createPlayerActionHandler, type PlayerAction } from '../src/engine/playerActions';
import { createInitialGameState, createSimWorld, stepSimulation } from '../src/engine/simulation';
import { computeHeroStats, computeItemScore } from '../src/engine/stats';
import type { GameState, Item } from '../src/engine/types';

export const DEFAULT_BALANCE_SEEDS = [1, 2, 3, 4, 5];
const checkInSeconds = 15;
const inventoryWindowSeconds = 300;
const progressionWindowSeconds = 3600;
const maxProgressionSeconds = 7200;
const secondsAt = (tick: number) => Number((tick * TICK_SECONDS).toFixed(1));
const atInterval = (tick: number, seconds: number) =>
  tick % Math.round(seconds / TICK_SECONDS) === 0;
const elapsed = (state: GameState) => secondsAt(state.tick);

type Policy = 'unattended' | 'basic' | 'intentional';
type Act = (action: PlayerAction) => void;

function freshRun(seed: number) {
  function rng() {
    seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
    return seed / 0x1_0000_0000;
  }
  // Starter item rolls use Math.random. Restore it immediately after initialization.
  const originalRandom = Math.random;
  Math.random = rng;
  try {
    const state = createInitialGameState();
    const runtime = { state, world: createSimWorld(state, rng) };
    return {
      state,
      act: createPlayerActionHandler(runtime),
      step: () => stepSimulation(state, runtime.world, rng),
    };
  } finally {
    Math.random = originalRandom;
  }
}

function projectedStats(state: GameState, item: Item) {
  return computeHeroStats({ ...state, equipment: { ...state.equipment, [item.slot]: item } });
}

function combatScore(state: GameState, item: Item | null) {
  const { baseDps, ehp, skillLevelBonus, moveSpeed } = item
    ? projectedStats(state, item)
    : computeHeroStats(state);
  return baseDps * ehp * (1 + skillLevelBonus * 0.1) * Math.sqrt(moveSpeed);
}

function maintainGear(state: GameState, act: Act, policy: Exclude<Policy, 'unattended'>) {
  const score = (item: Item | null) => {
    if (policy === 'intentional') return combatScore(state, item);
    return item ? computeItemScore(item, state.lootFilter.weights) : 0;
  };

  for (const { id: slot } of EQUIPMENT_SLOTS) {
    let pick: Item | null = null;
    let best = score(state.equipment[slot]);
    for (const item of state.inventory) {
      if (item.slot !== slot || item.requiredLevel > state.level) continue;
      const value = score(item);
      if (value > best) {
        pick = item;
        best = value;
      }
    }
    if (pick) act(['equipItem', pick.id]);
  }

  const expendable = state.inventory
    .filter((item) => item.requiredLevel <= state.level)
    .map((item) => item.id);
  act(['salvageAllNonUnique', expendable]);
  if (!state.lootFilter.tier1Unlocked) act(['unlockFilterTier', 1]);
  act(['claimAllOverflow']);
}

function configureBuild(state: GameState, act: Act) {
  const [potion, damage, mobility] = state.gambits;
  act(['updateGambit', potion.id, { conditionId: 'hp_below_65' }]);
  act(['updateGambit', damage.id, { skillId: 'chain_lightning', conditionId: 'in_combat' }]);
  act(['updateGambit', mobility.id, { skillId: 'execute', conditionId: 'enemies_melee_1' }]);
}

function progression(seed: number, policy: Policy) {
  const { act, state, step } = freshRun(seed);
  if (policy === 'intentional') configureBuild(state, act);

  const clears: { floor: number; clearSeconds: number; floorDeaths: number }[] = [];
  let floor50Seconds: number | null = null;
  let floor50ClearSeconds: number | null = null;
  let deathsAtFloor50: number | null = null;
  let prestigeEligibleSeconds: number | null = null;
  let fiveMinutes = { floor: 1, deaths: 0 };
  let hour = { floor: 1, deaths: 0 };

  while (elapsed(state) < maxProgressionSeconds) {
    const floorBefore = state.floor;
    step();
    if (floorBefore !== state.floor) {
      const clear = state.certifiedClears.at(-1)!;
      if (clear.floor === 50) floor50ClearSeconds = elapsed(state);
      clears.push({
        floor: clear.floor,
        clearSeconds: Number(clear.durationSeconds.toFixed(1)),
        floorDeaths: clear.deaths ?? 0,
      });
    }
    if (policy !== 'unattended' && atInterval(state.tick, checkInSeconds)) {
      maintainGear(state, act, policy);
    }

    const seconds = elapsed(state);
    if (seconds === 300) fiveMinutes = { floor: state.floor, deaths: state.totalDeaths };
    if (seconds === progressionWindowSeconds)
      hour = { floor: state.floor, deaths: state.totalDeaths };
    if (state.floor >= 50 && floor50Seconds === null) {
      floor50Seconds = seconds;
      deathsAtFloor50 = state.totalDeaths;
    }
    if (state.maxFloorThisSeason >= PRESTIGE_UNLOCK_FLOOR) prestigeEligibleSeconds ??= seconds;
  }

  return {
    seed,
    policy,
    fiveMinutes,
    hour,
    floor50Seconds,
    floor50ClearSeconds,
    deathsAtFloor50,
    prestigeEligibleSeconds,
    observedSeconds: elapsed(state),
    floor: state.floor,
    deaths: state.totalDeaths,
    clears,
  };
}

function isMeaningful(state: GameState, item: Item) {
  const current = computeHeroStats(state);
  const next = projectedStats(state, item);
  const dpsRatio = next.baseDps / current.baseDps;
  const ehpRatio = next.ehp / current.ehp;
  return Math.max(dpsRatio, ehpRatio) >= 1.05 && Math.min(dpsRatio, ehpRatio) >= 0.95;
}

export function freshInventory(seed: number) {
  const { state, step } = freshRun(seed);
  const measuredItems = new Set<Item>();
  let firstFullSeconds: number | null = null;
  let firstOverflowSeconds: number | null = null;
  let firstMeaningfulSeconds: number | null = null;
  let tier1AffordableSeconds: number | null = null;
  let tier1WithSalvageSeconds: number | null = null;
  let meaningfulUpgrades = 0;
  let ordinaryOverflow = 0;
  let uniqueClaims = 0;
  let uniqueOverflowLost = 0;
  let bagPeak = 0;

  while (elapsed(state) < inventoryWindowSeconds) {
    step();
    const seconds = elapsed(state);
    bagPeak = Math.max(bagPeak, state.inventory.length);
    if (state.inventory.length >= INVENTORY_CAPACITY) firstFullSeconds ??= seconds;

    for (const entry of state.log) {
      if (entry.tick !== state.tick) break;
      if (entry.message.startsWith('Inventory full')) ordinaryOverflow += 1;
      else if (entry.message.startsWith('UNIQUE OVERFLOW:')) uniqueClaims += 1;
      else if (entry.message.startsWith('Unique Claim Overflow full')) uniqueOverflowLost += 1;
      else continue;
      firstOverflowSeconds ??= seconds;
    }

    for (const item of state.inventory) {
      if (measuredItems.has(item) || item.requiredLevel > state.level) continue;
      measuredItems.add(item);
      if (!isMeaningful(state, item)) continue;
      firstMeaningfulSeconds ??= seconds;
      meaningfulUpgrades += 1;
    }

    const salvageable = state.inventory.reduce((sum, item) => {
      if (item.rarity === 'unique' || item.isHeirloom || isMeaningful(state, item)) return sum;
      return sum + getSalvageValue(item);
    }, 0);
    if (state.salvageShards >= LOOT_FILTER_UNLOCK_COSTS.tier1) tier1AffordableSeconds ??= seconds;
    if (state.salvageShards + salvageable >= LOOT_FILTER_UNLOCK_COSTS.tier1) {
      tier1WithSalvageSeconds ??= seconds;
    }
  }

  return {
    seed,
    bagPeak,
    firstFullSeconds,
    firstOverflowSeconds,
    ordinaryOverflow,
    uniqueClaims,
    uniqueOverflowLost,
    meaningfulUpgrades,
    firstMeaningfulSeconds,
    tier1AffordableSeconds,
    tier1WithSalvageSeconds,
  };
}

export function benchmarkBalance(seeds = DEFAULT_BALANCE_SEEDS) {
  const policies: Policy[] = ['unattended', 'basic', 'intentional'];
  return {
    seeds,
    checkInSeconds,
    inventoryWindowSeconds,
    progressionWindowSeconds,
    maxProgressionSeconds,
    inventory: seeds.map(freshInventory),
    progression: policies.flatMap((policy) => seeds.map((seed) => progression(seed, policy))),
  };
}
