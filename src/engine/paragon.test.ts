import { describe, expect, it } from 'vitest';
import { importSaveString } from './persistence';
import { createPlayerActionHandler } from './playerActions';
import { createInitialGameState, createSimWorld, triggerPrestige } from './simulation';
import { getMaxGambitSlots } from './stats';

describe('Paragon purchases', () => {
  it('requires the full prerequisite rank before spending points', () => {
    const state = createInitialGameState();
    state.paragonPoints = 40;
    const act = createPlayerActionHandler({ state, world: createSimWorld(state) });

    act(['buyParagonNode', 'global_damage']);
    act(['buyParagonNode', 'clear_speed']);
    expect(state.paragonRanks.clear_speed).toBe(0);
    expect(state.paragonPoints).toBe(35);

    act(['buyParagonNode', 'global_damage']);
    act(['buyParagonNode', 'clear_speed']);
    expect(state.paragonRanks.clear_speed).toBe(1);
    expect(state.paragonPoints).toBe(18);
  });

  it('checks affordability and maximum rank after the class path opens', () => {
    const state = createInitialGameState();
    state.paragonPoints = 22;
    const act = createPlayerActionHandler({ state, world: createSimWorld(state) });

    act(['buyParagonNode', 'unlock_arcanist']);
    expect(state.paragonRanks.unlock_arcanist).toBe(0);
    expect(state.paragonPoints).toBe(22);

    act(['buyParagonNode', 'starting_shards']);
    act(['buyParagonNode', 'unlock_arcanist']);
    expect(state.paragonRanks.unlock_arcanist).toBe(0);
    expect(state.paragonPoints).toBe(17);

    state.paragonPoints = 40;
    act(['buyParagonNode', 'unlock_arcanist']);
    act(['buyParagonNode', 'unlock_arcanist']);
    expect(state.paragonRanks.unlock_arcanist).toBe(1);
    expect(state.paragonPoints).toBe(22);
  });

  it('preserves old purchases and class unlocks without granting prerequisite ranks', () => {
    const state = importSaveString(
      btoa(
        JSON.stringify({
          v: 1,
          state: {
            floor: 50,
            maxFloorThisSeason: 50,
            paragonPoints: 20,
            paragonRanks: { extra_skill_slot: 1, unlock_shadowblade: 1 },
          },
        }),
      ),
    );
    expect(getMaxGambitSlots(state)).toBe(4);
    expect(state.paragonRanks.filter_logic_gate).toBe(0);
    expect(state.paragonRanks.starting_shards).toBe(0);

    const act = createPlayerActionHandler({ state, world: createSimWorld(state) });
    act(['buyParagonNode', 'extra_skill_slot']);
    expect(state.paragonRanks.extra_skill_slot).toBe(1);
    expect(state.paragonPoints).toBe(20);

    triggerPrestige(state, 'shadowblade');
    expect(state.heroClass).toBe('shadowblade');
  });
});
