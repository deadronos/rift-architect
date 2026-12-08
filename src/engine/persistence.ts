import { unzlibSync, zlibSync } from 'fflate';
import { RIFT_MODIFIERS, UNIQUE_CLAIM_OVERFLOW_CAPACITY } from './data';
import { hydrateFirstRunGuidance } from './firstRunGuidance';
import { isClearedFloor } from './floorProgress';
import { hasValidTier2RuleOptions } from './loot';
import { createInitialGameState } from './simulation';
import type { SavedMutation } from './simulationDriver';
import type { ClearedFloorRange, GameState } from './types';

const STORAGE_KEY = 'rift_architect_save_v1';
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
    v: 1,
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

function isValidSaveState(state: Partial<GameState> | undefined): state is Partial<GameState> {
  if (
    !state ||
    typeof state.floor !== 'number' ||
    !Number.isSafeInteger(state.floor) ||
    state.floor < 1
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
  let parsed: { state?: Partial<GameState>; pendingMutations?: unknown } | null;
  try {
    parsed = JSON.parse(readSaveJson(fromBase64(encoded)));
  } catch {
    throw new Error(INVALID_SAVE);
  }
  if (!parsed || !isValidSaveState(parsed.state)) {
    throw new Error(INVALID_SAVE);
  }
  return { state: parsed.state, pendingMutations: parsed.pendingMutations };
}

function hydrateSave(state: Partial<GameState>): GameState {
  const defaults = createInitialGameState();
  const hydrated: GameState = {
    ...defaults,
    ...state,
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
        .filter((item) => item && typeof item === 'object' && item.rarity === 'unique')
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

export function saveToLocalStorage(
  state: GameState,
  savedAt = Date.now(),
  pendingMutations: SavedMutation[] = [],
): void {
  try {
    // The base checkpoint and its unacknowledged edits are committed together.
    const encoded = encodeSave(state, savedAt, pendingMutations);
    localStorage.setItem(STORAGE_KEY, encoded);
  } catch {
    // Ignore storage quota errors in restricted contexts
  }
}

function isSavedMutation(value: unknown): value is SavedMutation {
  if (!value || typeof value !== 'object') return false;
  const entry = value as {
    mutationId?: unknown;
    type?: unknown;
    action?: unknown;
    encoded?: unknown;
  };
  if (
    typeof entry.mutationId !== 'number' ||
    !Number.isSafeInteger(entry.mutationId) ||
    entry.mutationId < 1
  ) {
    return false;
  }
  return entry.type === 'action'
    ? Array.isArray(entry.action) && typeof entry.action[0] === 'string'
    : entry.type === 'replace' &&
        (entry.encoded === undefined || typeof entry.encoded === 'string');
}

export function loadFromLocalStorage(): {
  state: GameState;
  elapsedSeconds: number;
  pendingMutations?: SavedMutation[];
} | null {
  try {
    const encoded = localStorage.getItem(STORAGE_KEY);
    if (!encoded) return null;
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

export function clearLocalStorageSave(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}
