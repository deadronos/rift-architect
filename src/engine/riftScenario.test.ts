import { describe, expect, it } from 'vitest';
import { simulateRifts } from '../../scripts/riftScenario';
import { generateItem } from './loot';
import { exportSaveString } from './persistence';
import { gameRng, nextRunId } from './random';
import { createInitialGameState } from './simulation';

describe('headless rift trials', () => {
  it('is repeatable, distinguishes seeds, and aligns A/B on identical seed pairs', () => {
    const options = { seed: 58, count: 15, maxSeconds: 90 };
    const a = simulateRifts(options);
    expect(a).toEqual(simulateRifts(options));
    expect(a.a).not.toEqual(simulateRifts({ ...options, seed: 59 }).a);
    expect(a.a.clears).toBe(15);
    expect(a.a.floorsPerHour).toBeGreaterThan(0);
    const same = simulateRifts({ ...options, compare: {} });
    expect(same.comparison?.b).toEqual(a.a);
    expect(Object.values(same.comparison!.delta).every((n) => n === 0)).toBe(true);
  });

  it('supports save inputs and counts actual losses and salvages under filter variants', () => {
    const state = createInitialGameState({ seed: 42, savedAt: 0 });
    for (let i = 0; i < 30; i++) {
      state.inventory.push(
        generateItem(1, 0, {
          forcedRarity: 'magic',
          rng: gameRng(state),
          id: nextRunId(state, 'itm'),
        }),
      );
    }
    const result = simulateRifts({
      seed: 7,
      count: 10,
      maxSeconds: 90,
      save: exportSaveString(state, 0),
      compare: { filter: { tier1Unlocked: true } },
    });
    expect(result.a.itemsLost).toBeGreaterThan(0);
    expect(result.a.itemsSalvaged).toBe(0);
    expect(result.comparison!.b.itemsLost).toBeLessThan(result.a.itemsLost);
    expect(result.comparison!.b.itemsSalvaged).toBeGreaterThan(0);
  });

  it('reports timeouts instead of hanging on a stalled build', () => {
    const result = simulateRifts({ seed: 1, count: 2, maxSeconds: 1 });
    expect(result.a).toMatchObject({ clears: 0, timeouts: 2, floorsPerHour: 0 });
  });
});
