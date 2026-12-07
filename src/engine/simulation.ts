import { SKILLS, TICK_SECONDS } from './data';
import { generateItem } from './loot';
import {
  circleHitTime,
  HERO_RADIUS,
  pillarHitTime,
  sweepMove,
  walkToward,
  wallHitTime,
} from './navigation';
import {
  computeHeroStats,
  getEquippedUniqueEffects,
  getRiftModMultipliers,
  getStreakDropQtyBonus,
  xpRequiredForLevel,
} from './stats';
import type {
  AoETelegraph,
  EnemyEntity,
  GameState,
  GroundLoot,
  ProjectileEntity,
  SkillId,
  Vec2,
} from './types';
import {
  advanceFloor,
  nextFloor,
  recordDroppedItem,
  resetFloorOnRespawn,
  spawnFloorBoss,
  spawnPack,
} from './simulation/encounter';
import {
  applyMovement,
  clamp,
  DAMAGE_NUMBER_HISTORY_TICKS,
  dist,
  livingBodies,
  MAX_DAMAGE_NUMBERS,
  nextEntityId,
  PROJECTILE_RADIUS,
  pushLog,
  type SimWorld,
} from './simulation/world';

export { changeFloorMode, createSimWorld } from './simulation/encounter';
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

let nextDamageNumberId = 1;

function addXp(state: GameState, world: SimWorld, amount: number) {
  state.xp += amount;
  world.floorXpAcc += amount;
  while (state.xp >= state.xpToNext) {
    state.xp -= state.xpToNext;
    state.level += 1;
    state.xpToNext = xpRequiredForLevel(state.level);
    const stats = computeHeroStats(state, world.hero.buffs);
    world.hero.maxHp = stats.maxHp;
    world.hero.hp = stats.maxHp;
    pushLog(state, 'level', `Reached Level ${state.level}!`);
  }
}

function applyDamageToHero(
  state: GameState,
  world: SimWorld,
  rawDamage: number,
  rng: () => number,
) {
  const hero = world.hero;
  if (hero.buffs.invulnTicks > 0) return;

  const stats = computeHeroStats(state, hero.buffs);
  const mitigated = Math.max(1, rawDamage * (1 - stats.armorDR) * (1 - stats.resistance / 100));

  let remaining = mitigated;
  if (hero.barrier > 0) {
    const absorbed = Math.min(hero.barrier, remaining);
    hero.barrier -= absorbed;
    remaining -= absorbed;
  }

  hero.hp -= remaining;
  hero.lastHitTick = state.tick;
  hero.outOfCombatTicks = 0;

  // Unique: Aegis of the Architect
  const uniques = getEquippedUniqueEffects(state.equipment);
  if (
    uniques.has('low_hp_barrier') &&
    hero.hp > 0 &&
    hero.hp / stats.maxHp < 0.5 &&
    (hero.uniqueIcds.low_hp_barrier ?? 0) <= 0
  ) {
    hero.barrier = Math.round(stats.maxHp * 0.3);
    hero.uniqueIcds.low_hp_barrier = 100; // 10s ICD
  }

  if (hero.hp <= 0) {
    state.totalDeaths += 1;
    state.floorDeaths += 1;
    const lostStreak = state.streak;
    const lostMods = state.activeRiftMods.length;
    state.streak = 0;
    state.activeRiftMods = [];
    pushLog(
      state,
      'death',
      `Hero defeated on Floor ${state.floor}! Streak (${lostStreak * 5}%) & ${lostMods} Rift Mod(s) cleared.`,
    );
    resetFloorOnRespawn(state, world, rng);
  }
}

