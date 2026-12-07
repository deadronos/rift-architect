import { create } from 'zustand';
import { TICK_MS } from '../engine/data';
import { exportSaveString, loadFromLocalStorage, saveToLocalStorage } from '../engine/persistence';
import type { PlayerAction, PlayerActions } from '../engine/playerActions';
import { createInitialGameState, createSimWorld } from '../engine/simulation';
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

const loaded = loadFromLocalStorage();
const initialState = loaded?.state ?? createInitialGameState();
const initialWorld = createSimWorld(initialState);

// R3F reads snapshots directly from its frame callback, independently of Zustand.
const presentation = {
  frame: buildRenderFrame(initialState, initialWorld),
  receivedAt: performance.now(),
  connectionVersion: 0,
};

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

type SaveImportResult = { ok: true } | { ok: false; error: string };

export interface GameStore extends PlayerActions {
  gameState: GameState;
  stats: HeroDerivedStats;
  hud: FloorHudSnapshot;
  offlineReport: OfflineReport | null;
  dismissOfflineReport: () => void;
  getExportString: () => Promise<string>;
  importSave: (encoded: string) => Promise<SaveImportResult>;
  hardReset: () => Promise<SaveImportResult>;
}

interface SimulationConnection {
  send(command: SimulationCommand): void;
  close(): void;
}

type SaveRequest =
  | { type: 'export'; resolve(value: string): void; reject(error: Error): void }
  | { type: 'replace'; resolve(result: SaveImportResult): void };

let connection: SimulationConnection | undefined;
let checkpoint: Checkpoint | undefined;
let pendingMutations = loaded?.pendingMutations ?? [];
let nextRequestId =
  pendingMutations.reduce((id, mutation) => Math.max(id, mutation.mutationId), 0) + 1;
const saveRequests = new Map<number, SaveRequest>();

function sendMutation(active: SimulationConnection, mutation: SavedMutation) {
  pendingMutations.push(mutation);
  writeCheckpoint();
  active.send(mutation);
}

function sendAction(...action: PlayerAction) {
  if (!connection) return;
  sendMutation(connection, { type: 'action', mutationId: nextRequestId++, action });
}

function replaceSave(encoded?: string): Promise<SaveImportResult> {
  const active = connection;
  if (!active) return Promise.resolve({ ok: false, error: 'Simulation is unavailable.' });
  return new Promise((resolve) => {
    const requestId = nextRequestId++;
    saveRequests.set(requestId, { type: 'replace', resolve });
    sendMutation(active, { type: 'replace', mutationId: requestId, encoded });
  });
}

export const useGameStore = create<GameStore>((set) => ({
  gameState: initialState,
  stats: computeHeroStats(initialState, initialWorld.hero.buffs),
  hud: buildHudSnapshot(initialWorld),
  offlineReport: null,
  dismissOfflineReport: () => set({ offlineReport: null }),
  toggleEcoMode: () => sendAction('toggleEcoMode'),
  togglePaused: () => sendAction('togglePaused'),
  setSimSpeed: (speed) => sendAction('setSimSpeed', speed),
  equipItem: (id) => sendAction('equipItem', id),
  unequipSlot: (slot) => sendAction('unequipSlot', slot),
  salvageItem: (id) => sendAction('salvageItem', id),
  salvageAllNonUnique: () => sendAction('salvageAllNonUnique'),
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
  addTier2Rule: () => sendAction('addTier2Rule'),
  updateTier2Rule: (id, patch) => sendAction('updateTier2Rule', id, patch),
  removeTier2Rule: (id) => sendAction('removeTier2Rule', id),
  toggleTier3AutoEquip: () => sendAction('toggleTier3AutoEquip'),
  updateFilterWeight: (stat, value) => sendAction('updateFilterWeight', stat, value),
  setFloorMode: (mode, farmFloor) => sendAction('setFloorMode', mode, farmFloor),
  activateRiftMod: (modId) => sendAction('activateRiftMod', modId),
  buyParagonNode: (nodeId) => sendAction('buyParagonNode', nodeId),
  performPrestige: (nextClass) => sendAction('performPrestige', nextClass),
  getExportString: () => {
    const active = connection;
    if (!active) return Promise.reject(new Error('Simulation is unavailable.'));
    return new Promise((resolve, reject) => {
      const requestId = nextRequestId++;
      saveRequests.set(requestId, { type: 'export', resolve, reject });
      active.send({ type: 'export', requestId });
    });
  },
  importSave: (encoded) => replaceSave(encoded),
  hardReset: () => replaceSave(),
}));

function writeCheckpoint() {
  if (!checkpoint && pendingMutations.length === 0) return;
  saveToLocalStorage(
    checkpoint?.state ?? initialState,
    checkpoint?.savedAt ?? initialState.lastSavedAt,
    pendingMutations,
  );
}

function receive(event: SimulationEvent) {
  switch (event.type) {
    case 'render':
      presentation.frame = event.frame;
      presentation.receivedAt = performance.now();
      break;
    case 'checkpoint':
      checkpoint = event;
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
    state: checkpoint?.state ?? initialState,
    elapsedSeconds: checkpoint
      ? Math.max(0, (Date.now() - checkpoint.savedAt) / 1000)
      : (loaded?.elapsedSeconds ?? 0),
    visible: !document.hidden,
    appliedMutationId: checkpoint?.appliedMutationId,
    pendingMutations,
  });
}

export function startSimulationLoop(): () => void {
  if (connection) return () => {};

  try {
    const worker = new Worker(new URL('../engine/simulation.worker.ts', import.meta.url), {
      type: 'module',
    });
    const workerConnection: SimulationConnection = {
      send: (command) => worker.postMessage(command),
      close: () => {
        worker.onmessage = null;
        worker.onerror = null;
        worker.terminate();
      },
    };
    worker.onmessage = ({ data }: MessageEvent<SimulationEvent>) => receive(data);
    worker.onerror = (error) => {
      error.preventDefault();
      workerConnection.close();
      cancelSaveRequests(true);
      connection = createLocalConnection();
      initialize(connection);
    };
    connection = workerConnection;
  } catch {
    connection = createLocalConnection();
  }
  initialize(connection);

  function syncVisibility() {
    if (document.hidden) writeCheckpoint();
    connection?.send({ type: 'visibility', visible: !document.hidden });
  }

  window.addEventListener('pagehide', writeCheckpoint);
  document.addEventListener('visibilitychange', syncVisibility);

  return () => {
    document.removeEventListener('visibilitychange', syncVisibility);
    window.removeEventListener('pagehide', writeCheckpoint);
    writeCheckpoint();
    connection?.close();
    connection = undefined;
    cancelSaveRequests();
  };
}
