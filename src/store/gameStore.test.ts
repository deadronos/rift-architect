import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => vi.unstubAllGlobals());

it('does not carry a recovery dialog into a remount without the save lock', async () => {
  const primary = 'rift_architect_save_v1';
  const damaged = 'unreadable original';
  const storage = new Map([[primary, damaged]]);
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', new EventTarget());

  let grantsLock = true;
  vi.stubGlobal('navigator', {
    locks: {
      request: (
        name: string,
        _options: unknown,
        callback: (lock: { name: string } | null) => Promise<void> | void,
      ) => Promise.resolve(callback(grantsLock ? { name } : null)),
    },
  });

  const { startSimulationLoop, useGameStore } = await import('./gameStore');
  let stop = startSimulationLoop();
  try {
    await vi.waitFor(() =>
      expect(useGameStore.getState().saveRecovery).toMatchObject({
        kind: 'recovery',
        raw: damaged,
      }),
    );

    stop();
    expect(useGameStore.getState().saveRecovery).toBeNull();

    grantsLock = false;
    stop = startSimulationLoop();
    await vi.waitFor(() => expect(useGameStore.getState().saveOwnership.role).toBe('secondary'));
    expect(useGameStore.getState().saveRecovery).toBeNull();
    expect(storage.get(primary)).toBe(damaged);
  } finally {
    stop();
  }
});
