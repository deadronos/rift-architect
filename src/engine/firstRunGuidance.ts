import { GAMBIT_CONDITIONS, SKILLS } from './data';
import type { FloorHudSnapshot } from './simulationPresentation';
import type { FirstRunGuidanceState, GambitSlot, GameState } from './types';

export type GuidanceStepId =
  | 'kill_quota'
  | 'defeat_boss'
  | 'inspect_gambit'
  | 'watch_edited_fire'
  | 'edited_rule_fired'
  | 'dismissed';

export interface EditedGambitSummary {
  id: string;
  skillName: string;
  conditionLabel: string;
  conditionShort: string;
  enabled: boolean;
  firedSinceEdit: boolean;
  recentlyFired: boolean;
  fireCount: number;
  lastFiredTick: number | null;
}

export interface FirstRunGuidanceSnapshot {
  step: GuidanceStepId;
  visible: boolean;
  firstBossDefeated: boolean;
  kills: number;
  killQuota: number;
  bossName: string | null;
  bossHp: number;
  bossMaxHp: number;
  bossHpPct: number;
  editedGambit: EditedGambitSummary | null;
}

export type GuidanceHudInput = Pick<
  FloorHudSnapshot,
  'kills' | 'killQuota' | 'bossSpawned' | 'bossDefeated' | 'bossHp' | 'bossMaxHp' | 'bossName'
>;

export const RECENTLY_FIRED_WINDOW_TICKS = 15;

/** Create the initial first-run guidance state for a fresh save. */
export function createDefaultFirstRunGuidance(): FirstRunGuidanceState {
  return {
    dismissed: false,
    firstBossDefeated: false,
    editedGambitId: null,
    editedAtTick: null,
    editedRuleFiredAtTick: null,
    editedRuleFireCount: 0,
  };
}

/** Return true when a save has already progressed past the first Floor 1 boss clear. */
export function hasProgressedPastFirstBoss(
  state: Pick<
    GameState,
    | 'floor'
    | 'maxFloorThisSeason'
    | 'highestFloorEver'
    | 'clearedFloorRanges'
    | 'certifiedClears'
    | 'season'
  >,
): boolean {
  return (
    state.season > 1 ||
    state.floor > 1 ||
    state.maxFloorThisSeason > 1 ||
    state.highestFloorEver > 1 ||
    state.clearedFloorRanges.length > 0 ||
    state.certifiedClears.length > 0
  );
}

/** Hydrate persisted or legacy guidance state without breaking existing saves. */
export function hydrateFirstRunGuidance(
  state: GameState,
  rawGuidance: Partial<FirstRunGuidanceState> | undefined,
): FirstRunGuidanceState {
  if (rawGuidance === undefined) {
    return hasProgressedPastFirstBoss(state)
      ? { ...createDefaultFirstRunGuidance(), dismissed: true, firstBossDefeated: true }
      : createDefaultFirstRunGuidance();
  }

  const validSlot =
    typeof rawGuidance.editedGambitId === 'string' &&
    state.gambits.some((gambit) => gambit.id === rawGuidance.editedGambitId);
  const validEditTick =
    validSlot &&
    typeof rawGuidance.editedAtTick === 'number' &&
    Number.isFinite(rawGuidance.editedAtTick);

  const editedGambitId = validEditTick ? (rawGuidance.editedGambitId ?? null) : null;
  const editedAtTick = validEditTick ? (rawGuidance.editedAtTick ?? null) : null;
  const editedRuleFiredAtTick =
    editedGambitId !== null &&
    typeof rawGuidance.editedRuleFiredAtTick === 'number' &&
    Number.isFinite(rawGuidance.editedRuleFiredAtTick)
      ? rawGuidance.editedRuleFiredAtTick
      : null;
  const editedRuleFireCount =
    editedGambitId !== null &&
    typeof rawGuidance.editedRuleFireCount === 'number' &&
    Number.isSafeInteger(rawGuidance.editedRuleFireCount) &&
    rawGuidance.editedRuleFireCount >= 0
      ? rawGuidance.editedRuleFireCount
      : 0;

  return {
    dismissed: Boolean(rawGuidance.dismissed),
    firstBossDefeated: Boolean(rawGuidance.firstBossDefeated),
    editedGambitId,
    editedAtTick,
    editedRuleFiredAtTick,
    editedRuleFireCount,
  };
}

/** Mark the first boss clear milestone once the Floor 1 boss is defeated. */
export function markFirstBossDefeated(state: GameState): void {
  state.firstRunGuidance.firstBossDefeated = true;
}

