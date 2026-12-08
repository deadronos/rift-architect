import { describe, expect, it } from 'vitest';
import type { CombatLogEntry } from '../engine/types';
import { combatAnnouncementKey, getNewCombatAnnouncements } from './combatAnnouncementEvents';

const entry = (tick: number, kind: CombatLogEntry['kind']): CombatLogEntry => ({
  id: `log_${tick}`,
  tick,
  kind,
  message: `${kind} ${tick}`,
});

describe('combat announcements', () => {
  it('only yields new boss, clear, and death events in chronological order', () => {
    const prior = entry(1, 'boss');
    const boss = entry(2, 'boss');
    const clear = entry(4, 'clear');
    const death = entry(5, 'death');
    const checkpoint = [death, clear, entry(3, 'loot'), boss, { ...prior }];

    expect(getNewCombatAnnouncements(checkpoint, combatAnnouncementKey(prior))).toEqual([
      boss,
      clear,
      death,
    ]);
    expect(getNewCombatAnnouncements(checkpoint, combatAnnouncementKey(death))).toEqual([]);
  });

  it('does not announce stale history when a save replaces the current log', () => {
    const prior = entry(8, 'boss');
    const replacement = { ...prior, message: 'A different boss' };

    expect(getNewCombatAnnouncements([replacement], combatAnnouncementKey(prior))).toEqual([]);
  });
});