function spawnLootFromEnemy(
  state: GameState,
  world: SimWorld,
  enemy: EnemyEntity,
  rng: () => number,
) {
  const stats = computeHeroStats(state, world.hero.buffs);
  const mods = getRiftModMultipliers(state.activeRiftMods);
  const streakQty = getStreakDropQtyBonus(state.streak);
  const mfRankShardMult = 1 + (state.paragonRanks.global_mf ?? 0) * 0.15;

  // XP
  const baseXp = enemy.kind === 'boss' ? 85 : enemy.kind === 'elite' ? 28 : 10;
  const xpGain = Math.round(baseXp * Math.pow(1.12, state.floor - 1) * mods.xpMult);
  addXp(state, world, xpGain);

  // Rift Shards
  const shardChance = enemy.kind === 'boss' ? 1.0 : enemy.kind === 'elite' ? 0.6 : 0.12;
  if (rng() < shardChance) {
    const baseShards =
      enemy.kind === 'boss'
        ? 12 + Math.floor(state.floor * 0.6)
        : enemy.kind === 'elite'
          ? 3 + Math.floor(state.floor * 0.15)
          : 1;
    const gain = Math.max(1, Math.round(baseShards * mods.shardDropMult * mfRankShardMult));
    state.riftShards += gain;
    world.floorRiftShardsAcc += gain;
  }

  // Item drops (quantity scaled by Streak + Rift Mod dropQtyBonus)
  const baseDropChance = enemy.kind === 'boss' ? 2.2 : enemy.kind === 'elite' ? 0.65 : 0.16;
  const totalDropExpectation = baseDropChance * (1 + streakQty + mods.dropQtyBonus);
  let dropCount = Math.floor(totalDropExpectation);
  if (rng() < totalDropExpectation - dropCount) dropCount += 1;

  for (let i = 0; i < dropCount; i++) {
    const item = generateItem(state.floor, stats.magicFind, {
      uniqueWeightMult: mods.uniqueWeightMult,
      isBoss: enemy.kind === 'boss',
      rng,
    });
    const angle = rng() * Math.PI * 2;
    const r = 0.4 + rng() * 1.0;
    world.groundLoot.push({
      id: nextEntityId('drop'),
      x: clamp(enemy.x + Math.cos(angle) * r, -9.5, 9.5),
      z: clamp(enemy.z + Math.sin(angle) * r, -9.5, 9.5),
      rarity: item.rarity,
      item,
      spawnTick: state.tick,
      collected: false,
    });
  }
}

function dealDamageToEnemy(
  state: GameState,
  world: SimWorld,
  enemy: EnemyEntity,
  skillMultiplier: number,
  rng: () => number,
  allowUniqueProcs = true,
) {
  if (enemy.hp <= 0) return;
  const stats = computeHeroStats(state, world.hero.buffs);
  const skillScale = 1 + stats.skillLevelBonus * 0.1;
  const isCrit = rng() < stats.critChance;
  const dmg = stats.weaponDamage * skillMultiplier * skillScale * (isCrit ? stats.critMult : 1);

  enemy.hp -= dmg;
  enemy.lastHitTick = state.tick;

  if (!state.ecoMode) {
    if (world.damageNumbers.length === MAX_DAMAGE_NUMBERS) world.damageNumbers.shift();
    world.damageNumbers.push({
      id: nextDamageNumberId++,
      tick: state.tick,
      x: enemy.x,
      z: enemy.z,
      enemyKind: enemy.kind,
      damage: dmg,
      crit: isCrit,
    });
  }

  const uniques = getEquippedUniqueEffects(state.equipment);

  // Unique: Viperfang Grips
  if (allowUniqueProcs && uniques.has('venom_strikes')) {
    enemy.poisonDps = Math.max(enemy.poisonDps, stats.baseDps * 0.35);
    enemy.poisonTicks = 30;
  }

  // Unique: Glacierheart Band (Crits trigger Frost Nova, 2s ICD)
  if (
    allowUniqueProcs &&
    isCrit &&
    uniques.has('crit_frost_nova') &&
    (world.hero.uniqueIcds.crit_frost_nova ?? 0) <= 0
  ) {
    world.hero.uniqueIcds.crit_frost_nova = 20;
    triggerFrostNova(state, world, enemy.x, enemy.z, rng, false);
  }

  if (enemy.hp <= 0) {
    handleEnemyDeath(state, world, enemy, rng);
  }
}

