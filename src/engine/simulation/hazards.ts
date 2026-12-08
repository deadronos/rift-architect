import { TICK_SECONDS } from '../data';
import { circleHitTime, HERO_RADIUS, pillarHitTime, walkToward, wallHitTime } from '../navigation';
import type { AoETelegraph, GameState, ProjectileEntity } from '../types';
import { applyDamageToHero, handleEnemyDeath } from './damage';
import {
  applyMovement,
  dist,
  livingBodies,
  nextEntityId,
  PROJECTILE_RADIUS,
  type SimWorld,
} from './world';

// These phases stop immediately if a lethal hit replaces the encounter.

// Enemy AI, Poison DoTs, and Attacks
export function updateEnemies(state: GameState, world: SimWorld, rng: () => number): boolean {
  const { hero } = world;
  for (const e of world.enemies) {
    if (e.hp <= 0) continue;

    if (e.poisonTicks > 0) {
      e.poisonTicks -= 1;
      e.hp -= e.poisonDps * TICK_SECONDS;
      if (e.hp <= 0) {
        handleEnemyDeath(state, world, e, rng);
        continue;
      }
    }
    if (e.chillTicks > 0) e.chillTicks -= 1;
    if (e.attackCooldown > 0) e.attackCooldown -= 1;
    if (e.telegraphCooldown > 0) e.telegraphCooldown -= 1;

    const dHero = dist(e.x, e.z, hero.x, hero.z);
    const speedMult = e.chillTicks > 0 ? 0.6 : 1.0;

    // Boss & Elite AoE Telegraph
    if ((e.kind === 'boss' || e.kind === 'elite') && e.telegraphCooldown <= 0 && dHero <= 7.5) {
      world.telegraphs.push({
        id: nextEntityId(state, 'aoe'),
        fromHero: false,
        sourceName: e.name,
        x: hero.x,
        z: hero.z,
        radius: e.kind === 'boss' ? 3.2 : 2.2,
        damage: e.damage * (e.kind === 'boss' ? 2.4 : 1.8),
        elapsedTicks: 0,
        durationTicks: e.kind === 'boss' ? 14 : 16, // 1.4s - 1.6s readable telegraph
        color: e.kind === 'boss' ? '#ef4444' : '#f97316',
      });
      e.telegraphCooldown = e.kind === 'boss' ? 42 : 65;
    }

    const attackRadius = e.kind === 'ranged' ? PROJECTILE_RADIUS : 0;
    const blocked = pillarHitTime(world.floorData, e, hero, attackRadius) !== Infinity;
    if (dHero > e.attackRange + e.radius || blocked) {
      if (dHero < 11.5 || e.kind === 'boss') {
        applyMovement(
          e,
          walkToward(
            world.floorData,
            e,
            hero,
            e.radius,
            e.moveSpeed * speedMult * TICK_SECONDS,
            livingBodies(world, e),
          ),
        );
      }
    } else if (e.attackCooldown <= 0) {
      e.facing = Math.atan2(hero.x - e.x, hero.z - e.z);
      if (e.kind === 'ranged') {
        const len = dHero || 1;
        world.projectiles.push({
          id: nextEntityId(state, 'proj'),
          fromHero: false,
          sourceName: e.name,
          x: e.x,
          z: e.z,
          prevX: e.x,
          prevZ: e.z,
          vx: ((hero.x - e.x) / len) * 9.5,
          vz: ((hero.z - e.z) / len) * 9.5,
          damage: e.damage,
          radius: PROJECTILE_RADIUS,
          ttlTicks: 18,
          color: '#a855f7',
        });
      } else {
        applyDamageToHero(state, world, e.damage, rng, e.name, 'melee');
        if (world.hero !== hero) return false;
      }
      e.attackCooldown = e.attackInterval;
    }
  }

  // Remove dead enemies
  world.enemies = world.enemies.filter((e) => e.hp > 0);
  return true;
}

// Sweep projectiles to resolve the first hit along their path.
export function updateProjectiles(state: GameState, world: SimWorld, rng: () => number): boolean {
  const { hero } = world;
  const aliveProjectiles: ProjectileEntity[] = [];
  for (const p of world.projectiles) {
    p.ttlTicks -= 1;
    if (p.ttlTicks <= 0) continue;

    const next = { x: p.x + p.vx * TICK_SECONDS, z: p.z + p.vz * TICK_SECONDS };
    const inset = Math.max(0.5, p.radius);
    const bounds = { x: world.floorData.width / 2 - inset, z: world.floorData.height / 2 - inset };
    const solidHit = Math.min(
      pillarHitTime(world.floorData, p, next, p.radius),
      wallHitTime(p, next, bounds),
    );
    const heroHit = p.fromHero ? Infinity : circleHitTime(p, next, hero, p.radius + HERO_RADIUS);

    if (heroHit < solidHit) {
      applyDamageToHero(
        state,
        world,
        p.damage,
        rng,
        p.sourceName ?? 'Enemy projectile',
        'projectile',
      );
      if (world.hero !== hero) return false;
      continue;
    }
    if (solidHit !== Infinity) continue;
    p.x = next.x;
    p.z = next.z;
    aliveProjectiles.push(p);
  }
  world.projectiles = aliveProjectiles;
  return true;
}

// Update AoE Telegraphs
export function updateTelegraphs(state: GameState, world: SimWorld, rng: () => number): boolean {
  const { hero } = world;
  const activeTelegraphs: AoETelegraph[] = [];
  for (const t of world.telegraphs) {
    t.elapsedTicks += 1;
    if (t.elapsedTicks >= t.durationTicks) {
      // Detonate!
      if (!t.fromHero && dist(hero.x, hero.z, t.x, t.z) <= t.radius + 0.45) {
        applyDamageToHero(state, world, t.damage, rng, t.sourceName ?? 'Enemy area attack', 'area');
        if (world.hero !== hero) return false;
      }
      continue;
    }
    activeTelegraphs.push(t);
  }
  world.telegraphs = activeTelegraphs;
  return true;
}
