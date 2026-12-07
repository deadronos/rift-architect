import { TICK_MS } from './data';
import { importSaveString } from './persistence';
import { createPlayerActionHandler, type PlayerAction } from './playerActions';
import {
  computeOfflineProgress,
  createInitialGameState,
  createSimWorld,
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

export type SimulationCommand =
  | { type: 'init'; state: GameState; elapsedSeconds: number; visible: boolean }
  | { type: 'action'; action: PlayerAction }
  | { type: 'visibility'; visible: boolean }
  | { type: 'replace'; requestId: number; encoded?: string }
  | { type: 'export'; requestId: number };

export type Checkpoint = {
  type: 'checkpoint';
  state: GameState;
  stats: HeroDerivedStats;
  hud: FloorHudSnapshot;
  savedAt: number;
  save: boolean;
};

export type ImportResult =
  | { type: 'import-result'; requestId: number; ok: true }
  | { type: 'import-result'; requestId: number; ok: false; error: string };

export type SimulationEvent =
  | Checkpoint
  | ImportResult
  | { type: 'render'; frame: RenderFrame }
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
  const queuedCommands: Exclude<SimulationCommand, { type: 'init' }>[] = [];

  function initRuntime(state: GameState) {
    const next = { state, world: createSimWorld(state) };
    return Object.assign(next, { applyAction: createPlayerActionHandler(next) });
  }

  function publishRender() {
    if (runtime && visible) {
      emit({ type: 'render', frame: buildRenderFrame(runtime.state, runtime.world) });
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
    });
  }

  function pump() {
    if (!runtime) return;
    const time = now();
    // The monotonic clock keeps ticks moving if the wall clock rolls back. The
    // wall clock also measures system sleep on platforms that pause performance.now().
    const elapsed = Math.max(0, time.wallMs - lastWake.wallMs, time.monotonicMs - lastWake.monotonicMs);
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
        if (state.floor !== previousFloor) runtime.world = createSimWorld(state);
        pendingOfflineMs = 0;
      }
    }

    if (ticks > 0) publishRender();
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
        visible = command.visible;
        if (visible) {
          publishRender();
          publishCheckpoint(false);
        } else {
          publishCheckpoint(true);
        }
        break;
      case 'action': {
        const { world, state } = runtime;
        const { paused, simSpeed } = state;
        runtime.applyAction(command.action);
        const worldChanged = runtime.world !== world;
        if (worldChanged || state.paused !== paused) accumulatorMs = 0;
        if (worldChanged || state.paused !== paused || state.simSpeed !== simSpeed) publishRender();
        publishCheckpoint(true);
        break;
      }
      case 'replace':
        try {
          const state = command.encoded === undefined
            ? createInitialGameState()
            : importSaveString(command.encoded);
          runtime = initRuntime(state);
          accumulatorMs = 0;
          publishRender();
          publishCheckpoint(true);
          emit({ type: 'import-result', requestId: command.requestId, ok: true });
        } catch (error) {
          emit({
            type: 'import-result',
            requestId: command.requestId,
            ok: false,
            error: error instanceof Error ? error.message : 'Invalid save data',
          });
        }
        break;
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

  function receive(command: SimulationCommand) {
    if (command.type === 'init') {
      visible = command.visible;
      lastWake = now();
      elapsedSinceInit = 0;
      accumulatorMs = 0;
      pendingOfflineMs = 0;
      queuedCommands.length = 0;
      const report = command.state.paused
        ? null
        : computeOfflineProgress(command.state, command.elapsedSeconds);
      runtime = initRuntime(command.state);
      publishRender();
      publishCheckpoint(true);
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
