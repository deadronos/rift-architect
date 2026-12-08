import { unzlibSync, zlibSync } from 'fflate';
import { MAX_BUILD_CODE_CHARS } from './buildCodes';
import {
  GAMBIT_CONDITIONS,
  HERO_CLASSES,
  RIFT_MODIFIERS,
  SKILLS,
  UNIQUE_CLAIM_OVERFLOW_CAPACITY,
} from './data';
import { hydrateLastDeath } from './deathRecap';
import { hydrateFirstRunGuidance } from './firstRunGuidance';
import { isClearedFloor } from './floorProgress';
import { parseGambitCondition } from './gambitConditions';
import { hasValidTier2RuleOptions } from './loot';
import { hydrateRecentLootDrops } from './lootHistory';
import { isSeed } from './random';
import { createInitialGameState } from './simulation';
import type { SavedMutation } from './simulationDriver';
import type { ClearedFloorRange, GameState, Item } from './types';

const STORAGE_KEY = 'rift_architect_save_v1';
const BACKUP_KEY = 'rift_architect_save_backup_v1';
const INVALID_SAVE = 'Invalid Rift Architect save string';
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

// The Base64 data begins with "RA" + codec version 2 + a 32-bit JSON byte count.
// The JSON envelope version remains independent of the compression format.
const SAVE_FORMAT = [0x52, 0x41, 2];
const HEADER_BYTES = SAVE_FORMAT.length + 4;
const MAX_JSON_BYTES = 16 * 1024 * 1024;
const MAX_COMPRESSED_BYTES = MAX_JSON_BYTES + 64 * 1024;
const MAX_BASE64_CHARS = 4 * Math.ceil((HEADER_BYTES + MAX_COMPRESSED_BYTES) / 3);

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(encoded: string): Uint8Array {
  const trimmed = encoded.trim();
  if (trimmed.length > MAX_BASE64_CHARS) throw new Error(INVALID_SAVE);
  const binary = atob(trimmed);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function adler32(bytes: Uint8Array): number {
  let low = 1;
  let high = 0;
  for (const byte of bytes) {
    low = (low + byte) % 65521;
    high = (high + low) % 65521;
  }
  return ((high << 16) | low) >>> 0;
}

function readSaveJson(bytes: Uint8Array): string {
  if (bytes[0] !== SAVE_FORMAT[0] || bytes[1] !== SAVE_FORMAT[1]) {
    return decoder.decode(bytes);
  }
  // A zlib stream includes a two-byte header and a four-byte checksum.
  if (bytes.length <= HEADER_BYTES + 6 || bytes[2] !== SAVE_FORMAT[2])
    throw new Error(INVALID_SAVE);

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const jsonLength = view.getUint32(SAVE_FORMAT.length);
  if (jsonLength === 0 || jsonLength > MAX_JSON_BYTES) throw new Error(INVALID_SAVE);

  // The spare byte lets us detect output that fills the buffer past the advertised length.
  const json = unzlibSync(bytes.subarray(HEADER_BYTES), { out: new Uint8Array(jsonLength + 1) });
  if (json.length !== jsonLength || adler32(json) !== view.getUint32(bytes.length - 4)) {
    throw new Error(INVALID_SAVE);
  }
  return decoder.decode(json);
}

function encodeSave(state: GameState, savedAt: number, pendingMutations: SavedMutation[]): string {
  const payload = {
    v: 2,
    savedAt,
    state: {
      ...state,
      lastSavedAt: savedAt,
    },
    pendingMutations: pendingMutations.length ? pendingMutations : undefined,
  };
  const json = encoder.encode(JSON.stringify(payload));
  if (json.length > MAX_JSON_BYTES) throw new Error('Rift Architect save is too large');

  const compressed = zlibSync(json);
  const bytes = new Uint8Array(HEADER_BYTES + compressed.length);
  bytes.set(SAVE_FORMAT);
  new DataView(bytes.buffer).setUint32(SAVE_FORMAT.length, json.length);
  bytes.set(compressed, HEADER_BYTES);
  return toBase64(bytes);
}

export function exportSaveString(state: GameState, savedAt = Date.now()): string {
  return encodeSave(state, savedAt, []);
}

function hasUsableItemShape(item: Item): boolean {
  return Boolean(
    item &&
    typeof item.id === 'string' &&
    typeof item.name === 'string' &&
    Array.isArray(item.affixes) &&
    item.affixes.every(
      (affix) => affix && typeof affix.stat === 'string' && Number.isFinite(affix.value),
    ),
  );
}

function isValidSaveState(state: Partial<GameState> | undefined): state is Partial<GameState> {
  if (
    !state ||
    typeof state.floor !== 'number' ||
    !Number.isSafeInteger(state.floor) ||
    state.floor < 1
  ) {
    return false;
  }

  // Legacy saves may omit fields, but malformed values must not crash the app
  // before the recovery dialog can protect the stored bytes.
  if (
    (state.heroClass !== undefined &&
      (typeof state.heroClass !== 'string' || !Object.hasOwn(HERO_CLASSES, state.heroClass))) ||
    (state.simSpeed !== undefined && ![1, 2, 4].includes(state.simSpeed)) ||
    ![
      state.level,
      state.lastSavedAt,
      state.salvageShards,
      state.riftShards,
      state.paragonPoints,
    ].every((value) => value === undefined || Number.isFinite(value))
  ) {
    return false;
  }

  if (state.xpToNext !== undefined && (!Number.isFinite(state.xpToNext) || state.xpToNext <= 0)) {
    return false;
  }

  if (
    state.autoSalvageGuidanceDismissed !== undefined &&
    typeof state.autoSalvageGuidanceDismissed !== 'boolean'
  ) {
    return false;
  }

  if (state.clearedFloorRanges !== undefined) {
    if (!Array.isArray(state.clearedFloorRanges)) return false;
    let previousEnd = -1;
    for (const range of state.clearedFloorRanges) {
      if (!Array.isArray(range) || range.length !== 2) return false;
      const [first, last] = range;
      if (
        !Number.isSafeInteger(first) ||
        !Number.isSafeInteger(last) ||
        first < 1 ||
        first <= previousEnd ||
        last < first ||
        last > (state.maxFloorThisSeason ?? state.floor)
      ) {
        return false;
      }
      previousEnd = last;
    }
  }

  const collections = [
    state.inventory,
    state.uniqueClaimOverflow,
    state.gambits,
    state.activeRiftMods,
    state.queuedRiftMods,
    state.certifiedClears,
    state.log,
    state.lootFilter?.tier2Rules,
  ];
  if (
    state.pushFarmGuidance !== undefined &&
    (!state.pushFarmGuidance ||
      typeof state.pushFarmGuidance !== 'object' ||
      Array.isArray(state.pushFarmGuidance))
  ) {
    return false;
  }
  if (!collections.every((value) => value === undefined || Array.isArray(value))) return false;
  if (
    !(state.inventory?.every(hasUsableItemShape) ?? true) ||
    !Object.values(state.equipment ?? {}).every(
      (item) => item === null || hasUsableItemShape(item),
    ) ||
    (state.heirloomItem != null && !hasUsableItemShape(state.heirloomItem)) ||
    !(
      state.log?.every(
        (entry) => entry && typeof entry.id === 'string' && typeof entry.message === 'string',
      ) ?? true
    )
  ) {
    return false;
  }
  // Legacy saves use the original preset IDs; those still resolve to the exact
  // same rules. Version 2 additionally stores opt-in custom predicates.
  if (!(
    state.gambits?.every(
      (slot) =>
        slot &&
        typeof slot.id === 'string' &&
        typeof slot.enabled === 'boolean' &&
        typeof slot.skillId === 'string' &&
        Object.hasOwn(SKILLS, slot.skillId) &&
        typeof slot.conditionId === 'string' &&
        Object.hasOwn(GAMBIT_CONDITIONS, slot.conditionId) &&
        Number.isFinite(slot.lastTriggeredTick) &&
        (slot.condition === undefined || parseGambitCondition(slot.condition) !== null),
    ) ?? true
  ))
    return false;
  if (
    state.firstRunGuidance !== undefined &&
    (!state.firstRunGuidance ||
      typeof state.firstRunGuidance !== 'object' ||
      Array.isArray(state.firstRunGuidance))
  ) {
    return false;
  }
  return (
    state.lootFilter?.tier2Rules?.every(
      (rule) =>
        rule && typeof rule === 'object' && !Array.isArray(rule) && hasValidTier2RuleOptions(rule),
    ) ?? true
  );
}

function decodeSave(encoded: string): { state: Partial<GameState>; pendingMutations?: unknown } {
  let parsed: { v?: unknown; state?: Partial<GameState>; pendingMutations?: unknown } | null;
  try {
    parsed = JSON.parse(readSaveJson(fromBase64(encoded)));
  } catch {
    throw new Error(INVALID_SAVE);
  }
  if (
    !parsed ||
    (parsed.v !== undefined && parsed.v !== 1 && parsed.v !== 2) ||
    !isValidSaveState(parsed.state)
  ) {
    throw new Error(INVALID_SAVE);
  }
  return { state: parsed.state, pendingMutations: parsed.pendingMutations };
}

function hydrateSave(state: Partial<GameState>): GameState {
  // Legacy saves predate a cursor. Derive a repeatable migration seed from their
  // saved progress; never roll entropy while opening or validating a save.
  const legacySeed = ((state.lastSavedAt ?? 0) ^ (state.tick ?? 0) ^ (state.floor ?? 1)) >>> 0;
  const defaults = createInitialGameState({ seed: legacySeed });
  const hydrated: GameState = {
    ...defaults,
    ...state,
    rngState: isSeed(state.rngState) ? state.rngState : defaults.rngState,
    nextId:
      typeof state.nextId === 'number' && Number.isSafeInteger(state.nextId) && state.nextId >= 3
        ? state.nextId
        : defaults.nextId,
    paragonRanks: {
      ...defaults.paragonRanks,
      ...state.paragonRanks,
    },
    equipment: {
      ...defaults.equipment,
      ...state.equipment,
    },
    lootFilter: {
      ...defaults.lootFilter,
      ...state.lootFilter,
      autoSalvageRarities: {
        ...defaults.lootFilter.autoSalvageRarities,
        ...state.lootFilter?.autoSalvageRarities,
      },
      weights: {
        ...defaults.lootFilter.weights,
        ...state.lootFilter?.weights,
      },
    },
  };
  if (state.clearedFloorRanges === undefined) {
    if (
      !Number.isSafeInteger(hydrated.maxFloorThisSeason) ||
      hydrated.maxFloorThisSeason < hydrated.floor
    ) {
      hydrated.maxFloorThisSeason = hydrated.floor;
    }
    hydrated.clearedFloorRanges = inferLegacyClearedFloors(hydrated);
  }
  hydrated.uniqueClaimOverflow = Array.isArray(state.uniqueClaimOverflow)
    ? state.uniqueClaimOverflow
        .filter((item) => hasUsableItemShape(item) && item.rarity === 'unique')
        .slice(0, UNIQUE_CLAIM_OVERFLOW_CAPACITY)
    : [];
  hydrated.activeRiftMods = [...new Set(hydrated.activeRiftMods)].filter(
    (id) => typeof id === 'string' && Object.hasOwn(RIFT_MODIFIERS, id),
  );
  hydrated.queuedRiftMods = [...new Set(hydrated.queuedRiftMods)].filter(
    (id) =>
      typeof id === 'string' &&
      Object.hasOwn(RIFT_MODIFIERS, id) &&
      !hydrated.activeRiftMods.includes(id),
  );
  hydrated.autoSalvageGuidanceDismissed = Boolean(state.autoSalvageGuidanceDismissed);
  hydrated.floorMode =
    state.floorMode === 'farm' && isClearedFloor(hydrated, hydrated.floor) ? 'farm' : 'push';
  hydrated.lastDeath = hydrateLastDeath(state.lastDeath);
  hydrated.gambits = hydrated.gambits.map((slot) => {
    if (!slot.condition) return slot;
    const condition = parseGambitCondition(slot.condition);
    return condition ? { ...slot, condition } : slot;
  });
  hydrated.recentLootDrops = hydrateRecentLootDrops(state.recentLootDrops);
  hydrated.totalItemsLost =
    typeof state.totalItemsLost === 'number' &&
    Number.isSafeInteger(state.totalItemsLost) &&
    state.totalItemsLost >= 0
      ? state.totalItemsLost
      : 0;
  hydrated.firstRunGuidance = hydrateFirstRunGuidance(hydrated, state.firstRunGuidance);
  hydrated.pushFarmGuidance = {
    dismissedFirstUnlock: Boolean(state.pushFarmGuidance?.dismissedFirstUnlock),
    dismissedRepeatedDeaths: Boolean(state.pushFarmGuidance?.dismissedRepeatedDeaths),
    hasChosenFarmMode:
      Boolean(state.pushFarmGuidance?.hasChosenFarmMode) || hydrated.floorMode === 'farm',
  };
  return hydrated;
}

function inferLegacyClearedFloors(state: GameState): ClearedFloorRange[] {
  // Legacy saves lack complete history. Infer the prefix through the latest certified
  // floor, or through the floor before the seasonal high when no certification survives.
  const highestCertified = state.certifiedClears.reduce((highest, record) => {
    const floor = record?.floor;
    return Number.isSafeInteger(floor) && floor <= state.maxFloorThisSeason
      ? Math.max(highest, floor)
      : highest;
  }, 0);
  const last = highestCertified || state.maxFloorThisSeason - 1;
  return last >= 1 ? [[1, last]] : [];
}

export function importSaveString(encoded: string): GameState {
  return hydrateSave(decodeSave(encoded).state);
}

type SaveFailure = 'quota' | 'unavailable' | 'serialization' | 'recovery';
export type SaveWriteResult = { ok: true; savedAt: number } | { ok: false; reason: SaveFailure };

type LoadedSave = {
  state: GameState;
  elapsedSeconds: number;
  pendingMutations?: SavedMutation[];
};

export type StorageSaveRead =
  | { kind: 'loaded'; save: LoadedSave }
  | { kind: 'empty' }
  | { kind: 'recovery'; raw: string | null; backup: LoadedSave | null }
  | { kind: 'unavailable' };

// Avoid decompressing our own previously verified writes on each checkpoint.
let knownGoodPrimary: string | undefined;

export function saveToLocalStorage(
  state: GameState,
  savedAt = Date.now(),
  pendingMutations: SavedMutation[] = [],
  { replaceDamaged = false, reset = false } = {},
): SaveWriteResult {
  let encoded: string;
  try {
    encoded = encodeSave(state, savedAt, pendingMutations);
  } catch {
    return { ok: false, reason: 'serialization' };
  }

  try {
    const current = localStorage.getItem(STORAGE_KEY);
    if (!reset && current !== null && current === encoded && current === knownGoodPrimary) {
      return { ok: true, savedAt };
    }
    const currentValid =
      current !== null && (current === knownGoodPrimary || decodeStoredSave(current) !== null);
    if (currentValid && !reset) {
      // Preserve the entire previous checkpoint, including any pending edits.
      if (localStorage.getItem(BACKUP_KEY) !== current) localStorage.setItem(BACKUP_KEY, current);
    } else if (
      !currentValid &&
      !replaceDamaged &&
      (current !== null || localStorage.getItem(BACKUP_KEY) !== null)
    ) {
      return { ok: false, reason: 'recovery' };
    }
    localStorage.setItem(STORAGE_KEY, encoded);
    knownGoodPrimary = encoded;
    if (reset) localStorage.removeItem(BACKUP_KEY);
    return { ok: true, savedAt };
  } catch (error) {
    return {
      ok: false,
      reason:
        error instanceof DOMException && error.name === 'QuotaExceededError'
          ? 'quota'
          : 'unavailable',
    };
  }
}

function isSavedMutation(value: unknown): value is SavedMutation {
  if (!value || typeof value !== 'object') return false;
  const entry = value as {
    mutationId?: unknown;
    type?: unknown;
    action?: unknown;
    encoded?: unknown;
    expectedCost?: unknown;
  };
  if (
    typeof entry.mutationId !== 'number' ||
    !Number.isSafeInteger(entry.mutationId) ||
    entry.mutationId < 1
  ) {
    return false;
  }
  if (entry.type === 'action')
    return Array.isArray(entry.action) && typeof entry.action[0] === 'string';
  if (entry.type === 'replace')
    return entry.encoded === undefined || typeof entry.encoded === 'string';
  return (
    entry.type === 'build' &&
    typeof entry.encoded === 'string' &&
    entry.encoded.length <= MAX_BUILD_CODE_CHARS &&
    typeof entry.expectedCost === 'number' &&
    Number.isSafeInteger(entry.expectedCost) &&
    entry.expectedCost >= 0
  );
}

function decodeStoredSave(encoded: string): LoadedSave | null {
  try {
    const decoded = decodeSave(encoded);
    const state = hydrateSave(decoded.state);
    const elapsedSeconds = Math.max(0, (Date.now() - (state.lastSavedAt || Date.now())) / 1000);
    const pendingMutations = Array.isArray(decoded.pendingMutations)
      ? decoded.pendingMutations.filter(isSavedMutation)
      : [];
    return pendingMutations.length
      ? { state, elapsedSeconds, pendingMutations }
      : { state, elapsedSeconds };
  } catch {
    return null;
  }
}

export function inspectLocalStorageSave(): StorageSaveRead {
  let raw: string | null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    return { kind: 'unavailable' };
  }
  if (raw !== null) {
    const save = decodeStoredSave(raw);
    if (save) {
      knownGoodPrimary = raw;
      return { kind: 'loaded', save };
    }
  }
  try {
    const backupRaw = localStorage.getItem(BACKUP_KEY);
    if (raw === null && backupRaw === null) return { kind: 'empty' };
    return {
      kind: 'recovery',
      raw: raw ?? backupRaw,
      backup: backupRaw === null ? null : decodeStoredSave(backupRaw),
    };
  } catch {
    return raw === null ? { kind: 'unavailable' } : { kind: 'recovery', raw, backup: null };
  }
}

export function loadFromLocalStorage(): LoadedSave | null {
  const result = inspectLocalStorageSave();
  return result.kind === 'loaded' ? result.save : null;
}
