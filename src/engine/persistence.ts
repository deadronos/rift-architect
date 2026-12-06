import { createInitialGameState } from './simulation';
import { GameState } from './types';

const STORAGE_KEY = 'rift_architect_save_v1';

function toBase64Utf8(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64Utf8(b64: string): string {
  const binary = atob(b64.trim());
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function exportSaveString(state: GameState): string {
  const payload = {
    v: 1,
    savedAt: Date.now(),
    state: {
      ...state,
      lastSavedAt: Date.now(),
    },
  };
  return toBase64Utf8(JSON.stringify(payload));
}

export function importSaveString(encoded: string): GameState {
  const raw = fromBase64Utf8(encoded);
  const parsed = JSON.parse(raw) as { v?: number; state?: Partial<GameState> };
  if (!parsed || !parsed.state || typeof parsed.state.floor !== 'number') {
    throw new Error('Invalid Rift Architect save string');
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

export function saveToLocalStorage(state: GameState): void {
  try {
    const encoded = exportSaveString(state);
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