function handleEnemyDeath(
  state: GameState,
  world: SimWorld,
  enemy: EnemyEntity,
  rng: () => number,
) {
  state.totalKills += 1;
  world.floorData.kills += 1;

  // Unique: Crown of Endless Rifts
  const uniques = getEquippedUniqueEffects(state.equipment);
  if (uniques.has('kill_heal_mf')) {
    world.hero.hp = Math.min(world.hero.maxHp, world.hero.hp + world.hero.maxHp * 0.03);
  }

  spawnLootFromEnemy(state, world, enemy, rng);

  if (enemy.kind === 'boss') {
    world.floorData.bossDefeated = true;
    pushLog(state, 'boss', `${enemy.name} slain! Portal to Floor ${nextFloor(state)} opened.`);
  }
}

function triggerFrostNova(
  state: GameState,
  world: SimWorld,
  cx: number,
  cz: number,
  rng: () => number,
  allowProcs: boolean,
) {
  const radius = 4.2;
  world.vfx.push({
    id: nextEntityId('vfx'),
    kind: 'frost_nova',
    x: cx,
    z: cz,
    radius,
    ttlTicks: 6,
    maxTicks: 6,
  });
  for (const e of world.enemies) {
    if (e.hp <= 0) continue;
    if (dist(cx, cz, e.x, e.z) <= radius + e.radius) {
      e.chillTicks = 30;
      dealDamageToEnemy(state, world, e, 1.5, rng, allowProcs);
    }
  }
}

function triggerChainLightning(
  state: GameState,
  world: SimWorld,
  rng: () => number,
  allowProcs: boolean,
) {
  const candidates = world.enemies
    .filter((e) => e.hp > 0 && dist(world.hero.x, world.hero.z, e.x, e.z) <= 8.5)
    .sort(
      (a, b) =>
        dist(world.hero.x, world.hero.z, a.x, a.z) - dist(world.hero.x, world.hero.z, b.x, b.z),
    )
    .slice(0, 5);

  for (const e of candidates) {
    world.vfx.push({
      id: nextEntityId('vfx'),
      kind: 'chain_lightning',
      x: e.x,
      z: e.z,
      radius: 1.2,
      ttlTicks: 4,
      maxTicks: 4,
    });
    dealDamageToEnemy(state, world, e, 1.65, rng, allowProcs);
  }
}

function evaluateCondition(
  conditionId: string,
  world: SimWorld,
  nearestEnemy: EnemyEntity | null,
): boolean {
  const hero = world.hero;
  const hpRatio = hero.hp / Math.max(1, hero.maxHp);

  switch (conditionId) {
    case 'hp_below_40':
      return hpRatio < 0.4;
    case 'hp_below_65':
      return hpRatio < 0.65;
    case 'enemies_melee_3': {
      let count = 0;
      for (const e of world.enemies) {
        if (e.hp > 0 && dist(hero.x, hero.z, e.x, e.z) <= 3.3 + e.radius) count++;
      }
      return count >= 3;
    }
    case 'enemies_melee_1': {
      for (const e of world.enemies) {
        if (e.hp > 0 && dist(hero.x, hero.z, e.x, e.z) <= 3.2 + e.radius) return true;
      }
      return false;
    }
    case 'boss_telegraph_or_ooc_2s': {
      if (hero.outOfCombatTicks >= 20) return true;
      for (const t of world.telegraphs) {
        if (!t.fromHero && dist(hero.x, hero.z, t.x, t.z) <= t.radius + 0.6) {
          return true;
        }
      }
      return false;
    }
    case 'boss_present':
      return world.enemies.some((e) => e.hp > 0 && e.kind === 'boss');
    case 'enemy_low_hp':
      return (
        nearestEnemy !== null &&
        dist(hero.x, hero.z, nearestEnemy.x, nearestEnemy.z) <= 3.0 &&
        nearestEnemy.hp / nearestEnemy.maxHp < 0.35
      );
    case 'in_combat':
      return nearestEnemy !== null && dist(hero.x, hero.z, nearestEnemy.x, nearestEnemy.z) <= 8.5;
    case 'always':
      return true;
    default:
      return false;
  }
}

