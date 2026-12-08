import { afterEach, describe, expect, it, vi } from 'vitest';
import { exportSaveString, importSaveString } from './persistence';
import { createInitialGameState, createSimWorld, stepSimulation } from './simulation';
import { applyDamageToHero } from './simulation/damage';
import { spawnFloorBoss } from './simulation/encounter';
import { runGambits } from './simulation/gambits';
import { updateEnemies, updateProjectiles, updateTelegraphs } from './simulation/hazards';

function seededEncounter(seed: number) {
  const rng = () => {
    seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
    return seed / 0x1_0000_0000;
  };
  vi.spyOn(Math, 'random').mockImplementation(rng);
  const state = createInitialGameState();
  const world = createSimWorld(state, rng);
  world.enemies = [];
  world.floorData.props = [];
  return { state, world, rng };
}
afterEach(() => vi.restoreAllMocks());

describe('last death recap', () => {
  it('attributes the boss area hit even when its caster is gone and saves the pre-reset run', () => {
    const { state, world, rng } = seededEncounter(62);
    state.floor = 4;
    state.streak = 3;
    state.activeRiftMods = ['volatile_packs'];
    spawnFloorBoss(state, world);
    const boss = world.enemies[0];
    const hero = world.hero;
    boss.x = hero.x;
    boss.z = hero.z + 1;
    boss.telegraphCooldown = 0;
    boss.attackCooldown = 10;
    updateEnemies(state, world, rng);
    expect(world.telegraphs).toHaveLength(1);
    world.enemies = [];
    world.telegraphs[0].elapsedTicks = world.telegraphs[0].durationTicks - 1;
    hero.hp = 1;
    expect(updateTelegraphs(state, world, rng)).toBe(false);

    expect(state.lastDeath).toMatchObject({
      floor: 4,
      streak: 3,
      activeRiftMods: ['volatile_packs'],
      finalHit: { name: boss.name, kind: 'area' },
      topDamage: { name: boss.name, kind: 'area' },
    });
    expect(state.lastDeath!.finalHit.damage).toBeGreaterThan(1);
    expect(state.activeRiftMods).toEqual([]);
    expect(state.log[0].kind).toBe('death');
    expect(importSaveString(exportSaveString(state)).lastDeath).toEqual(state.lastDeath);
  });

  it('reports the HP before a potion fires and a subsequent fatal cooldown window', () => {
    const { state, world, rng } = seededEncounter(65);
    const hero = world.hero;
    state.gambits = state.gambits.slice(0, 1);
    state.tick = 70;
    hero.hp = 4;
    runGambits(state, world, null, rng);
    expect(hero.hp).toBeGreaterThan(4);
    state.tick = 72;
    hero.hp = 2;
    runGambits(state, world, null, rng);
    applyDamageToHero(state, world, 1000, rng, 'Crypt Stalker', 'melee');
    expect(state.lastDeath).toMatchObject({
      healRuleEnabled: true,
      healTriggerCount: 2,
      healFireCount: 1,
      healWindows: [
        { outcome: 'fired', ticksBeforeDeath: 2, hp: 4 },
        { outcome: 'cooldown', ticksBeforeDeath: 0, hp: 2 },
      ],
    });
  });

  it('aggregates recent HP damage by source, ignoring old hits, a barrier, and invulnerability', () => {
    const { state, world, rng } = seededEncounter(101);
    state.gambits.forEach((gambit) => (gambit.enabled = false));
    const hero = world.hero;
    state.tick = 5;
    applyDamageToHero(state, world, 50, rng, 'Expired', 'projectile');
    state.tick = 16;
    hero.barrier = 100;
    applyDamageToHero(state, world, 90, rng, 'Barrier only', 'projectile');
    hero.barrier = 0;
    hero.buffs.invulnTicks = 1;
    applyDamageToHero(state, world, 1000, rng, 'Invulnerability', 'projectile');
    hero.buffs.invulnTicks = 0;
    const before = hero.hp;
    applyDamageToHero(state, world, 10, rng, 'Crypt Stalker', 'melee');
    state.tick = 17;
    applyDamageToHero(state, world, 10, rng, 'Crypt Stalker', 'melee');
    const total = before - hero.hp;
    hero.hp = 1;
    world.telegraphs = [
      {
        id: 'weak-finisher',
        sourceName: 'Rift Champion',
        fromHero: false,
        x: hero.x,
        z: hero.z,
        radius: 1,
        damage: 2,
        elapsedTicks: 1,
        durationTicks: 2,
        color: '#f97316',
      },
    ];
    stepSimulation(state, world, rng);

    expect(state.lastDeath).toMatchObject({
      finalHit: { name: 'Rift Champion', kind: 'area' },
      topDamage: { name: 'Crypt Stalker', kind: 'melee' },
      healRuleEnabled: false,
      healTriggerCount: 0,
      healFireCount: 0,
      healWindows: [],
    });
    expect(state.lastDeath!.topDamage.damage).toBeCloseTo(total);

    applyDamageToHero(state, world, 10000, rng, 'New encounter', 'melee');
    expect(state.lastDeath!.topDamage.name).toBe('New encounter');
    expect(state.totalDeaths).toBe(2);
  });

  it('keeps projectile attribution and distinguishes priority blocking from cooldown', () => {
    const { state, world, rng } = seededEncounter(170);
    const hero = world.hero;
    const ranged = createSimWorld(state, rng).enemies[0];
    Object.assign(ranged, {
      kind: 'ranged',
      name: 'Void Acolyte',
      x: hero.x,
      z: hero.z - 1.4,
      attackRange: 6.5,
      attackCooldown: 0,
    });
    world.enemies = [ranged];
    state.gambits = [state.gambits[1], state.gambits[0]];
    state.gambits[0].skillId = 'battle_cry';
    state.gambits[0].conditionId = 'always';
    state.tick = 70;
    hero.hp = 1;
    runGambits(state, world, ranged, rng);
    expect(hero.skillCooldowns.health_potion).toBe(0);
    updateEnemies(state, world, rng);
    expect(world.projectiles).toHaveLength(1);
    world.enemies = [];
    expect(updateProjectiles(state, world, rng)).toBe(false);

    expect(state.lastDeath).toMatchObject({
      finalHit: { name: 'Void Acolyte', kind: 'projectile' },
      healWindows: [{ outcome: 'higher_priority', hp: 1 }],
      healTriggerCount: 1,
      healFireCount: 0,
    });
  });

  it('does not reject older saves or overwrite the run when optional recap data is malformed', () => {
    const { state } = seededEncounter(73);
    const { lastDeath: _unused, ...oldSave } = state;
    expect(importSaveString(btoa(JSON.stringify({ state: oldSave }))).lastDeath).toBeNull();
    const loaded = importSaveString(
      btoa(JSON.stringify({ state: { ...oldSave, floor: 2, lastDeath: { floor: 1 } } })),
    );
    expect(loaded.floor).toBe(2);
    expect(loaded.lastDeath).toBeNull();
  });
});
