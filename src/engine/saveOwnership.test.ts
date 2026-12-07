import { describe, expect, it } from 'vitest';
import { createSaveOwnershipController, SAVE_LOCK_NAME } from './saveOwnership';

function createFakeLockManager() {
  const held = new Set<string>();
  return {
    held,
    request(
      name: string,
      options: { ifAvailable?: boolean },
      callback: (lock: { name: string } | null) => Promise<void> | void,
    ): Promise<unknown> {
      if (options.ifAvailable && held.has(name)) {
        return Promise.resolve(callback(null));
      }
      held.add(name);
      return Promise.resolve()
        .then(() => callback({ name }))
        .finally(() => {
          held.delete(name);
        });
    },
  };
}

function createFakeStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}

describe('Single-writer save ownership (#25)', () => {
  it('grants one exclusive Web Lock writer and puts a second tab in read-only secondary mode', async () => {
    const locks = createFakeLockManager();
    const storage = createFakeStorage();

    const tabA = createSaveOwnershipController({ locks, storage });
    const tabB = createSaveOwnershipController({ locks, storage });

    const statusA = await tabA.acquire();
    expect(statusA).toEqual({ role: 'active', canWrite: true });
    expect(tabA.isActiveWriter()).toBe(true);
    expect(locks.held.has(SAVE_LOCK_NAME)).toBe(true);

    const statusB = await tabB.acquire();
    expect(statusB.role).toBe('secondary');
    expect(statusB.canWrite).toBe(false);
    expect(tabB.isActiveWriter()).toBe(false);

    // Retrying while Tab A still holds the lock keeps Tab B secondary.
    const retryWhileHeld = await tabB.acquire();
    expect(retryWhileHeld.role).toBe('secondary');
    expect(retryWhileHeld.canWrite).toBe(false);

    // Once Tab A closes/releases, Tab B can acquire ownership cleanly.
    tabA.release();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(tabA.isActiveWriter()).toBe(false);
    expect(locks.held.has(SAVE_LOCK_NAME)).toBe(false);

    const statusBAfterClose = await tabB.acquire();
    expect(statusBAfterClose).toEqual({ role: 'active', canWrite: true });
    expect(tabB.isActiveWriter()).toBe(true);

    tabB.release();
  });

  it('refuses to run an unprotected writer when Web Locks API is unavailable', async () => {
    const storage = createFakeStorage();
    const controller = createSaveOwnershipController({ locks: null, storage });

    const status = await controller.acquire();
    expect(status.role).toBe('unsupported');
    expect(status.canWrite).toBe(false);
    expect(status.reason).toContain('Web Locks');
    expect(controller.isActiveWriter()).toBe(false);

    controller.release();
  });

  it('reports unsupported safely when storage is unavailable or throws', async () => {
    const locks = createFakeLockManager();
    const brokenStorage = {
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };

    const controller = createSaveOwnershipController({ locks, storage: brokenStorage });
    const status = await controller.acquire();
    expect(status.role).toBe('unsupported');
    expect(status.canWrite).toBe(false);
    expect(controller.isActiveWriter()).toBe(false);

    controller.release();
  });

  it('reports unsupported safely when lock acquisition rejects', async () => {
    const storage = createFakeStorage();
    const rejectingLocks = {
      request: () => Promise.reject(new Error('SecurityError')),
    };

    const controller = createSaveOwnershipController({ locks: rejectingLocks, storage });
    const status = await controller.acquire();
    expect(status.role).toBe('unsupported');
    expect(status.canWrite).toBe(false);
    expect(controller.isActiveWriter()).toBe(false);

    controller.release();
  });

  it('coalesces rapid concurrent acquire() retries so double-clicking Retry never demotes the active writer', async () => {
    let requestCalls = 0;
    const baseLocks = createFakeLockManager();
    const countingLocks = {
      request(
        name: string,
        options: { ifAvailable?: boolean },
        callback: (lock: { name: string } | null) => Promise<void> | void,
      ) {
        requestCalls += 1;
        return new Promise((resolve) => {
          setTimeout(() => {
            resolve(baseLocks.request(name, options, callback));
          }, 5);
        });
      },
    };
    const storage = createFakeStorage();

    const tabA = createSaveOwnershipController({ locks: countingLocks, storage });
    const tabB = createSaveOwnershipController({ locks: countingLocks, storage });

    expect(await tabA.acquire()).toEqual({ role: 'active', canWrite: true });
    expect(await tabB.acquire()).toMatchObject({ role: 'secondary', canWrite: false });

    tabA.release();
    await new Promise((resolve) => setTimeout(resolve, 10));

    requestCalls = 0;
    const [firstRetry, secondRetry] = await Promise.all([tabB.acquire(), tabB.acquire()]);

    expect(requestCalls).toBe(1);
    expect(firstRetry).toEqual({ role: 'active', canWrite: true });
    expect(secondRetry).toEqual({ role: 'active', canWrite: true });
    expect(tabB.getStatus()).toEqual({ role: 'active', canWrite: true });
    expect(tabB.isActiveWriter()).toBe(true);

    tabB.release();
  });
});