function executeSkill(
  skillId: SkillId,
  state: GameState,
  world: SimWorld,
  nearestEnemy: EnemyEntity | null,
  rng: () => number,
): boolean {
  const hero = world.hero;
  if ((hero.skillCooldowns[skillId] ?? 0) > 0) return false;
  const def = SKILLS[skillId];

  switch (skillId) {
    case 'health_potion': {
      hero.hp = Math.min(hero.maxHp, hero.hp + hero.maxHp * 0.45);
      hero.skillCooldowns[skillId] = def.cooldownTicks;
      return true;
    }
    case 'whirlwind': {
      const radius = 3.2;
      world.vfx.push({
        id: nextEntityId('vfx'),
        kind: 'whirlwind',
        x: hero.x,
        z: hero.z,
        radius,
        ttlTicks: 5,
        maxTicks: 5,
      });
      for (const e of world.enemies) {
        if (e.hp > 0 && dist(hero.x, hero.z, e.x, e.z) <= radius + e.radius) {
          dealDamageToEnemy(state, world, e, 1.85, rng, true);
        }
      }
      // Unique: Tempest Cleaver
      if (getEquippedUniqueEffects(state.equipment).has('whirlwind_lightning')) {
        triggerChainLightning(state, world, rng, false);
      }
      hero.lastAttackTick = state.tick;
      hero.skillCooldowns[skillId] = def.cooldownTicks;
      return true;
    }
    case 'dash': {
      // Dodge away from telegraph if standing in one; else dash toward target / portal
      let dx = 0;
      let dz = -1;
      const danger = world.telegraphs.find(
        (t) => !t.fromHero && dist(hero.x, hero.z, t.x, t.z) <= t.radius + 0.6,
      );
      if (danger) {
        const vx = hero.x - danger.x;
        const vz = hero.z - danger.z;
        const len = Math.hypot(vx, vz) || 1;
        dx = vx / len;
        dz = vz / len;
      } else if (nearestEnemy) {
        const vx = nearestEnemy.x - hero.x;
        const vz = nearestEnemy.z - hero.z;
        const len = Math.hypot(vx, vz) || 1;
        dx = vx / len;
        dz = vz / len;
      } else if (world.floorData.bossDefeated) {
        const vx = world.floorData.portalPos.x - hero.x;
        const vz = world.floorData.portalPos.z - hero.z;
        const len = Math.hypot(vx, vz) || 1;
        dx = vx / len;
        dz = vz / len;
      }

      applyMovement(
        hero,
        sweepMove(
          world.floorData,
          hero,
          {
            x: hero.x + dx * 4.5,
            z: hero.z + dz * 4.5,
          },
          HERO_RADIUS,
          livingBodies(world, hero),
        ),
      );
      hero.buffs.invulnTicks = 6;
      hero.lastDashTick = state.tick;
      world.vfx.push({
        id: nextEntityId('vfx'),
        kind: 'dash',
        x: hero.x,
        z: hero.z,
        radius: 1.4,
        ttlTicks: 5,
        maxTicks: 5,
      });

      // Unique: Chrono-Step Greaves
      if (getEquippedUniqueEffects(state.equipment).has('dash_shockwave_haste')) {
        hero.buffs.hasteTicks = 30;
        for (const e of world.enemies) {
          if (e.hp > 0 && dist(hero.x, hero.z, e.x, e.z) <= 3.0 + e.radius) {
            dealDamageToEnemy(state, world, e, 1.35, rng, false);
          }
        }
      }

      hero.skillCooldowns[skillId] = def.cooldownTicks;
      return true;
    }
    case 'frost_nova': {
      triggerFrostNova(state, world, hero.x, hero.z, rng, true);
      hero.skillCooldowns[skillId] = def.cooldownTicks;
      return true;
    }
    case 'chain_lightning': {
      if (!nearestEnemy || dist(hero.x, hero.z, nearestEnemy.x, nearestEnemy.z) > 8.5) {
        return false;
      }
      triggerChainLightning(state, world, rng, true);
      hero.lastAttackTick = state.tick;
      hero.skillCooldowns[skillId] = def.cooldownTicks;
      return true;
    }
    case 'battle_cry': {
      hero.buffs.battleCryTicks = 60;
      world.vfx.push({
        id: nextEntityId('vfx'),
        kind: 'battle_cry',
        x: hero.x,
        z: hero.z,
        radius: 2.5,
        ttlTicks: 6,
        maxTicks: 6,
      });
      hero.skillCooldowns[skillId] = def.cooldownTicks;
      return true;
    }
    case 'execute': {
      if (!nearestEnemy || dist(hero.x, hero.z, nearestEnemy.x, nearestEnemy.z) > 3.0) {
        return false;
      }
      const mult = nearestEnemy.hp / nearestEnemy.maxHp < 0.35 ? 5.0 : 3.2;
      world.vfx.push({
        id: nextEntityId('vfx'),
        kind: 'execute',
        x: nearestEnemy.x,
        z: nearestEnemy.z,
        radius: 1.5,
        ttlTicks: 5,
        maxTicks: 5,
      });
      dealDamageToEnemy(state, world, nearestEnemy, mult, rng, true);
      hero.lastAttackTick = state.tick;
      hero.skillCooldowns[skillId] = def.cooldownTicks;
      return true;
    }
  }
}

