import type { processDroppedItem } from './loot';
import type { GameState } from './types';

type Outcome = ReturnType<typeof processDroppedItem>['outcome'];
type Observer = (outcome: Outcome) => void;

const observers = new WeakMap<GameState, Observer>();

/** Optionally count exact loot outcomes in a headless run, with no production save tracking. */
export function observeLootReceipts(state: GameState, observer: Observer): () => void {
  observers.set(state, observer);
  return () => observers.delete(state);
}

export function publishLootReceipt(state: GameState, outcome: Outcome): void {
  observers.get(state)?.(outcome);
}
