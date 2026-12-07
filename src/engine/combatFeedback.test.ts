import { describe, expect, it } from 'vitest';
import { createInitialGameState, createSimWorld, stepSimulation } from './simulation';
import { buildRenderFrame } from './simulationPresentation';

function createEncounter() {
  const state = createInitialGameState();
  const world = createSimWorld(state, () => 0.9);
  const template = world.enemies[0];
  world.enemies = [
    { ...template, id: 'elite', kind: 'elite', hp: 10000, maxHp: 10000, x: -1, z: 0 },
    { ...template, id: 'boss', kind: 'boss', hp: 1, maxHp: 10000, x: 1, z: 0 },
  ];
  world.floorData.props = [];
  world.hero.x = 0;
  world.hero.z = 0;
  world.hero.attackCooldown = 50;
  state.gambits = [
    {
      ...state.gambits[0],
      enabled: true,
      skillId: 'whirlwind',
      conditionId: 'always',
    },
  ];
  return { state, world };
}

describe('combat feedback snapshots', () => {
  it('retains individual AoE crits including killing blows and publishes elite HP', () => {
    const { state, world } = createEncounter();
    stepSimulation(state, world, () => 0);
    stepSimulation(state, world, () => 0.99);
    const frame = buildRenderFrame(state, world);
    expect(frame.world.damageNumbers).toMatchObject([
      { enemyKind: 'elite', x: -1, z: 0, crit: true, tick: 1 },
      { enemyKind: 'boss', x: 1, z: 0, crit: true, tick: 1 },
    ]);
    const [eliteHit, bossHit] = frame.world.damageNumbers;
    expect(bossHit.id).toBeGreaterThan(eliteHit.id);
    expect(frame.world.enemies[0]).toMatchObject({
      kind: 'elite',
      hp: 10000 - eliteHit.damage,
      maxHp: 10000,
    });
    expect(frame.world.enemies.map((enemy) => enemy.kind)).not.toContain('boss');
  });

  it('publishes the extra targets hit by a triggered Frost Nova', () => {
    const { state, world } = createEncounter();
    state.equipment.ring = {
      ...state.equipment.weapon!,
      slot: 'ring',
      rarity: 'unique',
      uniqueEffect: 'crit_frost_nova',
      affixes: [],
    };
    state.gambits = [];
    world.hero.attackCooldown = 0;
    world.enemies[1].hp = 10000;
    stepSimulation(state, world, () => 0);
    const frame = buildRenderFrame(state, world);
    expect(frame.world.vfx).toContainEqual(expect.objectContaining({ kind: 'frost_nova' }));
    expect(frame.world.damageNumbers.map((hit) => [hit.enemyKind, hit.crit])).toEqual([
      ['elite', true],
      ['elite', true],
      ['boss', true],
    ]);
  });

  it('omits Eco Mode hits and expires ordinary events from later snapshots', () => {
    const { state, world } = createEncounter();
    state.ecoMode = true;
    stepSimulation(state, world, () => 0);
    state.ecoMode = false;
    expect(buildRenderFrame(state, world).world.damageNumbers).toEqual([]);
    world.hero.skillCooldowns.whirlwind = 0;
    stepSimulation(state, world, () => 0.99);
    expect(buildRenderFrame(state, world).world.damageNumbers).toMatchObject([{ crit: false }]);
    for (let i = 0; i < 10; i++) stepSimulation(state, world, () => 0.99);
    expect(buildRenderFrame(state, world).world.damageNumbers).toEqual([]);
  });
});
