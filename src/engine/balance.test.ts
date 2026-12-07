import { describe, expect, it } from 'vitest';
import { DEFAULT_BALANCE_SEEDS, freshInventory } from '../../scripts/balanceScenario';

describe('first-season pacing', () => {
  it('gives a fresh bag over two minutes to compare loot before saturation', () => {
    for (const seed of DEFAULT_BALANCE_SEEDS) {
      const session = freshInventory(seed);
      expect(session.firstFullSeconds ?? Infinity).toBeGreaterThan(120);
      expect(session.firstMeaningfulSeconds ?? Infinity).toBeLessThan(60);
      expect(session.tier1WithSalvageSeconds ?? Infinity).toBeLessThan(
        session.firstFullSeconds ?? Infinity,
      );
    }
  });
});
