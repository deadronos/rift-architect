import { create } from 'zustand';
import { reviewBuildCode, type BuildResult } from '../engine/buildCodes';
import { TICK_MS } from '../engine/data';
import {
  exportSaveString,
  inspectLocalStorageSave,
  saveToLocalStorage,
  type SaveWriteResult,
  type StorageSaveRead,
} from '../engine/persistence';
import type { PlayerAction, PlayerActions } from '../engine/playerActions';
import {
  createSaveOwnershipController,
  type SaveOwnershipController,
  type SaveOwnershipStatus,
} from '../engine/saveOwnership';
import { createInitialGameState, rebuildSimWorld } from '../engine/simulation';
import {
  createScheduledSimulation,
  type Checkpoint,
  type SavedMutation,
  type SimulationCommand,
  type SimulationEvent,
} from '../engine/simulationDriver';
import {
  buildHudSnapshot,
  buildRenderFrame,
  type FloorHudSnapshot,
} from '../engine/simulationPresentation';
import { computeHeroStats } from '../engine/stats';
import type { GameState, HeroDerivedStats, OfflineReport } from '../engine/types';

const initialRead = inspectLocalStorageSave();
const initialLoaded = initialRead.kind === 'loaded' ? initialRead.save : null;
let baseState = initialLoaded?.state ?? createInitialGameState();
let baseElapsedSeconds = initialLoaded?.elapsedSeconds ?? 0;
const initialWorld = rebuildSimWorld(baseState);

// R3F reads snapshots directly from its frame callback, independently of Zustand.
const presentation = {
  frame: buildRenderFrame(baseState, initialWorld),
  receivedAt: performance.now(),
  connectionVersion: 0,
};

const renderSyncListeners = new Set<() => void>();

export function subscribeRenderSync(listener: () => void) {
  renderSyncListeners.add(listener);
  return () => {
    renderSyncListeners.delete(listener);
  };
}

function notifyRenderSync() {
  renderSyncListeners.forEach((listener) => listener());
}

export function getRenderFrame() {
  return presentation.frame;
}

export function getRenderConnectionVersion(): number {
  return presentation.connectionVersion;
}

export function getRenderAlpha(): number {
  const { frame, receivedAt } = presentation;
  return frame.paused
    ? 1
    : Math.min(1, (performance.now() - receivedAt) / (TICK_MS / frame.simSpeed));
}

type SaveRecovery = Extract<StorageSaveRead, { kind: 'recovery' | 'unavailable' }>;

type SaveImportResult = { ok: true } | { ok: false; error: string };

export interface GameStore extends PlayerActions {
  gameState: GameState;
  stats: HeroDerivedStats;
  hud: FloorHudSnapshot;
  offlineReport: OfflineReport | null;
  saveOwnership: SaveOwnershipStatus;
  saveStatus: SaveWriteResult | null;
  saveRecovery: SaveRecovery | null;
  resolveSaveRecovery: (choice: 'backup' | 'fresh') => void;
  dismissOfflineReport: () => void;
  retrySaveOwnership: () => Promise<void>;
  getExportString: () => Promise<string>;
  importSave: (encoded: string) => Promise<SaveImportResult>;
  importBuild: (encoded: string, expectedCost: number) => Promise<BuildResult>;
  hardReset: () => Promise<SaveImportResult>;
}

interface SimulationConnection {
  send(command: SimulationCommand): void;
  close(): void;
}

type SaveRequest =
  | { type: 'export'; resolve(value: string): void; reject(error: Error): void }
  | { type: 'replace'; resolve(result: SaveImportResult): void }
  | { type: 'build'; resolve(result: BuildResult): void };

let connection: SimulationConnection | undefined;
let ownership: SaveOwnershipController | undefined;
let checkpoint: Checkpoint | undefined;
let pendingMutations: SavedMutation[] = [];
let nextRequestId = 1;
let replaceDamaged = false;
let sessionOnly = false;
let resetBackup = false;
const saveRequests = new Map<number, SaveRequest>();

function sendMutation(active: SimulationConnection, mutation: SavedMutation) {
  if (!ownership?.isActiveWriter()) return;
  pendingMutations.push(mutation);
  writeCheckpoint();
  active.send(mutation);
}

function sendAction(...action: PlayerAction) {
  if (!connection || !ownership?.isActiveWriter()) return;
  sendMutation(connection, { type: 'action', mutationId: nextRequestId++, action });
}

function replaceSave(encoded?: string): Promise<SaveImportResult> {
  const active = connection;
  if (!active || !ownership?.isActiveWriter()) {
    return Promise.resolve({
      ok: false,
      error:
        ownership?.getStatus().reason ??
        'This tab does not hold the active save lock and cannot modify saved data.',
    });
  }
  return new Promise((resolve) => {
    const requestId = nextRequestId++;
    saveRequests.set(requestId, { type: 'replace', resolve });
    sendMutation(active, { type: 'replace', mutationId: requestId, encoded });
  });
}

