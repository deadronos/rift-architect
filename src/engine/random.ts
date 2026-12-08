export interface RandomState {
  rngState: number;
  nextId: number;
}

export type Random = () => number;

export function isSeed(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0xffff_ffff;
}

// Entropy is an explicit new-run boundary. The simulation never asks for it.
export function newSeed(): number {
  return globalThis.crypto.getRandomValues(new Uint32Array(1))[0];
}

export function nextRandom(state: Pick<RandomState, 'rngState'>): number {
  // Mulberry32: use uint32 arithmetic so JSON round trips preserve the exact cursor.
  state.rngState = (state.rngState + 0x6d2b79f5) >>> 0;
  let t = state.rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 0x1_0000_0000;
}

const readers = new WeakMap<Pick<RandomState, 'rngState'>, Random>();
export function gameRng(state: Pick<RandomState, 'rngState'>): Random {
  let rng = readers.get(state);
  if (!rng) {
    rng = () => nextRandom(state);
    readers.set(state, rng);
  }
  return rng;
}

export function nextRunId(state: Pick<RandomState, 'nextId'>, prefix: string): string {
  return `${prefix}_r2_${(state.nextId++).toString(36)}`;
}
