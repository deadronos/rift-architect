export const SAVE_LOCK_NAME = 'rift_architect_writer_lock_v1';

export type SaveOwnershipRole = 'checking' | 'active' | 'secondary' | 'unsupported';

export interface SaveOwnershipStatus {
  role: SaveOwnershipRole;
  canWrite: boolean;
  reason?: string;
}

interface LockHandle {
  name?: string;
}

interface LockManagerLike {
  request(
    name: string,
    options: { ifAvailable?: boolean },
    callback: (lock: LockHandle | null) => Promise<void> | void,
  ): Promise<unknown>;
}

interface StorageLike {
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface SaveOwnershipEnv {
  locks?: LockManagerLike | null;
  storage?: StorageLike | null;
}

export interface SaveOwnershipController {
  getStatus(): SaveOwnershipStatus;
  subscribe(listener: (status: SaveOwnershipStatus) => void): () => void;
  acquire(): Promise<SaveOwnershipStatus>;
  isActiveWriter(): boolean;
  release(): void;
}

function defaultEnv(): SaveOwnershipEnv {
  let storage: StorageLike | null = null;
  try {
    storage = typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    storage = null;
  }

  let locks: LockManagerLike | null = null;
  try {
    locks =
      typeof navigator !== 'undefined' && navigator.locks
        ? (navigator.locks as unknown as LockManagerLike)
        : null;
  } catch {
    locks = null;
  }

  return { locks, storage };
}

function canUseStorage(storage: StorageLike | null | undefined): storage is StorageLike {
  if (!storage) return false;
  try {
    const probeKey = '__rift_architect_storage_probe__';
    storage.setItem(probeKey, '1');
    storage.removeItem?.(probeKey);
    return true;
  } catch {
    return false;
  }
}

export function createSaveOwnershipController(
  envOverrides?: SaveOwnershipEnv,
): SaveOwnershipController {
  const env = { ...defaultEnv(), ...envOverrides };

  let status: SaveOwnershipStatus = {
    role: 'checking',
    canWrite: false,
  };
  let releaseLock: (() => void) | null = null;
  let pendingAcquire: Promise<SaveOwnershipStatus> | null = null;
  let disposed = false;

  const listeners = new Set<(next: SaveOwnershipStatus) => void>();

  function emitStatus(next: SaveOwnershipStatus) {
    status = next;
    for (const listener of listeners) {
      listener(status);
    }
  }

  function releaseCurrentLock() {
    const releaseFn = releaseLock;
    releaseLock = null;
    releaseFn?.();
  }

  async function acquire(): Promise<SaveOwnershipStatus> {
    if (disposed) return status;
    if (status.role === 'active' && status.canWrite && releaseLock) {
      return status;
    }
    if (pendingAcquire) {
      return pendingAcquire;
    }

    pendingAcquire = runAcquire().finally(() => {
      pendingAcquire = null;
    });
    return pendingAcquire;
  }

  async function runAcquire(): Promise<SaveOwnershipStatus> {
    if (!canUseStorage(env.storage)) {
      releaseCurrentLock();
      const next: SaveOwnershipStatus = {
        role: 'unsupported',
        canWrite: false,
        reason: 'Browser storage is unavailable; progress cannot be saved in this tab.',
      };
      emitStatus(next);
      return next;
    }

    const locks = env.locks;
    if (!locks || typeof locks.request !== 'function') {
      releaseCurrentLock();
      const next: SaveOwnershipStatus = {
        role: 'unsupported',
        canWrite: false,
        reason:
          'Web Locks API is unavailable in this browser. Saving is disabled to prevent cross-tab save corruption.',
      };
      emitStatus(next);
      return next;
    }

    return new Promise<SaveOwnershipStatus>((resolve) => {
      let settled = false;
      const settle = (next: SaveOwnershipStatus) => {
        if (settled) return;
        settled = true;
        resolve(next);
      };

      const lockPromise = locks.request(SAVE_LOCK_NAME, { ifAvailable: true }, (lock) => {
        if (disposed) {
          settle(status);
          return;
        }
        if (!lock) {
          const next: SaveOwnershipStatus = {
            role: 'secondary',
            canWrite: false,
            reason:
              'Another tab is currently the active Rift Architect session. Close the other tab, then retry to resume from the latest save.',
          };
          emitStatus(next);
          settle(next);
          return;
        }

        const holdPromise = new Promise<void>((release) => {
          releaseLock = release;
        });

        const next: SaveOwnershipStatus = {
          role: 'active',
          canWrite: true,
        };
        emitStatus(next);
        settle(next);

        return holdPromise;
      });

      Promise.resolve(lockPromise).catch(() => {
        releaseLock = null;
        const next: SaveOwnershipStatus = {
          role: 'unsupported',
          canWrite: false,
          reason:
            'Save lock could not be acquired in this browser context. Saving is disabled to prevent cross-tab corruption.',
        };
        if (!disposed) {
          emitStatus(next);
        }
        settle(next);
      });
    });
  }

  return {
    getStatus: () => status,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    acquire,
    isActiveWriter: () =>
      !disposed && status.role === 'active' && status.canWrite && releaseLock !== null,
    release() {
      if (disposed) return;
      disposed = true;
      pendingAcquire = null;
      releaseCurrentLock();
      status = { role: 'secondary', canWrite: false };
      listeners.clear();
    },
  };
}