export const useGameStore = create<GameStore>((set, get) => ({
  gameState: baseState,
  stats: computeHeroStats(baseState, initialWorld.hero.buffs),
  hud: buildHudSnapshot(initialWorld),
  offlineReport: null,
  saveOwnership: { role: 'checking', canWrite: false },
  saveStatus: null,
  saveRecovery: null,
  resolveSaveRecovery: (choice) => {
    const recovery = get().saveRecovery;
    if (!recovery || connection || !ownership?.isActiveWriter()) return;
    if (choice === 'backup' && (recovery.kind !== 'recovery' || !recovery.backup)) return;
    const backup = choice === 'backup' && recovery.kind === 'recovery' ? recovery.backup : null;
    replaceDamaged = recovery.kind === 'recovery';
    sessionOnly = recovery.kind === 'unavailable';
    startOwnedSimulation(backup ? { kind: 'loaded', save: backup } : { kind: 'empty' });
  },
  dismissOfflineReport: () => set({ offlineReport: null }),
  retrySaveOwnership: async () => {
    if (!ownership) return;
    const status = await ownership.acquire();
    if (status.role === 'active' && status.canWrite && !connection) {
      activateOwnedSimulation();
    }
  },
  toggleEcoMode: () => sendAction('toggleEcoMode'),
  togglePaused: () => sendAction('togglePaused'),
  setSimSpeed: (speed) => sendAction('setSimSpeed', speed),
  equipItem: (id) => sendAction('equipItem', id),
  unequipSlot: (slot) => sendAction('unequipSlot', slot),
  salvageItem: (id) => sendAction('salvageItem', id),
  salvageAllNonUnique: (itemIds) => {
    if (itemIds === undefined) sendAction('salvageAllNonUnique');
    else sendAction('salvageAllNonUnique', itemIds);
  },
  claimOverflowItem: (itemId) => sendAction('claimOverflowItem', itemId),
  claimAllOverflow: () => sendAction('claimAllOverflow'),
  craftReforge: (id, equipped, lock) => {
    if (lock === undefined) sendAction('craftReforge', id, equipped);
    else sendAction('craftReforge', id, equipped, lock);
  },
  craftUpgrade: (id, equipped) => sendAction('craftUpgrade', id, equipped),
  lockHeirloom: (slot) => sendAction('lockHeirloom', slot),
  clearHeirloom: () => sendAction('clearHeirloom'),
  addGambitSlot: () => sendAction('addGambitSlot'),
  updateGambit: (id, patch) => sendAction('updateGambit', id, patch),
  moveGambit: (id, direction) => sendAction('moveGambit', id, direction),
  removeGambit: (id) => sendAction('removeGambit', id),
  unlockFilterTier: (tier) => sendAction('unlockFilterTier', tier),
  toggleAutoSalvageRarity: (rarity) => sendAction('toggleAutoSalvageRarity', rarity),
  dismissAutoSalvageGuidance: () => sendAction('dismissAutoSalvageGuidance'),
  applyAutoSalvageRules: (rarities, unlockTier1) => {
    if (unlockTier1 === undefined) sendAction('applyAutoSalvageRules', rarities);
    else sendAction('applyAutoSalvageRules', rarities, unlockTier1);
  },
  addTier2Rule: () => sendAction('addTier2Rule'),
  updateTier2Rule: (id, patch) => sendAction('updateTier2Rule', id, patch),
  removeTier2Rule: (id) => sendAction('removeTier2Rule', id),
  toggleTier3AutoEquip: () => sendAction('toggleTier3AutoEquip'),
  updateFilterWeight: (stat, value) => sendAction('updateFilterWeight', stat, value),
  setFloorMode: (mode, farmFloor) => sendAction('setFloorMode', mode, farmFloor),
  dismissPushFarmGuidance: (reason) => {
    if (reason === undefined) sendAction('dismissPushFarmGuidance');
    else sendAction('dismissPushFarmGuidance', reason);
  },
  activateRiftMod: (modId) => sendAction('activateRiftMod', modId),
  buyParagonNode: (nodeId) => sendAction('buyParagonNode', nodeId),
  performPrestige: (nextClass) => sendAction('performPrestige', nextClass),
  dismissFirstRunGuidance: () => sendAction('dismissFirstRunGuidance'),
  getExportString: () => {
    const active = connection;
    if (!active || !ownership?.isActiveWriter()) {
      try {
        return Promise.resolve(exportSaveString(get().gameState));
      } catch (error) {
        return Promise.reject(
          error instanceof Error ? error : new Error('Simulation is unavailable.'),
        );
      }
    }
    return new Promise((resolve, reject) => {
      const requestId = nextRequestId++;
      saveRequests.set(requestId, { type: 'export', resolve, reject });
      active.send({ type: 'export', requestId });
    });
  },
  importSave: (encoded) => replaceSave(encoded),
  importBuild: (encoded, expectedCost) => {
    const active = connection;
    if (!active || !ownership?.isActiveWriter()) {
      return Promise.resolve({ ok: false, error: 'Only the active save tab can apply a build.' });
    }
    const review = reviewBuildCode(get().gameState, encoded);
    if (!review.ok) return Promise.resolve(review);
    if (expectedCost !== review.cost) {
      return Promise.resolve({
        ok: false,
        error: 'Your Paragon ranks or points changed. Review the build again.',
      });
    }
    return new Promise((resolve) => {
      const requestId = nextRequestId++;
      saveRequests.set(requestId, { type: 'build', resolve });
      sendMutation(active, { type: 'build', mutationId: requestId, encoded, expectedCost });
    });
  },
  hardReset: () => replaceSave(),
}));

