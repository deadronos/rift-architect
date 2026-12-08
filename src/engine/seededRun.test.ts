import { describe, expect, it, vi } from 'vitest';
import { generateItem } from './loot';
import { exportSaveString, importSaveString } from './persistence';
import { createPlayerActionHandler } from './playerActions';
import { gameRng, nextRunId } from './random';
import {
  createInitialGameState,
  createSimWorld,
  rebuildSimWorld,
  stepSimulation,
} from './simulation';

function setup(seed: number) {
  const state = createInitialGameState({ seed, savedAt: 0 });
  state.salvageShards = 5000;
  state.riftShards = 5000;
  state.level = 20;
  const item = generateItem(10, 0, {
    forcedRarity: 'rare',
    forcedSlot: 'weapon',
    rng: gameRng(state),
    id: nextRunId(state, 'itm'),
  });
  state.inventory.push(item);
  return { state, item };
}

describe('seeded tick and action streams', () => {
  it('replays exact state, encounter data, item IDs and crafting for the same seed', () => {
    const random = vi.spyOn(Math, 'random').mockImplementation(() => {
      throw new Error('Unseeded gameplay draw');
    });
    try {
      function replay(seed: number) {
        const { state, item } = setup(seed);
        const runtime = { state, world: createSimWorld(state) };
        const action = createPlayerActionHandler(runtime);
        action(['craftReforge', item.id, false, item.affixes[0]]);
        expect(state.inventory[0]).not.toEqual(item);
        action(['craftUpgrade', item.id, false]);
        expect(state.inventory[0].rarity).toBe('epic');
        action(['equipItem', item.id]);
        for (let n = 0; n < 800; n++) stepSimulation(state, runtime.world);
        return runtime;
      }

      expect(replay(58)).toEqual(replay(58));
      expect(replay(59)).not.toEqual(replay(58));
    } finally {
      random.mockRestore();
    }
  });

  it('retains the exact next RNG draw and action result through export/import', () => {
    const { state, item } = setup(1195);
    const world = createSimWorld(state);
    const action = createPlayerActionHandler({ state, world });
    action(['craftReforge', item.id, false]);
    const loaded = importSaveString(exportSaveString(state, state.lastSavedAt));
    expect(loaded).toEqual(state);
    const reloadedWorld = rebuildSimWorld(loaded);
    expect(loaded.rngState).toBe(state.rngState);
    expect(loaded.nextId).toBe(state.nextId);
    expect(reloadedWorld.enemies.every((enemy) => enemy.id.startsWith('rebuilt_mob_'))).toBe(true);
    const reloadedAction = createPlayerActionHandler({ state: loaded, world: reloadedWorld });
    action(['craftReforge', item.id, false]);
    reloadedAction(['craftReforge', item.id, false]);
    expect(loaded.inventory).toEqual(state.inventory);
    expect(nextRunId(loaded, 'itm')).toBe(nextRunId(state, 'itm'));
    expect(loaded.salvageShards).toBe(state.salvageShards);
    expect(gameRng(loaded)()).toBe(gameRng(state)());
  });

  it('deterministically seeds an old save without changing its items or progress', () => {
    const { state } = setup(200);
    const { rngState: _rng, nextId: _id, ...oldState } = state;
    oldState.inventory[0].id = 'itm_legacy_example';
    const oldEncoded = btoa(JSON.stringify({ v: 1, savedAt: 0, state: oldState }));
    const first = importSaveString(oldEncoded);
    const second = importSaveString(oldEncoded);
    expect(first).toEqual(second);
    expect(first.inventory[0].id).toBe('itm_legacy_example');
    expect(first.floor).toBe(state.floor);
    expect(gameRng(first)()).toBe(gameRng(second)());
  });
});
