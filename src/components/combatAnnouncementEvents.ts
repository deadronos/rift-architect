import type { CombatLogEntry } from '../engine/types';

// Checkpoints clone log entries and keep newest first. The prior head is the
// boundary between a new event and history that's already been seen.
export function combatAnnouncementKey(entry: CombatLogEntry): string {
  return JSON.stringify([entry.id, entry.tick, entry.kind, entry.message]);
}

export function getNewCombatAnnouncements(
  log: readonly CombatLogEntry[],
  previousHead: string | null,
): CombatLogEntry[] {
  const end =
    previousHead === null
      ? log.length
      : log.findIndex((entry) => combatAnnouncementKey(entry) === previousHead);

  // The head disappeared (e.g. save replacement): treat it as a new baseline
  // instead of reading the loaded history aloud as though it just happened.
  if (end < 0) return [];

  return log
    .slice(0, end)
    .filter(({ kind }) => kind === 'death' || kind === 'clear' || kind === 'boss')
    .reverse();
}
