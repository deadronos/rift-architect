import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateItem } from './loot';
import {
  exportSaveString,
  importSaveString,
  inspectLocalStorageSave,
  loadFromLocalStorage,
  saveToLocalStorage,
} from './persistence';
import { createInitialGameState } from './simulation';
import type { SavedMutation } from './simulationDriver';

const STORAGE_KEY = 'rift_architect_save_v1';
const BACKUP_KEY = 'rift_architect_save_backup_v1';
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
    removeItem: (key: string) => entries.delete(key),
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
      { ...state, heroClass: 'missing-class' },
      { ...state, inventory: [null] },
      { ...state, simSpeed: 0 },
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
    expect(entries.has(BACKUP_KEY)).toBe(true);
    expect(loadFromLocalStorage()).toEqual({
      state: { ...state, paused: true },
      elapsedSeconds: 0,
    });
  });

  it('blocks autosave on corruption and makes the last good checkpoint recoverable', () => {
    const entries = installStorage();
    const earlier = createPopulatedSave();
    const pending: SavedMutation[] = [{ type: 'action', mutationId: 7, action: ['togglePaused'] }];
    expect(saveToLocalStorage(earlier, savedAt, pending).ok).toBe(true);
    const good = entries.get(STORAGE_KEY);
    expect(saveToLocalStorage({ ...earlier, paused: true }, savedAt + 5000).ok).toBe(true);
    expect(entries.get(BACKUP_KEY)).toBe(good);

    entries.set(STORAGE_KEY, 'unreadable original');
    expect(saveToLocalStorage(createInitialGameState())).toEqual({ ok: false, reason: 'recovery' });
    expect(entries.get(STORAGE_KEY)).toBe('unreadable original');
    const read = inspectLocalStorageSave();
    expect(read).toMatchObject({
      kind: 'recovery',
      raw: 'unreadable original',
      backup: { state: earlier, pendingMutations: pending },
    });
    if (read.kind !== 'recovery' || !read.backup) throw new Error('Expected backup');
    expect(
      saveToLocalStorage(read.backup.state, savedAt, pending, { replaceDamaged: true }).ok,
    ).toBe(true);
    expect(entries.get(BACKUP_KEY)).toBe(good);
    expect(loadFromLocalStorage()?.pendingMutations).toEqual(pending);
  });

  it.each([STORAGE_KEY, BACKUP_KEY])(
    'reports quota rather than losing the primary when %s cannot be written',
    (blocked) => {
      const entries = installStorage();
      const state = createPopulatedSave();
      saveToLocalStorage(state, savedAt);
      const original = entries.get(STORAGE_KEY);
      vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
        if (key === blocked) throw new DOMException('Full', 'QuotaExceededError');
        entries.set(key, value);
      });

      expect(saveToLocalStorage({ ...state, paused: true }, savedAt + 5000)).toEqual({
        ok: false,
        reason: 'quota',
      });
      expect(entries.get(STORAGE_KEY)).toBe(original);
      if (blocked === STORAGE_KEY) expect(entries.get(BACKUP_KEY)).toBe(original);
    },
  );

  it('clears pre-reset backups only after a fresh checkpoint is written', () => {
    const entries = installStorage();
    const state = createPopulatedSave();
    saveToLocalStorage(state, savedAt);
    saveToLocalStorage({ ...state, paused: true }, savedAt + 5000);
    expect(entries.has(BACKUP_KEY)).toBe(true);
    const fresh = createInitialGameState();
    const write = vi.spyOn(localStorage, 'setItem').mockImplementationOnce(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });
    expect(saveToLocalStorage(fresh, savedAt + 10000, [], { reset: true }).ok).toBe(false);
    expect(entries.has(BACKUP_KEY)).toBe(true);
    write.mockRestore();
    expect(saveToLocalStorage(fresh, savedAt + 10000, [], { reset: true }).ok).toBe(true);
    expect(loadFromLocalStorage()?.state.floor).toBe(1);
    expect(entries.has(BACKUP_KEY)).toBe(false);
  });

  it('distinguishes an empty slot from inaccessible storage or a missing primary with a backup', () => {
    const entries = installStorage();
    expect(inspectLocalStorageSave()).toEqual({ kind: 'empty' });
    entries.set(BACKUP_KEY, exportSaveString(createInitialGameState()));
    expect(inspectLocalStorageSave()).toMatchObject({
      kind: 'recovery',
      backup: { state: { floor: 1 } },
    });
    vi.spyOn(localStorage, 'getItem').mockImplementation(() => {
      throw new DOMException('Denied', 'SecurityError');
    });
    expect(inspectLocalStorageSave()).toEqual({ kind: 'unavailable' });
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
