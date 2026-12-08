import { gameRng } from './random';
import { TICK_SECONDS } from './data';
import { HERO_RADIUS, pillarHitTime, walkToward } from './navigation';
import { computeHeroStats } from './stats';
import type { EnemyEntity, GameState, GroundLoot, SkillId, Vec2 } from './types';
import { dealDamageToEnemy } from './simulation/damage';
import { advanceFloor, recordDroppedItem, spawnFloorBoss, spawnPack } from './simulation/encounter';
import { runGambits } from './simulation/gambits';
import { updateEnemies, updateProjectiles, updateTelegraphs } from './simulation/hazards';
import {
  applyMovement,
  DAMAGE_NUMBER_HISTORY_TICKS,
  dist,
  livingBodies,
  type SimWorld,
} from './simulation/world';

export { changeFloorMode, createSimWorld, rebuildSimWorld } from './simulation/encounter';
export {
  computeOfflineProgress,
  getCertifiedClearRate,
  getOfflineClearHistory,
} from './simulation/offline';
export {
  createDefaultParagonRanks,
  createInitialGameState,
  triggerPrestige,
} from './simulation/progression';
export { MAX_DAMAGE_NUMBERS, pushLog, type DamageNumber, type SimWorld } from './simulation/world';

export function stepSimulation(state: GameState, world: SimWorld, rng = gameRng(state)): void {
  if (state.paused) return;

  state.floorStartedAtTick ??= state.tick;
  state.tick += 1;
  while (
    world.damageNumbers.length &&
    state.tick - world.damageNumbers[0].tick >= DAMAGE_NUMBER_HISTORY_TICKS
  ) {
    world.damageNumbers.shift();
  }
  const hero = world.hero;
  const stats = computeHeroStats(state, hero.buffs);
  hero.maxHp = stats.maxHp;
  if (hero.hp > hero.maxHp) hero.hp = hero.maxHp;

  // Save previous positions for smooth render interpolation
  hero.prevX = hero.x;
  hero.prevZ = hero.z;
  for (const e of world.enemies) {
    e.prevX = e.x;
    e.prevZ = e.z;
  }
  for (const p of world.projectiles) {
    p.prevX = p.x;
    p.prevZ = p.z;
  }

  // Tick cooldowns & buffs
  if (hero.attackCooldown > 0) hero.attackCooldown -= 1;
  for (const key of Object.keys(hero.skillCooldowns) as SkillId[]) {
    if (hero.skillCooldowns[key] > 0) hero.skillCooldowns[key] -= 1;
  }
  for (const key of Object.keys(hero.uniqueIcds)) {
    if (hero.uniqueIcds[key] > 0) hero.uniqueIcds[key] -= 1;
  }
  if (hero.buffs.battleCryTicks > 0) hero.buffs.battleCryTicks -= 1;
  if (hero.buffs.hasteTicks > 0) hero.buffs.hasteTicks -= 1;
  if (hero.buffs.invulnTicks > 0) hero.buffs.invulnTicks -= 1;

  // Passive gentle HP regen out of combat
  if (hero.outOfCombatTicks > 15 && hero.hp < hero.maxHp) {
    hero.hp = Math.min(hero.maxHp, hero.hp + hero.maxHp * 0.015);
  }

  // Find nearest living enemy
  let nearest: EnemyEntity | null = null;
  let nearestDist = Infinity;
  for (const e of world.enemies) {
    if (e.hp <= 0) continue;
    const d = dist(hero.x, hero.z, e.x, e.z);
    if (d < nearestDist) {
      nearestDist = d;
      nearest = e;
    }
  }
  hero.targetEnemyId = nearest?.id ?? null;

  if (nearest && nearestDist <= 7.5) {
    hero.outOfCombatTicks = 0;
  } else {
    hero.outOfCombatTicks += 1;
  }

  // 1. Evaluate Gambits before movement and auto-attacks.
  runGambits(state, world, nearest, rng);

  // 2. Hero Movement & Auto-Attack
  hero.isMoving = false;
  const walkHero = (target: Vec2) => {
    // Dash is already a swept movement this tick. Preserve its straight render path.
    if (hero.lastDashTick === state.tick) return;
    hero.isMoving = applyMovement(
      hero,
      walkToward(
        world.floorData,
        hero,
        target,
        HERO_RADIUS,
        stats.moveSpeed * TICK_SECONDS,
        livingBodies(world, hero),
      ),
    );
  };
  if (nearest && nearest.hp > 0) {
    const attackRange = 1.9 + nearest.radius;
    const distance = dist(hero.x, hero.z, nearest.x, nearest.z);
    const blocked = pillarHitTime(world.floorData, hero, nearest, 0) !== Infinity;
    if (distance > attackRange || blocked) {
      walkHero(nearest);
    } else if (hero.attackCooldown <= 0) {
      hero.facing = Math.atan2(nearest.x - hero.x, nearest.z - hero.z);
      dealDamageToEnemy(state, world, nearest, 1.0, rng, true);
      hero.lastAttackTick = state.tick;
      hero.attackCooldown = Math.max(2, Math.round(10 / stats.attackSpeed));
    }
  } else if (!nearest && world.floorData.bossDefeated) {
    // Move to Portal Stairs to enter next floor
    const portal = world.floorData.portalPos;
    const dPortal = dist(hero.x, hero.z, portal.x, portal.z);
    if (dPortal <= 1.2) {
      advanceFloor(state, world, rng);
      return;
    }
    walkHero(portal);
  }

  // 3–5. Enemies, projectiles, and telegraphs (in this order).
  // Do not process later phases on the replacement world after a lethal hit.
  if (!updateEnemies(state, world, rng)) return;
  if (!updateProjectiles(state, world, rng)) return;
  if (!updateTelegraphs(state, world, rng)) return;

  // 6. Update VFX
  world.vfx = world.vfx.filter((v) => {
    v.ttlTicks -= 1;
    return v.ttlTicks > 0;
  });

  // 7. Collect Ground Loot (after short visual beat of 0.8s so player sees loot beams)
  const remainingLoot: GroundLoot[] = [];
  for (const drop of world.groundLoot) {
    if (drop.collected) continue;
    const age = state.tick - drop.spawnTick;
    if (age >= 8 && (dist(hero.x, hero.z, drop.x, drop.z) <= 5.5 || age >= 22)) {
      drop.collected = true;
      recordDroppedItem(state, world, drop.item);
      continue;
    }
    remainingLoot.push(drop);
  }
  world.groundLoot = remainingLoot;

  // 8. Spawn additional packs until kill quota is met, then spawn Floor Boss
  if (!world.floorData.bossSpawned) {
    if (world.floorData.kills >= world.floorData.killQuota) {
      spawnFloorBoss(state, world);
    } else if (world.enemies.length < 4) {
      const rx = (rng() - 0.5) * 14;
      const rz = (rng() - 0.5) * 14;
      spawnPack(state, world, rx, rz, 4 + Math.floor(rng() * 3), rng);
    }
  }
}
