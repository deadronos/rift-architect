import { publishLootReceipt } from '../lootReceiptObserver';
import { gameRng, nextRunId } from '../random';
import { MAX_STREAK_STACKS } from '../data';
import { generateItem, processDroppedItem } from '../loot';
import { computeHeroStats, monsterHpForFloor, xpRequiredForLevel } from '../stats';
import type { FloorClearRecord, GameState, OfflineReport } from '../types';

const HOUR_SECONDS = 3600;
const MAX_OFFLINE_SECONDS = 12 * HOUR_SECONDS;
const LATER_HOUR_RATE = 0.25;
// The original offline estimator used 0.8 items per clear before consulting item receipts.
const LEGACY_ITEMS_PER_CLEAR = 0.8;
const OFFLINE_REWARD_BUDGET = {
  push: { xp: 0.2, riftShards: 0.1, itemShare: 0.15, maxItemRolls: 18 },
  farm: { xp: 0.4, riftShards: 0.2, itemShare: 0.3, maxItemRolls: 36 },
};

function recordedCount(value: number | undefined): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

function budgetedGain(balance: number, projected: number): number {
  const capacity = Number.MAX_SAFE_INTEGER - balance;
  return Number.isFinite(capacity) && capacity > 0 ? Math.min(capacity, Math.floor(projected)) : 0;
}

export function getCertifiedClearRate(history: readonly FloorClearRecord[]) {
  if (history.length < 3) return null;
  const clears = history.slice(-3);
  if (
    clears.some(({ durationSeconds }) => !Number.isFinite(durationSeconds) || durationSeconds <= 0)
  )
    return null;
  const averageDuration = clears.reduce(
    (sum, clear) => sum + clear.durationSeconds / clears.length,
    0,
  );
  // Each record represents one successful attempt and the preceding failed attempts.
  const failedAttempts = clears.reduce((sum, clear) => sum + recordedCount(clear.deaths), 0);
  const averageSeconds = Math.max(4, averageDuration);

  return {
    averageSeconds,
    floorsPerMin: 60 / averageSeconds,
    survivalRate: clears.length / (clears.length + failedAttempts),
  };
}

export function getOfflineClearHistory(state: GameState): readonly FloorClearRecord[] {
  return state.certifiedClears
    .filter(
      (clear) =>
        clear &&
        Number.isSafeInteger(clear.floor) &&
        clear.floor > 0 &&
        (state.floorMode === 'farm' ? clear.floor === state.floor : clear.mode !== 'farm'),
    )
    .slice(-3);
}