function writeCheckpoint() {
  if (!ownership?.isActiveWriter() || sessionOnly) return;
  if (!checkpoint && pendingMutations.length === 0) return;
  const result = saveToLocalStorage(
    checkpoint?.state ?? baseState,
    checkpoint?.savedAt ?? baseState.lastSavedAt,
    pendingMutations,
    { replaceDamaged, reset: resetBackup },
  );
  if (result.ok) {
    replaceDamaged = false;
    resetBackup = false;
  }
  const previous = useGameStore.getState().saveStatus;
  if (
    !previous ||
    previous.ok !== result.ok ||
    (previous.ok && result.ok && previous.savedAt !== result.savedAt) ||
    (!previous.ok && !result.ok && previous.reason !== result.reason)
  ) {
    useGameStore.setState({ saveStatus: result });
  }
}

function receive(event: SimulationEvent) {
  switch (event.type) {
    case 'render':
      presentation.frame = event.frame;
      presentation.receivedAt = performance.now();
      if (event.reason === 'sync') notifyRenderSync();
      break;
    case 'checkpoint':
      checkpoint = event;
      resetBackup ||= pendingMutations.some(
        (mutation) =>
          mutation.mutationId <= event.appliedMutationId &&
          mutation.type === 'replace' &&
          mutation.encoded === undefined,
      );
      pendingMutations = pendingMutations.filter(
        (mutation) => mutation.mutationId > event.appliedMutationId,
      );
      if (event.save) writeCheckpoint();
      useGameStore.setState({ gameState: event.state, stats: event.stats, hud: event.hud });
      break;
    case 'offline-progress':
      useGameStore.setState({ offlineReport: event.report });
      break;
    case 'export-result': {
      const request = saveRequests.get(event.requestId);
      saveRequests.delete(event.requestId);
      if (request?.type === 'export') {
        try {
          request.resolve(exportSaveString(event.state, event.savedAt));
        } catch (error) {
          request.reject(error instanceof Error ? error : new Error('Save export failed.'));
        }
      }
      break;
    }
    case 'build-result': {
      const request = saveRequests.get(event.requestId);
      saveRequests.delete(event.requestId);
      if (request?.type === 'build') request.resolve(event);
      break;
    }
    case 'import-result': {
      const request = saveRequests.get(event.requestId);
      saveRequests.delete(event.requestId);
      if (event.ok) useGameStore.setState({ offlineReport: null });
      if (request?.type === 'replace') request.resolve(event);
      break;
    }
  }
}

function cancelSaveRequests(recoverMutations = false) {
  const error = 'Simulation connection was interrupted.';
  for (const [id, request] of saveRequests) {
    if (recoverMutations && pendingMutations.some((mutation) => mutation.mutationId === id))
      continue;
    if (request.type === 'export') request.reject(new Error(error));
    else request.resolve({ ok: false, error });
    saveRequests.delete(id);
  }
}

function createLocalConnection(): SimulationConnection {
  // Retain playability when the browser doesn't allow dedicated workers.
  let closed = false;
  const driver = createScheduledSimulation((event) => {
    const message = structuredClone(event);
    queueMicrotask(() => {
      if (!closed) receive(message);
    });
  });
  return {
    send: (command) => driver.receive(structuredClone(command)),
    close: () => {
      closed = true;
      driver.close();
    },
  };
}