export function stepSimulation(state: GameState, world: SimWorld, rng = Math.random): void {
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

  // 1. Evaluate Gambit AI Priority Queue (top-to-bottom)
  for (const slot of state.gambits) {
    if (!slot.enabled) continue;
    if ((hero.skillCooldowns[slot.skillId] ?? 0) > 0) continue;
    if (evaluateCondition(slot.conditionId, world, nearest)) {
      const fired = executeSkill(slot.skillId, state, world, nearest, rng);
      if (fired) {
        slot.lastTriggeredTick = state.tick;
        break; // Execute highest-priority ready gambit this tick
      }
    }
  }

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

  // 3. Enemy AI, Poison DoTs, and Attacks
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
        id: nextEntityId('aoe'),
        fromHero: false,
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
          id: nextEntityId('proj'),
          fromHero: false,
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
        applyDamageToHero(state, world, e.damage, rng);
        if (world.hero !== hero) return;
      }
      e.attackCooldown = e.attackInterval;
    }
  }

  // Remove dead enemies
  world.enemies = world.enemies.filter((e) => e.hp > 0);

  // 4. Sweep projectiles to resolve the first hit along their path.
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
      applyDamageToHero(state, world, p.damage, rng);
      if (world.hero !== hero) return;
      continue;
    }
    if (solidHit !== Infinity) continue;
    p.x = next.x;
    p.z = next.z;
    aliveProjectiles.push(p);
  }
  world.projectiles = aliveProjectiles;

  // 5. Update AoE Telegraphs
  const activeTelegraphs: AoETelegraph[] = [];
  for (const t of world.telegraphs) {
    t.elapsedTicks += 1;
    if (t.elapsedTicks >= t.durationTicks) {
      // Detonate!
      if (!t.fromHero && dist(hero.x, hero.z, t.x, t.z) <= t.radius + 0.45) {
        applyDamageToHero(state, world, t.damage, rng);
        if (world.hero !== hero) return;
      }
      continue;
    }
    activeTelegraphs.push(t);
  }
  world.telegraphs = activeTelegraphs;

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