export function computeOfflineProgress(
  state: GameState,
  elapsedSeconds: number,
  rng = gameRng(state),
): OfflineReport | null {
  const farming = state.floorMode === 'farm';
  const clears = getOfflineClearHistory(state);
  const rate = getCertifiedClearRate(clears);
  if (!rate || !Number.isFinite(elapsedSeconds) || elapsedSeconds < 30) return null;

  const cappedSeconds = Math.min(elapsedSeconds, MAX_OFFLINE_SECONDS);
  const effectiveSeconds = cappedSeconds * rate.survivalRate;
  const certifiedClearCapacity = Math.floor(effectiveSeconds / rate.averageSeconds);
  const certifiedFloor = Math.max(...clears.map((clear) => clear.floor));

  const budget = OFFLINE_REWARD_BUDGET[state.floorMode];
  const rewardSeconds =
    Math.min(cappedSeconds, HOUR_SECONDS) +
    Math.max(0, cappedSeconds - HOUR_SECONDS) * LATER_HOUR_RATE;
  const rewardClearBasis =
    certifiedClearCapacity > 0 ? (rewardSeconds * rate.survivalRate) / rate.averageSeconds : 0;
  const rewardEquivalentClears = rewardClearBasis * budget.xp;
  const avgXp =
    clears.reduce((sum, clear) => sum + recordedCount(clear.xpGained), 0) / clears.length;
  const avgRift =
    clears.reduce((sum, clear) => sum + recordedCount(clear.riftShardsGained), 0) / clears.length;
  const avgItems =
    clears.reduce(
      (sum, clear) =>
        sum +
        (clear.itemsDropped === undefined
          ? LEGACY_ITEMS_PER_CLEAR
          : recordedCount(clear.itemsDropped)),
      0,
    ) / clears.length;

  const xpGained = budgetedGain(state.xp, avgXp * rewardEquivalentClears);
  const riftShardsGained = budgetedGain(
    state.riftShards,
    avgRift * rewardClearBasis * budget.riftShards,
  );
  state.xp += xpGained;
  while (xpGained > 0 && state.xpToNext >= 1 && state.xp >= state.xpToNext) {
    const nextTarget = xpRequiredForLevel(state.level + 1);
    if (!Number.isFinite(nextTarget) || nextTarget <= 0) break;
    state.xp -= state.xpToNext;
    state.level += 1;
    state.xpToNext = nextTarget;
  }
  state.riftShards += riftShardsGained;

  // Loot Filter payouts are the only source of offline Salvage Shards.
  // Use the certified floor and persistent stats to roll without live encounter bonuses.
  const { magicFind } = computeHeroStats({ ...state, activeRiftMods: [] });
  const itemRolls = Math.min(
    budget.maxItemRolls,
    Math.floor(avgItems * rewardClearBasis * budget.itemShare),
  );
  let itemsKept = 0;
  let itemsSalvaged = 0;
  let uniquesQueued = 0;
  let itemsLost = 0;
  let salvageShardsGained = 0;

  for (let i = 0; i < itemRolls; i++) {
    const item = generateItem(certifiedFloor, magicFind, { rng, id: nextRunId(state, 'itm') });
    const res = processDroppedItem(state, item);
    publishLootReceipt(state, res.outcome);
    salvageShardsGained += res.salvageGain;
    if (res.outcome === 'salvaged') {
      itemsSalvaged += 1;
    } else if (res.outcome === 'kept' || res.outcome === 'equipped') {
      itemsKept += 1;
    } else if (res.outcome === 'queued_overflow') {
      uniquesQueued += 1;
    } else if (res.outcome === 'lost') {
      itemsLost += 1;
    }
  }

  let floorsAdvanced = 0;
  if (!farming) {
    // Pushing harder floors costs progressively more time.
    const certifiedHp = monsterHpForFloor(certifiedFloor);
    // Require new live evidence before extrapolating more than three unobserved clears.
    const highestProjectedClear = certifiedFloor + 3;
    let remainingSeconds = effectiveSeconds;
    while (
      floorsAdvanced < certifiedClearCapacity &&
      state.floor + floorsAdvanced <= highestProjectedClear
    ) {
      const nextFloorHp = monsterHpForFloor(state.floor + floorsAdvanced);
      const clearSeconds = rate.averageSeconds * Math.max(1, nextFloorHp / certifiedHp);
      if (!Number.isFinite(clearSeconds) || clearSeconds > remainingSeconds) break;
      remainingSeconds -= clearSeconds;
      floorsAdvanced += 1;
    }
    if (floorsAdvanced > 0) {
      state.floor += floorsAdvanced;
      state.maxFloorThisSeason = Math.max(state.maxFloorThisSeason, state.floor);
      state.highestFloorEver = Math.max(state.highestFloorEver, state.floor);
      state.floorStartedAtTick = null;
      state.floorDeaths = 0;
    }
  }
  if (certifiedClearCapacity > 0) {
    state.streak =
      farming && rate.survivalRate === 1
        ? Math.min(MAX_STREAK_STACKS, state.streak + certifiedClearCapacity)
        : Math.floor(state.streak * rate.survivalRate);
  }

  return {
    elapsedSeconds: cappedSeconds,
    certifiedFloorsPerMin: rate.floorsPerMin,
    certifiedSurvivalRate: rate.survivalRate,
    rewardEquivalentClears,
    floorsAdvanced,
    xpGained,
    salvageShardsGained,
    riftShardsGained,
    itemRolls,
    itemsKept,
    itemsSalvaged,
    uniquesQueued,
    itemsLost,
  };
}
