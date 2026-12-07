import { unzlibSync, zlibSync } from 'fflate';
import { createInitialGameState } from './simulation';
import type { GameState } from './types';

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
  return (high << 16 | low) >>> 0;
}

function readSaveJson(bytes: Uint8Array): string {
  if (bytes[0] !== SAVE_FORMAT[0] || bytes[1] !== SAVE_FORMAT[1]) {
    return decoder.decode(bytes);
  }
  // A zlib stream includes a two-byte header and a four-byte checksum.
  if (bytes.length <= HEADER_BYTES + 6 || bytes[2] !== SAVE_FORMAT[2]) throw new Error(INVALID_SAVE);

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

export function exportSaveString(state: GameState, savedAt = Date.now()): string {
  const payload = {
    v: 1,
    savedAt,
    state: {
      ...state,
      lastSavedAt: savedAt,
    },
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

  const collections = [
    state.inventory,
    state.gambits,
    state.activeRiftMods,
    state.certifiedClears,
    state.log,
    state.lootFilter?.tier2Rules,
  ];
  return collections.every((value) => value === undefined || Array.isArray(value));
}

export function importSaveString(encoded: string): GameState {
  let parsed: { v?: number; state?: Partial<GameState> } | null;
  try {
    parsed = JSON.parse(readSaveJson(fromBase64(encoded)));
  } catch {
    throw new Error(INVALID_SAVE);
  }
  if (!parsed || !isValidSaveState(parsed.state)) {
    throw new Error(INVALID_SAVE);
  }

  const defaults = createInitialGameState();
  return {
    ...defaults,
    ...parsed.state,
    paragonRanks: {
      ...defaults.paragonRanks,
      ...(parsed.state.paragonRanks ?? {}),
    },
    equipment: {
      ...defaults.equipment,
      ...(parsed.state.equipment ?? {}),
    },
    lootFilter: {
      ...defaults.lootFilter,
      ...(parsed.state.lootFilter ?? {}),
      autoSalvageRarities: {
        ...defaults.lootFilter.autoSalvageRarities,
        ...(parsed.state.lootFilter?.autoSalvageRarities ?? {}),
      },
      weights: {
        ...defaults.lootFilter.weights,
        ...(parsed.state.lootFilter?.weights ?? {}),
      },
    },
  };
}

export function saveToLocalStorage(state: GameState, savedAt = Date.now()): void {
  try {
    const encoded = exportSaveString(state, savedAt);
    localStorage.setItem(STORAGE_KEY, encoded);
  } catch {
    // Ignore storage quota errors in restricted contexts
  }
}

export function loadFromLocalStorage(): { state: GameState; elapsedSeconds: number } | null {
  try {
    const encoded = localStorage.getItem(STORAGE_KEY);
    if (!encoded) return null;
    const state = importSaveString(encoded);
    const elapsedSeconds = Math.max(0, (Date.now() - (state.lastSavedAt || Date.now())) / 1000);
    return { state, elapsedSeconds };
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
