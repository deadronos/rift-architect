import { describe, expect, it } from 'vitest';
import { createInitialGameState, createSimWorld, stepSimulation } from './simulation';
import type { ProjectileEntity, Vec2 } from './types';

const rng = () => 0.6;
const pillarRadius = 0.52;
const heroRadius = 0.55;

function isolatedFloor() {
  const state = createInitialGameState();
  state.gambits = [];
  const world = createSimWorld(state, rng);
  world.floorData.props = [{ kind: 'pillar', x: 0, z: 0 }];
  world.floorData.bossSpawned = true;
  return { state, world };
}

function pathClearance(start: Vec2, end: Vec2) {
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  const lengthSquared = dx * dx + dz * dz;
  const t =
    lengthSquared === 0
      ? 0
      : Math.max(0, Math.min(1, -(start.x * dx + start.z * dz) / lengthSquared));
  return Math.hypot(start.x + dx * t, start.z + dz * t);
}

function projectile(x: number, vx: number): ProjectileEntity {
  return {
    id: 'test-projectile',
    fromHero: false,
    x,
    z: 0,
    prevX: x,
    prevZ: 0,
    vx,
    vz: 0,
    damage: 5,
    radius: 0.35,
    ttlTicks: 10,
    color: '#ffffff',
  };
}

describe('dungeon obstacle navigation', () => {
  it('routes the hero around a pillar to attack a stationary target', () => {
    const { state, world } = isolatedFloor();
    const [target] = world.enemies;
    Object.assign(target, {
      x: 0,
      z: -3,
      moveSpeed: 0,
      attackCooldown: 999,
      telegraphCooldown: 999,
    });
    world.enemies = [target];
    Object.assign(world.hero, { x: 0, z: 3 });

    const startingHp = target.hp;
    for (let tick = 0; tick < 60 && target.hp === startingHp; tick++) {
      const start = { x: world.hero.x, z: world.hero.z };
      stepSimulation(state, world, rng);
      expect(pathClearance(start, world.hero)).toBeGreaterThanOrEqual(
        pillarRadius + heroRadius - 1e-8,
      );
    }
    expect(target.hp).toBeLessThan(startingHp);
  });

  it('routes the hero around two pillars to reach the open portal', () => {
    const { state, world } = isolatedFloor();
    world.enemies = [];
    world.floorData.bossDefeated = true;
    world.floorData.props.push({ kind: 'pillar', x: 0, z: -3 });
    Object.assign(world.hero, { x: 0, z: 3 });

    for (let tick = 0; tick < 100 && state.floor === 1; tick++) {
      const start = { x: world.hero.x, z: world.hero.z };
      stepSimulation(state, world, rng);
      if (state.floor !== 1) break;
      expect(pathClearance(start, world.hero)).toBeGreaterThanOrEqual(
        pillarRadius + heroRadius - 1e-8,
      );
      expect(
        pathClearance({ x: start.x, z: start.z + 3 }, { x: world.hero.x, z: world.hero.z + 3 }),
      ).toBeGreaterThanOrEqual(pillarRadius + heroRadius - 1e-8);
    }
    expect(state.floor).toBe(2);
  });

  it('lets a melee enemy pursue a stationary hero around a pillar', () => {
    const { state, world } = isolatedFloor();
    const [enemy, decoy] = world.enemies;
    Object.assign(enemy, { kind: 'melee', x: 0, z: -3, attackRange: 1.45 });
    Object.assign(decoy, {
      x: 0,
      z: 4.5,
      moveSpeed: 0,
      attackCooldown: 999,
      telegraphCooldown: 999,
    });
    world.enemies = [enemy, decoy];
    Object.assign(world.hero, { x: 0, z: 3 });
    world.hero.attackCooldown = 999;
    const startingHp = world.hero.hp;
    for (let tick = 0; tick < 60 && world.hero.hp === startingHp; tick++) {
      const start = { x: enemy.x, z: enemy.z };
      stepSimulation(state, world, rng);
      expect(pathClearance(start, enemy)).toBeGreaterThanOrEqual(
        pillarRadius + enemy.radius - 1e-8,
      );
    }
    expect(world.hero.hp).toBeLessThan(startingHp);
  });

  it('places newly spawned packs clear of pillars and other bodies', () => {
    const state = createInitialGameState();
    const world = createSimWorld(state, () => 0);
    for (const [index, enemy] of world.enemies.entries()) {
      for (const pillar of world.floorData.props) {
        expect(Math.hypot(enemy.x - pillar.x, enemy.z - pillar.z)).toBeGreaterThanOrEqual(
          enemy.radius + pillarRadius - 1e-8,
        );
      }
      for (const other of world.enemies.slice(0, index)) {
        expect(Math.hypot(enemy.x - other.x, enemy.z - other.z)).toBeGreaterThanOrEqual(
          enemy.radius + other.radius - 1e-8,
        );
      }
    }
  });

  it('stops a dash before a pillar or the floor boundary', () => {
    const { state, world } = isolatedFloor();
    state.gambits = [
      {
        id: 'dash',
        enabled: true,
        skillId: 'dash',
        conditionId: 'always',
        lastTriggeredTick: -999,
      },
    ];
    world.enemies = [];
    Object.assign(world.hero, { x: 0, z: 3 });

    stepSimulation(state, world, rng);
    expect(world.hero.z).toBeGreaterThanOrEqual(pillarRadius + heroRadius);
    expect(world.hero.z).toBeLessThan(3);

    Object.assign(world.hero, { x: 2, z: -9 });
    world.hero.skillCooldowns.dash = 0;
    stepSimulation(state, world, rng);
    expect(world.hero.z).toBeGreaterThanOrEqual(-9.5);
    expect(world.hero.z).toBeLessThan(-9);
  });

  it('stops a dash before the target body even on an unobstructed floor', () => {
    const { state, world } = isolatedFloor();
    state.gambits = [
      {
        id: 'dash',
        enabled: true,
        skillId: 'dash',
        conditionId: 'always',
        lastTriggeredTick: -999,
      },
    ];
    world.floorData.props = [];
    const [target] = world.enemies;
    Object.assign(target, {
      x: 0,
      z: 0,
      moveSpeed: 0,
      attackCooldown: 999,
      telegraphCooldown: 999,
    });
    world.enemies = [target];
    Object.assign(world.hero, { x: 0, z: 3 });

    stepSimulation(state, world, rng);
    expect(world.hero.z).toBeGreaterThanOrEqual(heroRadius + target.radius);
    expect(world.hero.z).toBeLessThan(3);
  });

  it('blocks fast projectiles at the first pillar before a hero beyond it', () => {
    const { state, world } = isolatedFloor();
    world.enemies = [];
    Object.assign(world.hero, { x: 3, z: 0 });
    world.projectiles = [projectile(-3, 60)];
    const hpBefore = world.hero.hp;
    stepSimulation(state, world, rng);
    expect(world.hero.hp).toBe(hpBefore);
    expect(world.projectiles).toHaveLength(0);
  });

  it('hits a hero crossed by a projectile even when its end point is beyond the hero', () => {
    const { state, world } = isolatedFloor();
    world.enemies = [];
    Object.assign(world.hero, { x: -3, z: 0 });
    world.projectiles = [projectile(-6, 70)];
    const hpBefore = world.hero.hp;
    stepSimulation(state, world, rng);
    expect(world.hero.hp).toBeLessThan(hpBefore);
    expect(world.projectiles).toHaveLength(0);
  });
});
