import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateItem } from './loot';
import {
  exportSaveString,
  importSaveString,
  loadFromLocalStorage,
  saveToLocalStorage,
} from './persistence';
import { createInitialGameState } from './simulation';
import type { SavedMutation } from './simulationDriver';

const STORAGE_KEY = 'rift_architect_save_v1';
const savedAt = 1_767_225_600_000;

function legacySave(state: { lastSavedAt: number }): string {
  const json = JSON.stringify({ v: 1, savedAt: state.lastSavedAt, state });
  return btoa(
    Array.from(new TextEncoder().encode(json), (byte) => String.fromCharCode(byte)).join(''),
  );
}

function createPopulatedSave() {
  const state = createInitialGameState();
  state.floor = 57;
  state.maxFloorThisSeason = 56;
  state.level = 45;
  state.lastSavedAt = savedAt;
  let seed = 42;
  const rng = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  state.inventory = Array.from({ length: 30 }, (_, index) => {
    const item = generateItem(state.floor, 0, { forcedRarity: 'epic', rng });
    return { ...item, id: `item-${index}` };
  });
  state.inventory[0].name = 'Épée de l’éclipse 🌑';
  return state;
}

function installStorage() {
  const entries = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    setItem: (key: string, value: string) => entries.set(key, value),
    getItem: (key: string) => entries.get(key) ?? null,
  });
  return entries;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Save persistence', () => {
  it.each([
    ['new game', createInitialGameState],
    ['full inventory', createPopulatedSave],
  ])(
    'exports a %s in less than half the previous size with full round-trip fidelity',
    (_name, createState) => {
      vi.spyOn(Date, 'now').mockReturnValue(savedAt);
      const state = createState();
      expect(state.lastSavedAt).toBe(savedAt);

      const encoded = exportSaveString(state);

      expect(() => atob(encoded)).not.toThrow();
      expect(encoded.length).toBeLessThan(legacySave(state).length / 2);
      expect(importSaveString(encoded)).toEqual(state);
    },
  );

  it('imports legacy base64 JSON from exports and the existing storage key', () => {
    const state = createPopulatedSave();
    const entries = installStorage();
    const legacy = legacySave(state);
    entries.set(STORAGE_KEY, legacy);
    vi.spyOn(Date, 'now').mockReturnValue(savedAt + 5_000);

    expect(importSaveString(legacy)).toEqual(state);
    expect(loadFromLocalStorage()).toEqual({ state, elapsedSeconds: 5 });
  });

  it('stores the compressed form at the checkpoint time supplied by the caller', () => {
    const entries = installStorage();
    const state = createPopulatedSave();
    vi.spyOn(Date, 'now').mockReturnValue(savedAt + 5_000);

    saveToLocalStorage(state, savedAt);

    const stored = entries.get(STORAGE_KEY)!;
    expect(stored.length).toBeLessThan(legacySave(state).length / 2);
    expect(loadFromLocalStorage()).toEqual({ state, elapsedSeconds: 5 });
  });

  it('rejects invalid game data inside otherwise well-formed legacy JSON', () => {
    const state = createInitialGameState();

    for (const invalidState of [
      { ...state, floor: 0 },
      { ...state, inventory: null },
      { ...state, xpToNext: 0 },
    ]) {
      expect(() => importSaveString(legacySave(invalidState))).toThrow(
        'Invalid Rift Architect save string',
      );
    }
  });

  it('stores pending menu changes with their base checkpoint in one record', () => {
    const entries = installStorage();
    const state = createPopulatedSave();
    const actions: SavedMutation[] = [
      { type: 'action', mutationId: 4, action: ['togglePaused'] },
      { type: 'replace', mutationId: 5 },
      { type: 'action', mutationId: 6, action: ['setSimSpeed', 4] },
    ];
    vi.spyOn(Date, 'now').mockReturnValue(savedAt);

    saveToLocalStorage(state, savedAt, actions);

    expect(entries.size).toBe(1);
    expect(loadFromLocalStorage()).toEqual({ state, elapsedSeconds: 0, pendingMutations: actions });
    expect(importSaveString(entries.get(STORAGE_KEY)!)).toEqual(state);

    saveToLocalStorage({ ...state, paused: true }, savedAt);
    expect(loadFromLocalStorage()).toEqual({
      state: { ...state, paused: true },
      elapsedSeconds: 0,
    });
  });

  it('rejects malformed, truncated and checksum-damaged saves', () => {
    const entries = installStorage();
    const valid = exportSaveString(createInitialGameState());
    const binary = atob(valid);
    const damaged = btoa(
      binary.slice(0, -1) + String.fromCharCode(binary.charCodeAt(binary.length - 1) ^ 1),
    );

    for (const invalid of ['***', btoa('not JSON'), btoa(binary.slice(0, -8)), damaged]) {
      expect(() => importSaveString(invalid)).toThrow('Invalid Rift Architect save string');
      entries.set(STORAGE_KEY, invalid);
      expect(loadFromLocalStorage()).toBeNull();
    }
  });
});
