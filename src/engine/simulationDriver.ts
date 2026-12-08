import { applyBuildCode, type BuildResult } from './buildCodes';
import { TICK_MS } from './data';
import { importSaveString } from './persistence';
import { nextRandom } from './random';
import { createPlayerActionHandler, type PlayerAction } from './playerActions';
import {
  computeOfflineProgress,
  createInitialGameState,
  rebuildSimWorld,
  stepSimulation,
} from './simulation';
import {
  buildHudSnapshot,
  buildRenderFrame,
  type FloorHudSnapshot,
  type RenderFrame,
} from './simulationPresentation';
import { computeHeroStats } from './stats';
import type { GameState, HeroDerivedStats, OfflineReport } from './types';

const UI_UPDATE_MS = 250;
const AUTOSAVE_MS = 5000;
const MAX_TICKS_PER_WAKE = 300;
const LIVE_REPLAY_MS = 60_000;
const MIN_OFFLINE_MS = 30_000;

export type SavedMutation =
  | { type: 'action'; mutationId: number; action: PlayerAction }
  | { type: 'replace'; mutationId: number; encoded?: string }
  | { type: 'build'; mutationId: number; encoded: string; expectedCost: number };

export type SimulationCommand =
  | {
      type: 'init';
      state: GameState;
      elapsedSeconds: number;
      visible: boolean;
      appliedMutationId?: number;
      pendingMutations?: SavedMutation[];
    }
  | SavedMutation
  | { type: 'visibility'; visible: boolean }
  | { type: 'export'; requestId: number };

export type Checkpoint = {
  type: 'checkpoint';
  state: GameState;
  stats: HeroDerivedStats;
  hud: FloorHudSnapshot;
  savedAt: number;
  save: boolean;
  appliedMutationId: number;
};

export type ImportResult =
  | { type: 'import-result'; requestId: number; ok: true }
  | { type: 'import-result'; requestId: number; ok: false; error: string };

type BuildImportResult = { type: 'build-result'; requestId: number } & BuildResult;

export type SimulationEvent =
  | Checkpoint
  | ImportResult
  | BuildImportResult
  | { type: 'render'; reason: 'tick' | 'sync'; frame: RenderFrame }
  | { type: 'offline-progress'; report: OfflineReport }
  | { type: 'export-result'; requestId: number; state: GameState; savedAt: number };

