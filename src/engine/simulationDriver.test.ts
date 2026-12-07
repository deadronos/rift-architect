import { describe, expect, it } from 'vitest';
import { createInitialGameState } from './simulation';
import { createSimulationDriver, type SimulationEvent } from './simulationDriver';

function harness(start = 1000) {
  let now = start;
  let monotonicMs = 0;
  const events: SimulationEvent[] = [];
  const continuations: (() => void)[] = [];
  const driver = createSimulationDriver(
    (event) => events.push(structuredClone(event)),
    () => ({ wallMs: now, monotonicMs }),
    (resume) => continuations.push(resume),
  );
  const state = createInitialGameState();
  driver.receive({ type: 'init', state, elapsedSeconds: 0, visible: true });
  return {
    driver,
    events,
    continuations,
    advance(ms: number, clockAdjustment = 0) {
      now += ms + clockAdjustment;
      monotonicMs += ms;
      driver.pump();
    },
    latestState() {
      const checkpoint = events.filter((event) => event.type === 'checkpoint').at(-1);
      if (!checkpoint) throw new Error('Missing checkpoint');
      return checkpoint.state;
    },
  };
}

describe('simulation worker driver', () => {
  it('keeps elapsed fixed ticks while hidden and skips hidden render messages', () => {
    const { driver, events, advance, latestState } = harness();
    driver.receive({ type: 'visibility', visible: false });
    events.length = 0;
    for (let i = 0; i < 50; i++) advance(100);
    expect(latestState().tick).toBe(50);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'checkpoint', save: true, savedAt: 6000 });

    driver.receive({ type: 'visibility', visible: true });
    expect(events.at(-2)).toMatchObject({ type: 'render', frame: { tick: 50 } });
  });

  it('processes controls in order and never adds paused time on resume', () => {
    const { driver, advance, latestState } = harness();
    advance(125);
    driver.receive({ type: 'action', mutationId: 1, action: ['togglePaused'] });
    advance(12_000);
    driver.receive({ type: 'action', mutationId: 2, action: ['setSimSpeed', 2] });
    driver.receive({ type: 'action', mutationId: 3, action: ['togglePaused'] });
    advance(250);
    expect(latestState()).toMatchObject({ tick: 6, paused: false, simSpeed: 2 });
  });

  it('distinguishes explicit scene refreshes from ordinary tick snapshots', () => {
    const { driver, events, advance } = harness();
    const latestFrame = () => events.filter((event) => event.type === 'render').at(-1);

    driver.receive({ type: 'action', mutationId: 1, action: ['toggleEcoMode'] });
    expect(latestFrame()).toMatchObject({ reason: 'sync', frame: { tick: 0 } });
    advance(100);
    expect(latestFrame()).toMatchObject({ reason: 'tick', frame: { tick: 1 } });

    driver.receive({ type: 'action', mutationId: 2, action: ['togglePaused'] });
    expect(latestFrame()).toMatchObject({ reason: 'sync', frame: { tick: 1, paused: true } });
    driver.receive({ type: 'visibility', visible: false });
    advance(500);
    driver.receive({ type: 'visibility', visible: true });
    expect(latestFrame()).toMatchObject({ reason: 'sync', frame: { tick: 1, paused: true } });

    driver.receive({ type: 'action', mutationId: 3, action: ['togglePaused'] });
    expect(latestFrame()).toMatchObject({ reason: 'sync', frame: { tick: 1, paused: false } });
    advance(100);
    expect(latestFrame()).toMatchObject({ reason: 'tick', frame: { tick: 2 } });
  });

  it('bounds live work after suspension and publishes only the current frame', () => {
    const { continuations, events, advance, latestState } = harness();
    events.length = 0;
    advance(60 * 60 * 1000);
    expect(events).toHaveLength(0);
    expect(continuations).toHaveLength(1);
    continuations.shift()?.();
    expect(latestState().tick).toBe(600);
    expect(events.filter((event) => event.type === 'render')).toHaveLength(1);
  });

  it('replays a 61-second timer batch at 4x before applying queued commands', () => {
    const { driver, continuations, events, advance, latestState } = harness();
    driver.receive({ type: 'action', mutationId: 1, action: ['setSimSpeed', 4] });
    events.length = 0;
    advance(61_000);
    driver.receive({ type: 'action', mutationId: 2, action: ['togglePaused'] });
    expect(events).toHaveLength(0);
    expect(continuations).toHaveLength(1);
    for (let i = 0; i < 7; i++) continuations.shift()?.();
    expect(continuations).toHaveLength(0);
    expect(latestState()).toMatchObject({ tick: 2440, paused: true });
    advance(5000);
    expect(latestState().tick).toBe(2440);
  });

  it('marks a replaced encounter without advancing its revision on normal ticks', () => {
    const { driver, events, advance } = harness();
    const latestRevision = () =>
      events.filter((event) => event.type === 'render').at(-1)?.frame.encounterRevision;
    const initial = latestRevision();
    advance(100);
    expect(latestRevision()).toBe(initial);
    driver.receive({ type: 'replace', mutationId: 1 });
    expect(latestRevision()).toBeGreaterThan(initial!);
  });

  it('continues ticking and autosaving after the wall clock rolls back', () => {
    const { advance, latestState, events } = harness(100_000);
    advance(5000, -30_000);
    expect(latestState().tick).toBe(50);
    expect(events.at(-1)).toMatchObject({ type: 'checkpoint', savedAt: 75_000 });
    advance(5000);
    expect(latestState().tick).toBe(100);
    expect(events.at(-1)).toMatchObject({ type: 'checkpoint', savedAt: 80_000 });
  });

  it('applies staged mutations before startup rewards and acknowledges each once', () => {
    const { driver, events, advance, latestState } = harness();
    const state = createInitialGameState();
    driver.receive({
      type: 'init',
      state,
      elapsedSeconds: 0,
      visible: true,
      appliedMutationId: 7,
      pendingMutations: [
        { type: 'action', mutationId: 7, action: ['togglePaused'] },
        { type: 'action', mutationId: 8, action: ['togglePaused'] },
        { type: 'action', mutationId: 9, action: ['setSimSpeed', 4] },
      ],
    });

    advance(5000);
    expect(latestState()).toMatchObject({ tick: 0, paused: true, simSpeed: 4 });
    expect(events.at(-1)).toMatchObject({ type: 'checkpoint', appliedMutationId: 9 });
  });

  it('resets queued progress for a replacement and preserves failed import state', () => {
    const { driver, events, advance, latestState } = harness();
    advance(250);
    driver.receive({ type: 'replace', mutationId: 1, encoded: 'invalid' });
    expect(events.at(-1)).toMatchObject({ type: 'import-result', requestId: 1, ok: false });
    expect(latestState().tick).toBe(2);

    driver.receive({ type: 'replace', mutationId: 2 });
    expect(latestState().tick).toBe(0);
    expect(events.at(-1)).toMatchObject({ type: 'import-result', requestId: 2, ok: true });
    advance(50);
    expect(latestState().tick).toBe(0);
    advance(200);
    expect(latestState().tick).toBe(2);
  });
});
