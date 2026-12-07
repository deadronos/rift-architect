import { MAX_STREAK_STACKS } from '../data';
import { generateItem, processDroppedItem } from '../loot';
import { computeHeroStats, monsterHpForFloor, xpRequiredForLevel } from '../stats';
import type { FloorClearRecord, GameState, OfflineReport } from '../types';

export function getCertifiedClearRate(history: readonly FloorClearRecord[]) {
  if (history.length < 3) return null;
  const clears = history.slice(-3);
  const durationSeconds = clears.reduce((sum, clear) => sum + clear.durationSeconds, 0);
  // Each record represents one successful attempt and the preceding failed attempts.
  const failedAttempts = clears.reduce((sum, clear) => sum + (clear.deaths ?? 0), 0);
  const averageSeconds = Math.max(4, durationSeconds / clears.length);

  return {
    averageSeconds,
    floorsPerMin: 60 / averageSeconds,
    survivalRate: clears.length / (clears.length + failedAttempts),
  };
}

export function getOfflineClearHistory(state: GameState): readonly FloorClearRecord[] {
  return state.certifiedClears
    .filter((clear) =>
      state.floorMode === 'farm' ? clear.floor === state.floor : clear.mode !== 'farm',
    )
    .slice(-3);
}

export function computeOfflineProgress(
  state: GameState,
  elapsedSeconds: number,
  rng = Math.random,
): OfflineReport | null {
  const farming = state.floorMode === 'farm';
  const clears = getOfflineClearHistory(state);
  const rate = getCertifiedClearRate(clears);
  if (!rate || elapsedSeconds < 30) return null;

  // Cap offline catch-up at 12 hours (per spec: 1–12 hour idle runs).
  const cappedSeconds = Math.min(elapsedSeconds, 12 * 3600);
  const effectiveSeconds = cappedSeconds * rate.survivalRate;
  const floorsSimulated = Math.floor(effectiveSeconds / rate.averageSeconds);

  const avgXp = clears.reduce((sum, clear) => sum + clear.xpGained, 0) / clears.length;
  const avgSalvage = clears.reduce((sum, clear) => sum + clear.salvageGained, 0) / clears.length;
  const avgRift = clears.reduce((sum, clear) => sum + clear.riftShardsGained, 0) / clears.length;

  const xpGained = Math.round(avgXp * floorsSimulated);
  const baseSalvage = Math.round(avgSalvage * floorsSimulated);
  const riftShardsGained = Math.round(avgRift * floorsSimulated);

  state.xp += xpGained;
  while (state.xp >= state.xpToNext) {
    state.xp -= state.xpToNext;
    state.level += 1;
    state.xpToNext = xpRequiredForLevel(state.level);
  }
  state.salvageShards += baseSalvage;
  state.riftShards += riftShardsGained;

  // Simulate sample drops through the player's Loot Filter
  const stats = computeHeroStats(state);
  const deathlessFloors = Math.floor(cappedSeconds / rate.averageSeconds);
  const deathlessDrops = Math.min(60, Math.max(3, Math.round(deathlessFloors * 0.8)));
  const sampleDrops = floorsSimulated > 0 ? Math.floor(deathlessDrops * rate.survivalRate) : 0;
  let itemsKept = 0;
  let itemsSalvaged = 0;
  let uniquesQueued = 0;
  let itemsLost = 0;
  let extraSalvage = 0;

  for (let i = 0; i < sampleDrops; i++) {
    const item = generateItem(state.floor, stats.magicFind, { rng });
    const res = processDroppedItem(state, item);
    if (res.outcome === 'salvaged') {
      itemsSalvaged += 1;
      extraSalvage += res.salvageGain;
    } else if (res.outcome === 'kept' || res.outcome === 'equipped') {
      itemsKept += 1;
      extraSalvage += res.salvageGain;
    } else if (res.outcome === 'queued_overflow') {
      uniquesQueued += 1;
    } else if (res.outcome === 'lost') {
      itemsLost += 1;
    }
  }

  let floorsAdvanced = 0;
  if (!farming) {
    // Repeated farming drives rewards. Pushing harder floors costs progressively more time.
    const certifiedFloor = Math.max(...clears.map((clear) => clear.floor));
    const certifiedHp = monsterHpForFloor(certifiedFloor);
    // Require new live evidence before extrapolating more than three unobserved clears.
    const highestProjectedClear = certifiedFloor + 3;
    let remainingSeconds = effectiveSeconds;
    while (
      floorsAdvanced < floorsSimulated &&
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
  if (floorsSimulated > 0) {
    state.streak =
      farming && rate.survivalRate === 1
        ? Math.min(MAX_STREAK_STACKS, state.streak + floorsSimulated)
        : Math.floor(state.streak * rate.survivalRate);
  }

  return {
    elapsedSeconds: cappedSeconds,
    certifiedFloorsPerMin: rate.floorsPerMin,
    certifiedSurvivalRate: rate.survivalRate,
    floorsSimulated,
    floorsAdvanced,
    xpGained,
    salvageShardsGained: baseSalvage + extraSalvage,
    riftShardsGained,
    itemsKept,
    itemsSalvaged,
    uniquesQueued,
    itemsLost,
  };
}
