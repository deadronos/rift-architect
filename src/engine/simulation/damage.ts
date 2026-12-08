import { nextRunId } from '../random';
import { captureDeath, recordIncomingDamage } from '../deathRecap';
import { markFirstBossDefeated } from '../firstRunGuidance';
import { generateItem } from '../loot';
import {
  computeHeroStats,
  getEquippedUniqueEffects,
  getRiftModMultipliers,
  getStreakDropQtyBonus,
  xpRequiredForLevel,
} from '../stats';
import type { DeathDamageKind, EnemyEntity, GameState } from '../types';
import { nextFloor, resetFloorOnRespawn } from './encounter';
import { clamp, dist, MAX_DAMAGE_NUMBERS, nextEntityId, pushLog, type SimWorld } from './world';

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

export function applyDamageToHero(
  state: GameState,
  world: SimWorld,
  rawDamage: number,
  rng: () => number,
  sourceName = 'Unknown source',
  sourceKind: DeathDamageKind = 'unknown',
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

  // Attribute only damage reaching HP, after mitigation and barrier absorption.
  recordIncomingDamage(hero, state.tick, sourceName, sourceKind, remaining);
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
    state.lastDeath = captureDeath(state, hero, {
      name: sourceName,
      kind: sourceKind,
      damage: remaining,
    });
    state.totalDeaths += 1;
    state.floorDeaths += 1;
    const lostStreak = state.streak;
    const lostMods = state.activeRiftMods.length + state.queuedRiftMods.length;
    state.streak = 0;
    state.activeRiftMods = [];
    state.queuedRiftMods = [];
    const modifierPenalty = lostMods > 0 ? ` Lost ${lostMods} Rift Mod(s) without refund.` : '';
    pushLog(
      state,
      'death',
      `Hero defeated on Floor ${state.floor}! Streak (${lostStreak * 5}%) cleared.${modifierPenalty}`,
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
  // Give a fresh bag time for gear decisions while keeping at least one drop per boss.
  const earlyDropScale = Math.min(1, 0.6 + Math.max(0, state.floor - 6) * 0.08);
  const totalDropExpectation =
    baseDropChance * earlyDropScale * (1 + streakQty + mods.dropQtyBonus);
  let dropCount = Math.floor(totalDropExpectation);
  if (rng() < totalDropExpectation - dropCount) dropCount += 1;

  for (let i = 0; i < dropCount; i++) {
    const item = generateItem(state.floor, stats.magicFind, {
      uniqueWeightMult: mods.uniqueWeightMult,
      isBoss: enemy.kind === 'boss',
      rng,
      id: nextRunId(state, 'itm'),
    });
    const angle = rng() * Math.PI * 2;
    const r = 0.4 + rng() * 1.0;
    world.groundLoot.push({
      id: nextEntityId(state, 'drop'),
      x: clamp(enemy.x + Math.cos(angle) * r, -9.5, 9.5),
      z: clamp(enemy.z + Math.sin(angle) * r, -9.5, 9.5),
      rarity: item.rarity,
      item,
      spawnTick: state.tick,
      collected: false,
    });
  }
}

export function dealDamageToEnemy(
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
      id: state.nextId++,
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

export function handleEnemyDeath(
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
    markFirstBossDefeated(state);
    pushLog(state, 'boss', `${enemy.name} slain! Portal to Floor ${nextFloor(state)} opened.`);
  }
}

export function triggerFrostNova(
  state: GameState,
  world: SimWorld,
  cx: number,
  cz: number,
  rng: () => number,
  allowProcs: boolean,
) {
  const radius = 4.2;
  world.vfx.push({
    id: nextEntityId(state, 'vfx'),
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

export function triggerChainLightning(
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
      id: nextEntityId(state, 'vfx'),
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
