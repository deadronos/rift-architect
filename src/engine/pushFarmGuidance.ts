import { isClearedFloor } from './floorProgress';
import type { FloorMode, GameState, PushFarmGuidanceReason, PushFarmGuidanceState } from './types';

export const REPEATED_DEATH_THRESHOLD = 2;

export interface PushFarmGuidance {
  reason: PushFarmGuidanceReason;
  title: string;
  summary: string;
  currentFloor: number;
  floorMode: FloorMode;
  maxFloorThisSeason: number;
  suggestedFarmFloor: number | null;
  advancementNote: string;
  rewardsNote: string;
  reasonsToAct: {
    farm: string;
    gear: string;
    gambits: string;
  };
}

export function createDefaultPushFarmGuidanceState(): PushFarmGuidanceState {
  return {
    dismissedFirstUnlock: false,
    dismissedRepeatedDeaths: false,
    hasChosenFarmMode: false,
  };
}

function getGuidanceState(state: GameState): PushFarmGuidanceState {
  return state.pushFarmGuidance ?? createDefaultPushFarmGuidanceState();
}

export function getHighestClearedFloor(state: GameState): number | null {
  const highest = state.clearedFloorRanges.at(-1)?.[1];
  return highest !== undefined && Number.isSafeInteger(highest) && highest >= 1 ? highest : null;
}

export function findHighestClearedFloorBelow(state: GameState, floor: number): number | null {
  for (let i = state.clearedFloorRanges.length - 1; i >= 0; i--) {
    const [first, last] = state.clearedFloorRanges[i];
    if (first < floor) {
      return Math.min(last, floor - 1);
    }
  }
  return null;
}

export function getSuggestedFarmFloor(state: GameState): number | null {
  const highestCleared = getHighestClearedFloor(state);
  if (highestCleared === null) return null;
  if (state.floorMode === 'farm') {
    return findHighestClearedFloorBelow(state, state.floor);
  }
  return isClearedFloor(state, state.floor) ? state.floor : highestCleared;
}

function formatBagContext(state: GameState): string {
  const count = state.inventory.length;
  if (count === 0) return '';
  return ` (${count} ${count === 1 ? 'item' : 'items'} in bag)`;
}

function formatGambitContext(state: GameState): string {
  const potionOnLowThreshold = state.gambits.some(
    (gambit) =>
      gambit.enabled &&
      !gambit.condition &&
      gambit.skillId === 'health_potion' &&
      gambit.conditionId === 'hp_below_40',
  );
  return potionOnLowThreshold
    ? '—for example, raising Health Potion from HP < 40% to HP < 65% or adjusting skill triggers.'
    : '—for example, reordering priority or tuning skill conditions for survivability and AoE.';
}

/**
 * Evaluates whether contextual Push vs. Farm guidance should be shown.
 * Never mutates state or switches floorMode automatically.
 */