export function createSimulationDriver(
  emit: (event: SimulationEvent) => void,
  now: () => { wallMs: number; monotonicMs: number },
  scheduleContinuation: (resume: () => void) => void,
) {
  let runtime: ReturnType<typeof initRuntime> | undefined;
  let visible = true;
  let lastWake = now();
  let elapsedSinceInit = 0;
  let lastSave = 0;
  let lastUiUpdate = 0;
  let accumulatorMs = 0;
  let pendingOfflineMs = 0;
  let continuationScheduled = false;
  let appliedMutationId = 0;
  let encounterRevision = 0;
  const queuedCommands: Exclude<SimulationCommand, { type: 'init' }>[] = [];

  function initRuntime(state: GameState) {
    const next = { state, world: rebuildSimWorld(state) };
    return Object.assign(next, { applyAction: createPlayerActionHandler(next) });
  }

  function publishRender(reason: 'tick' | 'sync') {
    if (runtime && visible) {
      emit({
        type: 'render',
        reason,
        frame: buildRenderFrame(runtime.state, runtime.world, encounterRevision),
      });
    }
  }

  function publishCheckpoint(save: boolean) {
    if (!runtime) return;
    if (save) lastSave = elapsedSinceInit;
    lastUiUpdate = elapsedSinceInit;
    const { state, world } = runtime;
    emit({
      type: 'checkpoint',
      state,
      stats: computeHeroStats(state, world.hero.buffs),
      hud: buildHudSnapshot(world),
      savedAt: lastWake.wallMs,
      save,
      appliedMutationId,
    });
  }

  function pump() {
    if (!runtime) return;
    const time = now();
    // The monotonic clock keeps ticks moving if the wall clock rolls back. The
    // wall clock also measures system sleep on platforms that pause performance.now().
    const monotonicDelta = Math.max(0, time.monotonicMs - lastWake.monotonicMs);
    const wallDelta = time.wallMs - lastWake.wallMs;
    // Ignore wall-clock rounding on normal wakes so it cannot bias the tick rate.
    const elapsed = wallDelta > monotonicDelta + 1000 ? wallDelta : monotonicDelta;
    lastWake = time;
    elapsedSinceInit += elapsed;

    const { state, world } = runtime;
    let ticks = 0;
    let report: OfflineReport | null = null;
    if (!state.paused) {
      // Replay ordinary timer batching exactly. After a longer suspension, use
      // the certified rate for the time beyond the live replay window.
      const liveElapsed = elapsed < LIVE_REPLAY_MS + MIN_OFFLINE_MS ? elapsed : LIVE_REPLAY_MS;
      accumulatorMs += liveElapsed * state.simSpeed;
      pendingOfflineMs += elapsed - liveElapsed;

      ticks = Math.min(MAX_TICKS_PER_WAKE, Math.floor(accumulatorMs / TICK_MS));
      accumulatorMs -= ticks * TICK_MS;
      for (let i = 0; i < ticks; i++) stepSimulation(state, world);
      // Keep time accounted for in the next wake. Checkpoints and actions must
      // follow the pending ticks so their ordering and saved timestamp stay correct.
      if (accumulatorMs >= TICK_MS) {
        if (!continuationScheduled) {
          continuationScheduled = true;
          scheduleContinuation(() => {
            continuationScheduled = false;
            pump();
          });
        }
        return;
      }

      if (pendingOfflineMs >= MIN_OFFLINE_MS) {
        const previousFloor = state.floor;
        report = computeOfflineProgress(state, pendingOfflineMs / 1000);
        if (state.floor !== previousFloor) runtime.world = rebuildSimWorld(state);
        pendingOfflineMs = 0;
      }
    }

    if (ticks > 0) publishRender('tick');
    if (report || elapsedSinceInit - lastSave >= AUTOSAVE_MS) {
      publishCheckpoint(true);
    } else if (ticks > 0 && visible && elapsedSinceInit - lastUiUpdate >= UI_UPDATE_MS) {
      publishCheckpoint(false);
    }
    if (report) emit({ type: 'offline-progress', report });
    for (const command of queuedCommands.splice(0)) applyCommand(command);
  }

  function applyCommand(command: Exclude<SimulationCommand, { type: 'init' }>) {
    if (!runtime) return;
    switch (command.type) {
      case 'visibility':
        if (visible !== command.visible) runtime.world.damageNumbers.length = 0;
        visible = command.visible;
        if (visible) {
          publishRender('sync');
          publishCheckpoint(false);
        } else {
          publishCheckpoint(true);
        }
        break;
      case 'action':
      case 'build':
      case 'replace': {
        const {
          world,
          state: { paused, simSpeed, ecoMode },
        } = runtime;
        const result = applyMutation(command);
        const worldChanged = runtime.world !== world;
        if (worldChanged) encounterRevision += 1;
        const pauseChanged = runtime.state.paused !== paused;
        if (worldChanged || pauseChanged) accumulatorMs = 0;
        if (pauseChanged) runtime.world.damageNumbers.length = 0;
        if (
          worldChanged ||
          pauseChanged ||
          runtime.state.simSpeed !== simSpeed ||
          runtime.state.ecoMode !== ecoMode
        ) {
          publishRender('sync');
        }
        publishCheckpoint(true);
        if (result) emit(result);
        break;
      }
      case 'export':
        emit({
          type: 'export-result',
          requestId: command.requestId,
          state: runtime.state,
          savedAt: lastWake.wallMs,
        });
        break;
    }
  }

  function applyMutation(mutation: SavedMutation): ImportResult | BuildImportResult | undefined {
    if (!runtime || mutation.mutationId <= appliedMutationId) return;
    appliedMutationId = mutation.mutationId;
    if (mutation.type === 'action') {
      runtime.applyAction(mutation.action);
      return;
    }

    if (mutation.type === 'build') {
      return {
        type: 'build-result',
        requestId: mutation.mutationId,
        ...applyBuildCode(runtime.state, mutation.encoded, mutation.expectedCost),
      };
    }

    try {
      const state =
        mutation.encoded === undefined
          ? createInitialGameState({
              seed: Math.floor(nextRandom({ rngState: runtime.state.rngState }) * 0x1_0000_0000),
              savedAt: lastWake.wallMs,
            })
          : importSaveString(mutation.encoded);
      runtime = initRuntime(state);
      return { type: 'import-result', requestId: mutation.mutationId, ok: true };
    } catch (error) {
      return {
        type: 'import-result',
        requestId: mutation.mutationId,
        ok: false,
        error: error instanceof Error ? error.message : 'Invalid save data',
      };
    }
  }

  function receive(command: SimulationCommand) {
    if (command.type === 'init') {
      visible = command.visible;
      lastWake = now();
      elapsedSinceInit = 0;
      accumulatorMs = 0;
      pendingOfflineMs = 0;
      queuedCommands.length = 0;
      appliedMutationId = command.appliedMutationId ?? 0;
      runtime = initRuntime(command.state);
      const importResults: Array<ImportResult | BuildImportResult> = [];
      for (const mutation of command.pendingMutations ?? []) {
        const result = applyMutation(mutation);
        if (result) importResults.push(result);
      }
      const replaced = importResults.some((result) => result.type === 'import-result' && result.ok);
      const report =
        replaced || runtime.state.paused
          ? null
          : computeOfflineProgress(runtime.state, command.elapsedSeconds);
      if (report) runtime = initRuntime(runtime.state);
      publishRender('sync');
      publishCheckpoint(true);
      for (const result of importResults) emit(result);
      if (report) emit({ type: 'offline-progress', report });
    } else {
      queuedCommands.push(command);
      pump();
    }
  }

  return { receive, pump };
}

export function createScheduledSimulation(emit: (event: SimulationEvent) => void) {
  const { port1, port2 } = new MessageChannel();
  const driver = createSimulationDriver(
    emit,
    () => ({ wallMs: Date.now(), monotonicMs: performance.now() }),
    (resume) => {
      // Message tasks can continue the bounded replay even while timers are batched.
      port1.onmessage = resume;
      port2.postMessage(null);
    },
  );
  const interval = globalThis.setInterval(driver.pump, TICK_MS / 4);

  return {
    receive: driver.receive,
    close() {
      globalThis.clearInterval(interval);
      port1.close();
      port2.close();
    },
  };
}
