import { useId, useRef } from 'react';
import { isClearedFloor } from '../engine/floorProgress';
import { useGameStore } from '../store/gameStore';

const modeButton =
  'rounded border px-2 py-1 text-[11px] font-medium transition cursor-pointer disabled:cursor-default disabled:opacity-50';
const modeStyle = (selected: boolean) =>
  selected
    ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
    : 'border-slate-700 bg-slate-900 text-slate-300 enabled:hover:bg-slate-800';

export function FloorModeControls() {
  const state = useGameStore((s) => s.gameState);
  const setFloorMode = useGameStore((s) => s.setFloorMode);
  const fieldId = useId();
  const floorInput = useRef<HTMLInputElement>(null);
  const farming = state.floorMode === 'farm';
  const highestCleared = state.clearedFloorRanges.at(-1)?.[1];
  const defaultFloor = isClearedFloor(state, state.floor) ? state.floor : highestCleared;

  return (
    <div className="space-y-1.5" role="group" aria-label="Rift floor mode">
      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          className={`${modeButton} ${modeStyle(!farming)}`}
          aria-pressed={!farming}
          onClick={() => setFloorMode('push')}
        >
          Auto-Push
        </button>
        <button
          type="button"
          className={`${modeButton} ${modeStyle(farming)}`}
          aria-pressed={farming}
          disabled={defaultFloor === undefined}
          onClick={() => setFloorMode('farm', defaultFloor)}
        >
          Farm Current Floor
        </button>
      </div>
      {defaultFloor === undefined && (
        <p className="text-[11px] text-slate-400">Clear a floor to unlock farming.</p>
      )}
      {farming && (
        <form
          className="flex flex-wrap items-center gap-1.5 text-[11px]"
          onSubmit={(event) => {
            event.preventDefault();
            const input = floorInput.current;
            if (!input) return;
            if (!isClearedFloor(state, input.valueAsNumber)) {
              input.setCustomValidity('Choose a previously cleared floor.');
              input.reportValidity();
              return;
            }
            setFloorMode('farm', input.valueAsNumber);
          }}
        >
          <label htmlFor={fieldId} className="text-slate-300">
            Farm floor
          </label>
          <input
            key={state.floor}
            id={fieldId}
            ref={floorInput}
            type="number"
            min={1}
            max={highestCleared}
            step={1}
            required
            defaultValue={state.floor}
            onChange={(event) => event.currentTarget.setCustomValidity('')}
            className="w-16 rounded border border-slate-700 bg-slate-900 px-1.5 py-1 text-slate-200"
          />
          <button type="submit" className={`${modeButton} ${modeStyle(false)}`}>
            Go
          </button>
        </form>
      )}
    </div>
  );
}
