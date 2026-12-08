import { describe, expect, it } from 'vitest';
import {
  evaluateGambitCondition,
  GAMBIT_PRESETS,
  parseGambitCondition,
  type GambitCondition,
} from './gambitConditions';
import { exportSaveString, importSaveString } from './persistence';
import { createPlayerActionHandler } from './playerActions';
import { createInitialGameState, createSimWorld } from './simulation';
import { runGambits } from './simulation/gambits';
import type { GambitConditionId } from './types';

const jointCondition: GambitCondition = {
  all: [
    { subject: 'hero_hp', comparator: '<', value: 0.5 },
    { subject: 'melee_count', comparator: '>=', value: 2 },
  ],
};

const seeded = () => {
  let seed = 5805;
  return () => {
    seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
    return seed / 0x1_0000_0000;
  };
};

describe('data-driven Gambit conditions', () => {
  it('fires a potion only when both predicates match, with a strict HP threshold', () => {
    const rng = seeded();
    const state = createInitialGameState();
    const world = createSimWorld(state, rng);
    expect(world.enemies.length).toBeGreaterThanOrEqual(2);
    const [first, second] = world.enemies;
    state.gambits = [{ ...state.gambits[0], condition: jointCondition }];
    for (const enemy of world.enemies) enemy.x = world.hero.x + 12;
    const near = (enemy: typeof first) => {
      enemy.x = world.hero.x + 1;
      enemy.z = world.hero.z;
    };
    near(first);
    world.hero.hp = world.hero.maxHp * 0.25;
    state.tick = 10;
    runGambits(state, world, first, rng);
    expect(world.hero.skillCooldowns.health_potion).toBe(0);
    near(second);
    world.hero.hp = world.hero.maxHp * 0.5;
    runGambits(state, world, first, rng);
    expect(world.hero.skillCooldowns.health_potion).toBe(0);
    world.hero.hp -= 1;
    runGambits(state, world, first, rng);
    expect(world.hero.skillCooldowns.health_potion).toBeGreaterThan(0);
  });

  it('preserves all legacy preset outcomes, including the two different melee distances', () => {
    const state = createInitialGameState();
    const world = createSimWorld(state, seeded());
    const [enemy] = world.enemies;
    enemy.kind = 'boss';
    enemy.radius = 0.5;
    enemy.x = world.hero.x;
    enemy.z = world.hero.z + 3.75;
    enemy.hp = enemy.maxHp * 0.2;
    world.enemies = [enemy, { ...enemy }, { ...enemy }];
    world.hero.hp = world.hero.maxHp * 0.4;
    world.hero.outOfCombatTicks = 20;
    const expected: Record<GambitConditionId, boolean> = {
      hp_below_40: false,
      hp_below_65: true,
      enemies_melee_3: true,
      enemies_melee_1: false,
      boss_telegraph_or_ooc_2s: true,
      boss_present: true,
      enemy_low_hp: false,
      in_combat: true,
      always: true,
    };
    for (const id of Object.keys(expected) as GambitConditionId[]) {
      expect(evaluateGambitCondition({ conditionId: id }, world, enemy)).toBe(expected[id]);
      expect(
        evaluateGambitCondition(
          { conditionId: 'always', condition: GAMBIT_PRESETS[id] },
          world,
          enemy,
        ),
      ).toBe(expected[id]);
    }
  });

  it('round-trips custom rules, reads legacy presets, and rejects invalid imports without applying them', () => {
    const state = createInitialGameState();
    const legacy = (value: unknown) => btoa(JSON.stringify({ v: 1, state: value }));
    const old = importSaveString(legacy(state));
    expect(old.gambits[0]).toEqual(state.gambits[0]);
    const apply = createPlayerActionHandler({ state, world: createSimWorld(state, seeded()) });
    const id = state.gambits[0].id;
    apply(['updateGambit', id, { condition: jointCondition }]);
    expect(importSaveString(exportSaveString(state)).gambits[0].condition).toEqual(jointCondition);

    const bad = { all: [{ subject: 'not_a_subject', comparator: '==', value: true }] };
    expect(() =>
      importSaveString(
        legacy({
          ...state,
          gambits: [{ ...state.gambits[0], condition: bad }],
        }),
      ),
    ).toThrow('Invalid Rift Architect save string');
    expect(
      parseGambitCondition({ all: [...jointCondition.all, ...jointCondition.all] }),
    ).toBeNull();
    apply(['updateGambit', id, { conditionId: 'hp_below_40' }]);
    expect(state.gambits[0].condition).toBeUndefined();
  });
});
