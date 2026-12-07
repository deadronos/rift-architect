import type { GameState } from './types';

export function isClearedFloor(state: GameState, floor: number): boolean {
  return (
    Number.isSafeInteger(floor) &&
    state.clearedFloorRanges.some(([first, last]) => floor >= first && floor <= last)
  );
}

// Ranges keep normal sequential progress compact while accounting for floors skipped offline.
export function recordClearedFloor(state: GameState): void {
  const { floor, clearedFloorRanges: ranges } = state;
  if (isClearedFloor(state, floor)) return;

  const nextIndex = ranges.findIndex(([first]) => first > floor);
  const index = nextIndex === -1 ? ranges.length : nextIndex;
  const previous = ranges[index - 1];
  const next = ranges[index];
  if (previous?.[1] === floor - 1) {
    previous[1] = floor;
    if (next?.[0] === floor + 1) {
      previous[1] = next[1];
      ranges.splice(index, 1);
    }
  } else if (next?.[0] === floor + 1) {
    next[0] = floor;
  } else {
    ranges.splice(index, 0, [floor, floor]);
  }
}
