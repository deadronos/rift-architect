import { useEffect, useLayoutEffect, useState } from 'react';

const PREFERENCE_KEY = 'rift_architect_motion_preference_v1';
const SYSTEM_QUERY = '(prefers-reduced-motion: reduce)';

export type MotionPreference = 'system' | 'reduced' | 'full';

function readMotionOverride(): MotionPreference {
  try {
    const preference = window.localStorage.getItem(PREFERENCE_KEY);
    if (preference === 'reduced' || preference === 'full') return preference;
  } catch {
    // The preference still works for this session if storage is unavailable.
  }
  return 'system';
}

export function useReducedMotion() {
  const [motionPreference, setPreference] = useState(readMotionOverride);
  const [systemMotion, setSystemMotion] = useState(
    () => window.matchMedia?.(SYSTEM_QUERY).matches ?? false,
  );
  const reducedMotion =
    motionPreference === 'reduced' || (motionPreference === 'system' && systemMotion);

  useEffect(() => {
    const query = window.matchMedia?.(SYSTEM_QUERY);
    if (!query) return;
    const sync = () => setSystemMotion(query.matches);
    query.addEventListener('change', sync);
    sync();
    return () => query.removeEventListener('change', sync);
  }, []);

  useLayoutEffect(() => {
    // Dialogs rendered in a portal also need to respect this preference.
    document.documentElement.dataset.reducedMotion = String(reducedMotion);
    return () => {
      delete document.documentElement.dataset.reducedMotion;
    };
  }, [reducedMotion]);

  function setMotionPreference(preference: MotionPreference) {
    setPreference(preference);
    try {
      if (preference === 'system') window.localStorage.removeItem(PREFERENCE_KEY);
      else window.localStorage.setItem(PREFERENCE_KEY, preference);
    } catch {
      // Keep applying the in-memory choice.
    }
  }

  return { motionPreference, reducedMotion, setMotionPreference };
}