export function evaluatePushFarmGuidance(state: GameState): PushFarmGuidance | null {
  const guidance = getGuidanceState(state);
  const highestCleared = getHighestClearedFloor(state);
  const farmingUnlocked = highestCleared !== null;
  const suggestedFarmFloor = getSuggestedFarmFloor(state);
  const repeatedDeaths = state.floorDeaths >= REPEATED_DEATH_THRESHOLD;
  const bagContext = formatBagContext(state);
  const gambitContext = formatGambitContext(state);

  if (repeatedDeaths && !guidance.dismissedRepeatedDeaths) {
    let summary: string;
    if (state.floorMode === 'push' && suggestedFarmFloor !== null) {
      summary = `Your hero has died ${state.floorDeaths} times on Floor ${state.floor}. Auto-Push stays active unless you deliberately choose to switch.`;
    } else if (state.floorMode === 'farm' && suggestedFarmFloor !== null) {
      summary = `Your hero has died ${state.floorDeaths} times while farming Floor ${state.floor}. You can drop to a safer cleared floor or strengthen your build.`;
    } else if (farmingUnlocked) {
      summary = `Your hero has died ${state.floorDeaths} times on Floor ${state.floor}. Inspect your gear or tune your Gambits to recover stability.`;
    } else {
      summary = `Your hero has died ${state.floorDeaths} times on Floor ${state.floor} before clearing it. Strengthen your build to break through and unlock Farm mode.`;
    }

    const advancementNote = farmingUnlocked
      ? `Advancement: Auto-Push climbs to higher floors after each clear. Farming a cleared floor pauses floor advancement while preserving Floor ${state.maxFloorThisSeason} for when you resume Auto-Push.`
      : `Advancement: Auto-Push advances once you defeat the Floor ${state.floor} boss and enter its portal. Your first clear also unlocks Farm mode so you can repeat cleared floors.`;

    const rewardsNote =
      'Rewards: Both modes grant XP, Salvage Shards, Rift Shards, and gear drops, plus +5% Drop Quantity Streak per deathless clear (max +200%). Each death resets Streak to 0% and clears active or queued Rift Mods.';

    const farmReason =
      suggestedFarmFloor !== null
        ? `Farm Floor ${suggestedFarmFloor} to clear reliably, gather gear and shards, and rebuild Drop Quantity Streak without dying.`
        : 'Once Floor 1 is cleared, Farm mode lets you repeat safe cleared floors to gather gear and Streak before pushing.';

    return {
      reason: 'repeated_deaths',
      title: `Progress stalled on Floor ${state.floor} (${state.floorDeaths} deaths)`,
      summary,
      currentFloor: state.floor,
      floorMode: state.floorMode,
      maxFloorThisSeason: state.maxFloorThisSeason,
      suggestedFarmFloor,
      advancementNote,
      rewardsNote,
      reasonsToAct: {
        farm: farmReason,
        gear: `Inspect Gear & Build to equip stronger drops${bagContext}, salvage spares for shards, or craft upgrades.`,
        gambits: `Edit a Gambit to change skill priority or conditions${gambitContext}`,
      },
    };
  }

  if (
    farmingUnlocked &&
    state.floorMode === 'push' &&
    !guidance.hasChosenFarmMode &&
    !guidance.dismissedFirstUnlock
  ) {
    const farmTarget = suggestedFarmFloor ?? highestCleared;
    return {
      reason: 'first_unlock',
      title: 'Farm Mode Unlocked — Push vs. Farm',
      summary: `You cleared Floor ${highestCleared} and unlocked Farm mode. Your run stays on Auto-Push (Floor ${state.floor}) unless you choose to switch.`,
      currentFloor: state.floor,
      floorMode: state.floorMode,
      maxFloorThisSeason: state.maxFloorThisSeason,
      suggestedFarmFloor: farmTarget,
      advancementNote: `Advancement: Auto-Push advances to higher floors after each clear (toward Floor 50 Prestige). Farm repeats Floor ${farmTarget} without advancing, while saving Floor ${state.maxFloorThisSeason} for when you return to Auto-Push.`,
      rewardsNote:
        'Rewards: Both modes earn XP, Salvage Shards, Rift Shards, gear drops, and +5% Drop Quantity Streak per deathless clear (max +200%). Dying resets Streak to 0% and forfeits active or queued Rift Mods.',
      reasonsToAct: {
        farm: `Farm Floor ${farmTarget} when pushing feels risky so you can stack Streak, farm drops, and certify clears safely.`,
        gear: `Inspect Gear & Build to equip better drops${bagContext}, salvage extras, or Reforge/Upgrade items.`,
        gambits: `Edit a Gambit to adjust skill triggers${gambitContext}`,
      },
    };
  }

  return null;
}

export function dismissPushFarmGuidanceState(
  state: GameState,
  reason?: PushFarmGuidanceReason,
): boolean {
  const target = reason ?? evaluatePushFarmGuidance(state)?.reason;
  if (!target) return false;

  if (!state.pushFarmGuidance) {
    state.pushFarmGuidance = createDefaultPushFarmGuidanceState();
  }

  if (target === 'first_unlock') {
    if (state.pushFarmGuidance.dismissedFirstUnlock) return false;
    state.pushFarmGuidance.dismissedFirstUnlock = true;
    return true;
  }

  if (target === 'repeated_deaths') {
    const hadFirstUnlockPending =
      getHighestClearedFloor(state) !== null && !state.pushFarmGuidance.dismissedFirstUnlock;
    if (state.pushFarmGuidance.dismissedRepeatedDeaths && !hadFirstUnlockPending) return false;
    state.pushFarmGuidance.dismissedRepeatedDeaths = true;
    // If Farm was already unlocked, repeated_deaths already delivered the Push vs. Farm overview.
    if (getHighestClearedFloor(state) !== null) {
      state.pushFarmGuidance.dismissedFirstUnlock = true;
    }
    return true;
  }

  return false;
}

export function recordFarmModeChosen(state: GameState): void {
  if (!state.pushFarmGuidance) {
    state.pushFarmGuidance = createDefaultPushFarmGuidanceState();
  }
  state.pushFarmGuidance.hasChosenFarmMode = true;
  if (state.floorDeaths >= REPEATED_DEATH_THRESHOLD) {
    state.pushFarmGuidance.dismissedRepeatedDeaths = true;
    state.pushFarmGuidance.dismissedFirstUnlock = true;
  }
}