function initialize(active: SimulationConnection) {
  presentation.connectionVersion += 1;
  presentation.frame = {
    ...presentation.frame,
    world: { ...presentation.frame.world, damageNumbers: [] },
  };
  active.send({
    type: 'init',
    state: checkpoint?.state ?? baseState,
    elapsedSeconds: checkpoint
      ? Math.max(0, (Date.now() - checkpoint.savedAt) / 1000)
      : baseElapsedSeconds,
    visible: !document.hidden,
    appliedMutationId: checkpoint?.appliedMutationId,
    pendingMutations,
  });
}

function activateOwnedSimulation() {
  if (connection || !ownership?.isActiveWriter()) return;

  // Always read the latest persisted checkpoint and journal inside lock ownership
  // before starting the worker so we never replay stale state or stale mutations.
  const read = inspectLocalStorageSave();
  if (read.kind === 'recovery' || read.kind === 'unavailable') {
    useGameStore.setState({ saveRecovery: read });
    return;
  }
  startOwnedSimulation(read);
}

function startOwnedSimulation(read: Extract<StorageSaveRead, { kind: 'loaded' | 'empty' }>) {
  const latest = read.kind === 'loaded' ? read.save : null;
  checkpoint = undefined;
  baseState = latest?.state ?? createInitialGameState();
  baseElapsedSeconds = latest ? Math.max(0, (Date.now() - baseState.lastSavedAt) / 1000) : 0;
  pendingMutations = latest?.pendingMutations ?? [];
  nextRequestId =
    pendingMutations.reduce((id, mutation) => Math.max(id, mutation.mutationId), 0) + 1;

  const freshWorld = rebuildSimWorld(baseState);
  presentation.frame = buildRenderFrame(baseState, freshWorld);
  presentation.receivedAt = performance.now();
  notifyRenderSync();
  useGameStore.setState({
    gameState: baseState,
    stats: computeHeroStats(baseState, freshWorld.hero.buffs),
    hud: buildHudSnapshot(freshWorld),
    offlineReport: null,
    saveRecovery: null,
    saveStatus: sessionOnly
      ? { ok: false, reason: 'unavailable' }
      : latest
        ? { ok: true, savedAt: latest.state.lastSavedAt }
        : null,
  });

  try {
    const worker = new Worker(new URL('../engine/simulation.worker.ts', import.meta.url), {
      type: 'module',
    });
    const workerConnection: SimulationConnection = {
      send: (command) => worker.postMessage(command),
      close: () => {
        worker.onmessage = null;
        worker.onmessageerror = null;
        worker.onerror = null;
        worker.terminate();
      },
    };
    worker.onmessage = ({ data }: MessageEvent<SimulationEvent>) => receive(data);
    const fallBack = (error: Event) => {
      error.preventDefault();
      workerConnection.close();
      cancelSaveRequests(true);
      if (!ownership?.isActiveWriter()) {
        connection = undefined;
        return;
      }
      connection = createLocalConnection();
      initialize(connection);
    };
    worker.onerror = fallBack;
    worker.onmessageerror = fallBack;
    connection = workerConnection;
  } catch {
    connection = createLocalConnection();
  }
  initialize(connection);
}

export function startSimulationLoop(): () => void {
  if (ownership) return () => {};

  const controller = createSaveOwnershipController();
  ownership = controller;
  let stopped = false;

  const unsubscribeOwnership = controller.subscribe((status) => {
    useGameStore.setState(
      status.canWrite ? { saveOwnership: status } : { saveOwnership: status, saveRecovery: null },
    );
  });
  useGameStore.setState({ saveOwnership: controller.getStatus() });

  void controller.acquire().then((status) => {
    if (stopped) return;
    if (status.role === 'active' && status.canWrite) {
      activateOwnedSimulation();
    }
  });

  function syncVisibility() {
    if (!ownership?.isActiveWriter()) return;
    if (document.hidden) writeCheckpoint();
    connection?.send({ type: 'visibility', visible: !document.hidden });
  }

  function handlePageHide() {
    if (!ownership?.isActiveWriter()) return;
    writeCheckpoint();
  }

  window.addEventListener('pagehide', handlePageHide);
  document.addEventListener('visibilitychange', syncVisibility);

  return () => {
    if (stopped) return;
    stopped = true;
    document.removeEventListener('visibilitychange', syncVisibility);
    window.removeEventListener('pagehide', handlePageHide);
    if (ownership?.isActiveWriter()) {
      writeCheckpoint();
    }
    connection?.close();
    connection = undefined;
    pendingMutations = [];
    checkpoint = undefined;
    replaceDamaged = false;
    sessionOnly = false;
    resetBackup = false;
    cancelSaveRequests();
    unsubscribeOwnership();
    controller.release();
    if (ownership === controller) {
      ownership = undefined;
      useGameStore.setState({ saveRecovery: null });
    }
  };
}