/** Clear tracked edited-rule state when the tracked slot is disabled or removed. */
function clearEditedGambitTracking(guidance: FirstRunGuidanceState): void {
  guidance.editedGambitId = null;
  guidance.editedAtTick = null;
  guidance.editedRuleFiredAtTick = null;
  guidance.editedRuleFireCount = 0;
}

/** Record an enabled Gambit edit so the UI can highlight when the edited rule fires. */
export function recordGambitEditForGuidance(state: GameState, slot: GambitSlot): void {
  const guidance = state.firstRunGuidance;
  if (!slot.enabled) {
    if (guidance.editedGambitId === slot.id) {
      clearEditedGambitTracking(guidance);
    }
    return;
  }

  guidance.editedGambitId = slot.id;
  guidance.editedAtTick = state.tick;
  guidance.editedRuleFiredAtTick = null;
  guidance.editedRuleFireCount = 0;
}

/** Clear edited-rule tracking if the player deletes the tracked Gambit slot. */
export function clearGambitEditGuidanceIfRemoved(state: GameState, removedId: string): void {
  if (state.firstRunGuidance.editedGambitId === removedId) {
    clearEditedGambitTracking(state.firstRunGuidance);
  }
}

/** Record a firing event when the simulation executes the player's edited Gambit rule. */
export function recordGambitFiredForGuidance(state: GameState, slot: GambitSlot): void {
  const guidance = state.firstRunGuidance;
  if (
    guidance.editedGambitId === slot.id &&
    guidance.editedAtTick !== null &&
    state.tick > guidance.editedAtTick
  ) {
    guidance.editedRuleFiredAtTick = state.tick;
    guidance.editedRuleFireCount += 1;
  }
}

/** Derive the current first-run guidance step and display metrics from state and HUD. */
export function getFirstRunGuidanceSnapshot(
  state: GameState,
  hud: GuidanceHudInput,
): FirstRunGuidanceSnapshot {
  const guidance = state.firstRunGuidance;
  const firstBossDefeated =
    guidance.firstBossDefeated || hud.bossDefeated || hasProgressedPastFirstBoss(state);

  const editedSlot = guidance.editedGambitId
    ? (state.gambits.find((g) => g.id === guidance.editedGambitId) ?? null)
    : null;

  let editedGambit: EditedGambitSummary | null = null;
  if (editedSlot && guidance.editedAtTick !== null) {
    const inferredFired = editedSlot.lastTriggeredTick > guidance.editedAtTick;
    const firedSinceEdit = guidance.editedRuleFiredAtTick !== null || inferredFired;
    const lastFiredTick =
      guidance.editedRuleFiredAtTick ?? (inferredFired ? editedSlot.lastTriggeredTick : null);
    const fireCount = Math.max(guidance.editedRuleFireCount, firedSinceEdit ? 1 : 0);
    const skillDef = SKILLS[editedSlot.skillId];
    const conditionDef = GAMBIT_CONDITIONS[editedSlot.conditionId];

    editedGambit = {
      id: editedSlot.id,
      skillName: skillDef?.name ?? editedSlot.skillId,
      conditionLabel: conditionDef?.label ?? editedSlot.conditionId,
      conditionShort: conditionDef?.short ?? editedSlot.conditionId,
      enabled: editedSlot.enabled,
      firedSinceEdit,
      recentlyFired:
        lastFiredTick !== null &&
        state.tick >= lastFiredTick &&
        state.tick - lastFiredTick <= RECENTLY_FIRED_WINDOW_TICKS,
      fireCount,
      lastFiredTick,
    };
  }

  let step: GuidanceStepId;
  if (guidance.dismissed) {
    step = 'dismissed';
  } else if (!firstBossDefeated) {
    step = hud.bossSpawned ? 'defeat_boss' : 'kill_quota';
  } else if (!editedGambit || !editedGambit.enabled) {
    step = 'inspect_gambit';
  } else if (!editedGambit.firedSinceEdit) {
    step = 'watch_edited_fire';
  } else {
    step = 'edited_rule_fired';
  }

  const bossHpPct =
    hud.bossMaxHp > 0
      ? Math.max(0, Math.min(100, Math.round((hud.bossHp / hud.bossMaxHp) * 100)))
      : 0;

  return {
    step,
    visible: step !== 'dismissed',
    firstBossDefeated,
    kills: Math.max(0, hud.kills),
    killQuota: Math.max(1, hud.killQuota),
    bossName: hud.bossName,
    bossHp: Math.max(0, hud.bossHp),
    bossMaxHp: Math.max(0, hud.bossMaxHp),
    bossHpPct,
    editedGambit,
  };
}
