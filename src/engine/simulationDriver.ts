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
  now = Date.now
) {
  let runtime: ReturnType<typeof initRuntime> | undefined;
  let visible = true;
  let lastWake = 0;
  let lastSave = 0;
  let lastUiUpdate = 0;
  let accumulatorMs = 0;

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
    if (save) lastSave = lastWake;
    lastUiUpdate = lastWake;
    const { state, world } = runtime;
    emit({
      type: 'checkpoint',
      state,
      stats: computeHeroStats(state, world.hero.buffs),
      hud: buildHudSnapshot(world),
      savedAt: lastWake,
      save,
    });
  }

  function advance() {
    if (!runtime) return { rendered: false, recovered: false };
    const time = Math.max(lastWake, now());
    const elapsed = time - lastWake;
    lastWake = time;

    const { state, world } = runtime;
    if (state.paused) return { rendered: false, recovered: false };

    // Bound a single wake's live work. A suspended device can accrue hours in one wake.
    const liveBudgetMs = MAX_TICKS_PER_WAKE * TICK_MS;
    const scaledElapsed = elapsed * state.simSpeed;
    const elapsedToSimulate = Math.min(scaledElapsed, liveBudgetMs);
    const offlineMs = (scaledElapsed - elapsedToSimulate) / state.simSpeed;

    accumulatorMs += elapsedToSimulate;
    const ticks = Math.floor(accumulatorMs / TICK_MS);
    accumulatorMs -= ticks * TICK_MS;
    for (let i = 0; i < ticks; i++) stepSimulation(state, world);

    const previousFloor = state.floor;
    const report = offlineMs >= MIN_OFFLINE_MS ? computeOfflineProgress(state, offlineMs / 1000) : null;
    if (state.floor !== previousFloor) runtime.world = createSimWorld(state);
    if (report) emit({ type: 'offline-progress', report });
    return { rendered: ticks > 0, recovered: report !== null };
  }

  function pump() {
    const { rendered, recovered } = advance();
    if (rendered) publishRender();
    if (recovered || lastWake - lastSave >= AUTOSAVE_MS) {
      publishCheckpoint(true);
    } else if (rendered && visible && lastWake - lastUiUpdate >= UI_UPDATE_MS) {
      publishCheckpoint(false);
    }
  }

  function receive(command: SimulationCommand) {
    if (command.type === 'init') {
      visible = command.visible;
      lastWake = now();
      accumulatorMs = 0;
      const report = command.state.paused
        ? null
        : computeOfflineProgress(command.state, command.elapsedSeconds);
      runtime = initRuntime(command.state);
      publishRender();
      publishCheckpoint(true);
      if (report) emit({ type: 'offline-progress', report });
      return;
    }

    if (!runtime) return;
    // Account for elapsed time at the old settings before applying any new menu input.
    pump();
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
          savedAt: lastWake,
        });
        break;
    }
  }

  return { receive, pump };
}
