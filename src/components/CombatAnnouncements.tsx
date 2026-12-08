import { useEffect, useRef, useState } from 'react';
import type { CombatLogEntry } from '../engine/types';
import { useGameStore } from '../store/gameStore';
import { combatAnnouncementKey, getNewCombatAnnouncements } from './combatAnnouncementEvents';

export function CombatAnnouncements() {
  const log = useGameStore((state) => state.gameState.log);
  const head = log[0] ? combatAnnouncementKey(log[0]) : null;
  const previousHead = useRef(head);
  const [announcements, setAnnouncements] = useState<CombatLogEntry[]>([]);

  useEffect(() => {
    if (head === previousHead.current) return;
    const entries = getNewCombatAnnouncements(log, previousHead.current);
    previousHead.current = head;
    if (entries.length > 0) {
      // Keep existing DOM nodes so rerendering a checkpoint doesn't announce
      // them twice. Only additions matter, and old items eventually age out.
      setAnnouncements((previous) => [...previous, ...entries].slice(-20));
    }
  }, [head, log]);

  // Outside the desktop-only visual log so mobile AT receives the same events.
  return (
    <div
      role="log"
      aria-label="Combat announcements"
      aria-live="polite"
      aria-relevant="additions"
      className="sr-only"
    >
      {announcements.map((entry) => (
        <div key={combatAnnouncementKey(entry)}>{entry.message}</div>
      ))}
    </div>
  );
}
