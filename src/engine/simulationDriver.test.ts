import { describe, expect, it } from 'vitest';
import { createInitialGameState } from './simulation';
import { createSimulationDriver, type SimulationEvent } from './simulationDriver';

function harness(start = 1000) {
  let now = start;
  const events: SimulationEvent[] = [];
  const driver = createSimulationDriver((event) => events.push(structuredClone(event)), () => now);
  const state = createInitialGameState();
  driver.receive({ type: 'init', state, elapsedSeconds: 0, visible: true });
  return {
    driver,
    events,
    advance(ms: number) {
      now += ms;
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
    driver.receive({ type: 'action', action: ['togglePaused'] });
    advance(12_000);
    driver.receive({ type: 'action', action: ['setSimSpeed', 2] });
    driver.receive({ type: 'action', action: ['togglePaused'] });
    advance(250);
    expect(latestState()).toMatchObject({ tick: 6, paused: false, simSpeed: 2 });
  });

  it('bounds live work after suspension and publishes only the current frame', () => {
    const { events, advance, latestState } = harness();
    events.length = 0;
    advance(60 * 60 * 1000);
    expect(latestState().tick).toBe(300);
    expect(events.filter((event) => event.type === 'render')).toHaveLength(1);
  });

  it('resets queued progress for a replacement and preserves failed import state', () => {
    const { driver, events, advance, latestState } = harness();
    advance(250);
    driver.receive({ type: 'replace', requestId: 1, encoded: 'invalid' });
    expect(events.at(-1)).toMatchObject({ type: 'import-result', requestId: 1, ok: false });
    expect(latestState().tick).toBe(2);

    driver.receive({ type: 'replace', requestId: 2 });
    expect(latestState().tick).toBe(0);
    expect(events.at(-1)).toMatchObject({ type: 'import-result', requestId: 2, ok: true });
    advance(50);
    expect(latestState().tick).toBe(0);
    advance(200);
    expect(latestState().tick).toBe(2);
  });
});
