import {
  INVENTORY_CAPACITY,
  MAX_STREAK_STACKS,
  PRESTIGE_UNLOCK_FLOOR,
  SKILLS,
  TICK_SECONDS,
  UNIQUE_CLAIM_OVERFLOW_CAPACITY,
} from './data';
import { isClearedFloor, recordClearedFloor } from './floorProgress';
import { generateItem, processDroppedItem } from './loot';
import {
  circleHitTime,
  findSpawn,
  HERO_RADIUS,
  pillarHitTime,
  sweepMove,
  walkToward,
  wallHitTime,
} from './navigation';
import {
  computeHeroStats,
  computeParagonYield,
  getEquippedUniqueEffects,
  getRiftModMultipliers,
  getStreakDropQtyBonus,
  monsterDamageForFloor,
  monsterHpForFloor,
  xpRequiredForLevel,
} from './stats';
import {
  AoETelegraph,
  CombatLogEntry,
  DungeonFloor,
  DungeonProp,
  EnemyEntity,
  EnemyKind,
  FloorClearRecord,
  FloorMode,
  GameState,
  GroundLoot,
  HeroClassId,
  HeroEntity,
  Item,
  OfflineReport,
  ParagonNodeId,
  ProjectileEntity,
  SkillId,
  SkillVfx,
  Vec2,
} from './types';

let entitySeq = 1;
function nextEntityId(prefix: string): string {
  return `${prefix}_${(entitySeq++).toString(36)}`;
}

export const MAX_DAMAGE_NUMBERS = 48;
const DAMAGE_NUMBER_HISTORY_TICKS = 8;
let nextDamageNumberId = 1;

export interface DamageNumber {
  id: number;
  tick: number;
  x: number;
  z: number;
  enemyKind: EnemyEntity['kind'];
  damage: number;
  crit: boolean;
}

export interface SimWorld {
  hero: HeroEntity;
  enemies: EnemyEntity[];
  projectiles: ProjectileEntity[];
  telegraphs: AoETelegraph[];
  groundLoot: GroundLoot[];
  vfx: SkillVfx[];
  damageNumbers: DamageNumber[];
  floorData: DungeonFloor;
  floorXpAcc: number;
  floorSalvageAcc: number;
  floorRiftShardsAcc: number;
  floorItemsAcc: number;
}

export function createDefaultParagonRanks(): Record<ParagonNodeId, number> {
  return {
    extra_skill_slot: 0,
    filter_logic_gate: 0,
    global_damage: 0,
    global_ehp: 0,
    global_mf: 0,
    clear_speed: 0,
    starting_shards: 0,
    unlock_arcanist: 0,
    unlock_shadowblade: 0,
  };
}

export function createInitialGameState(): GameState {
  const starterWeapon = generateItem(1, 0, { forcedRarity: 'magic', forcedSlot: 'weapon' });
  const starterChest = generateItem(1, 0, { forcedRarity: 'common', forcedSlot: 'chest' });

  return {
    tick: 0,
    season: 1,
    heroClass: 'vanguard',
    level: 1,
    xp: 0,
    xpToNext: xpRequiredForLevel(1),
    floor: 1,
    floorMode: 'push',
    clearedFloorRanges: [],
    maxFloorThisSeason: 1,
    highestFloorEver: 1,
    streak: 0,
    salvageShards: 15,
    riftShards: 25,
    paragonPoints: 0,
    totalParagonEarned: 0,
    paragonRanks: createDefaultParagonRanks(),
    equipment: {
      weapon: starterWeapon,
      helm: null,
      chest: starterChest,
      gloves: null,
      boots: null,
      ring: null,
    },
    inventory: [],
    uniqueClaimOverflow: [],
    heirloomItem: null,
    gambits: [
      {
        id: 'gambit_1',
        enabled: true,
        skillId: 'health_potion',
        conditionId: 'hp_below_40',
        lastTriggeredTick: -999,
      },
      {
        id: 'gambit_2',
        enabled: true,
        skillId: 'whirlwind',
        conditionId: 'enemies_melee_3',
        lastTriggeredTick: -999,
      },
      {
        id: 'gambit_3',
        enabled: true,
        skillId: 'dash',
        conditionId: 'boss_telegraph_or_ooc_2s',
        lastTriggeredTick: -999,
      },
    ],
    lootFilter: {
      tier1Unlocked: false,
      tier2Unlocked: false,
      tier3Unlocked: false,
      autoSalvageRarities: {
        common: true,
        magic: false,
        rare: false,
        epic: false,
      },
      tier2Rules: [
        {
          id: 'rule_1',
          minRarity: 'rare',
          stat1: 'attackSpeed',
          minVal1: 12,
          useSecondStat: true,
          stat2: 'critChance',
          minVal2: 5,
        },
      ],
      tier3AutoEquipEnabled: false,
      weights: {
        weaponDamage: 1.5,
        attackSpeed: 2.2,
        critChance: 3.0,
        critMult: 1.2,
        maxHp: 0.25,
        armor: 0.4,
        resistance: 1.8,
        moveSpeed: 1.0,
        magicFind: 0.6,
        skillLevel: 18.0,
      },
    },
    activeRiftMods: [],
    certifiedClears: [],
    floorStartedAtTick: null,
    floorDeaths: 0,
    log: [
      {
        id: 'log_init',
        tick: 0,
        kind: 'system',
        message: 'Rift Architect initialized. Hero deployed to Floor 1.',
      },
    ],
    ecoMode: false,
    paused: false,
    simSpeed: 1,
    lastSavedAt: Date.now(),
    totalKills: 0,
    totalDeaths: 0,
    totalItemsSalvaged: 0,
  };
}

export function pushLog(state: GameState, kind: CombatLogEntry['kind'], message: string) {
  state.log.unshift({
    id: nextEntityId('log'),
    tick: state.tick,
    kind,
    message,
  });
  if (state.log.length > 60) {
    state.log.length = 60;
  }
}

function dist(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(bx - ax, bz - az);
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

const PROJECTILE_RADIUS = 0.35;

function livingBodies(world: SimWorld, mover: HeroEntity | EnemyEntity | null = null) {
  const bodies = world.enemies.filter((enemy) => enemy.hp > 0 && enemy !== mover);
  const { x, z } = world.hero;
  return mover === world.hero ? bodies : [...bodies, { x, z, radius: HERO_RADIUS }];
}

function applyMovement(entity: HeroEntity | EnemyEntity, position: Vec2): boolean {
  const dx = position.x - entity.x;
  const dz = position.z - entity.z;
  if (dx === 0 && dz === 0) return false;
  entity.x = position.x;
  entity.z = position.z;
  entity.facing = Math.atan2(dx, dz);
  return true;
}

function generateFloorLayout(floorNumber: number, packSizeMult: number): DungeonFloor {
  const width = 22;
  const height = 22;
  const props: DungeonProp[] = [];
  // Deterministic pillars arranged in tabletop diorama symmetry
  const seed = floorNumber * 2654435761;
  const offsets = [
    [-5, -5],
    [5, -5],
    [-5, 5],
    [5, 5],
    [0, (seed % 3) - 1],
  ];
  for (const [px, pz] of offsets) {
    props.push({ x: px, z: pz, kind: 'pillar' });
  }

  const baseQuota = 14 + Math.min(18, Math.floor(floorNumber * 0.6));
  const killQuota = Math.round(baseQuota * packSizeMult);

  return {
    floorNumber,
    width,
    height,
    portalPos: { x: 0, z: -8.5 },
    props,
    killQuota,
    kills: 0,
    bossSpawned: false,
    bossDefeated: false,
  };
}

function spawnPack(
  state: GameState,
  world: SimWorld,
  centerX: number,
  centerZ: number,
  count: number,
  rng: () => number,
) {
  const mods = getRiftModMultipliers(state.activeRiftMods);
  const baseHp = monsterHpForFloor(state.floor) * mods.enemyHpMult;
  const baseDmg = monsterDamageForFloor(state.floor) * mods.enemyDamageMult;

  const packCount = Math.max(2, Math.round(count * mods.packSizeMult));
  for (let i = 0; i < packCount; i++) {
    const angle = (Math.PI * 2 * i) / packCount + rng() * 0.5;
    const radius = 0.9 + rng() * 2.1;
    const x = clamp(centerX + Math.cos(angle) * radius, -9.2, 9.2);
    const z = clamp(centerZ + Math.sin(angle) * radius, -9.2, 9.2);

    const roll = rng();
    let kind: EnemyKind = 'melee';
    if (i === 0 && rng() < 0.25) kind = 'elite';
    else if (roll < 0.3) kind = 'ranged';

    const bodyRadius = kind === 'elite' ? 0.65 : 0.45;
    const position = findSpawn(world.floorData, { x, z }, bodyRadius, livingBodies(world));
    if (!position) continue;

    const hpMult = kind === 'elite' ? 2.4 : kind === 'ranged' ? 0.78 : 1.0;
    const dmgMult = kind === 'elite' ? 1.45 : kind === 'ranged' ? 0.95 : 1.0;

    world.enemies.push({
      id: nextEntityId('mob'),
      kind,
      name:
        kind === 'elite' ? `Rift Champion` : kind === 'ranged' ? `Void Acolyte` : `Crypt Stalker`,
      ...position,
      prevX: position.x,
      prevZ: position.z,
      facing: 0,
      hp: Math.round(baseHp * hpMult),
      maxHp: Math.round(baseHp * hpMult),
      damage: Math.max(2, Math.round(baseDmg * dmgMult)),
      moveSpeed: (kind === 'ranged' ? 2.5 : kind === 'elite' ? 3.0 : 3.2) * mods.enemySpeedMult,
      attackRange: kind === 'ranged' ? 6.5 : 1.45,
      attackCooldown: Math.floor(rng() * 8),
      attackInterval: Math.max(5, Math.round((kind === 'ranged' ? 17 : 12) / mods.enemySpeedMult)),
      radius: bodyRadius,
      lastHitTick: -999,
      poisonDps: 0,
      poisonTicks: 0,
      chillTicks: 0,
      telegraphCooldown: 35,
    });
  }
}

function spawnFloorBoss(state: GameState, world: SimWorld) {
  const mods = getRiftModMultipliers(state.activeRiftMods);
  const baseHp = monsterHpForFloor(state.floor) * mods.enemyHpMult;
  const baseDmg = monsterDamageForFloor(state.floor) * mods.enemyDamageMult;
  const bossNames = [
    'Archon of the Rift',
    'Obsidian Warden',
    'Hollow Sovereign',
    'Dread Sculptor',
    'Gilded Behemoth',
  ];
  const name = `${bossNames[state.floor % bossNames.length]} (F${state.floor})`;

  const radius = 0.95;
  const position = findSpawn(world.floorData, { x: 0, z: -6.2 }, radius, livingBodies(world));
  if (!position) return;

  const boss: EnemyEntity = {
    id: nextEntityId('boss'),
    kind: 'boss',
    name,
    ...position,
    prevX: position.x,
    prevZ: position.z,
    facing: 0,
    hp: Math.round(baseHp * 5.8),
    maxHp: Math.round(baseHp * 5.8),
    damage: Math.max(4, Math.round(baseDmg * 1.95)),
    moveSpeed: 2.75 * mods.enemySpeedMult,
    attackRange: 2.0,
    attackCooldown: 10,
    attackInterval: Math.max(7, Math.round(14 / mods.enemySpeedMult)),
    radius,
    lastHitTick: -999,
    poisonDps: 0,
    poisonTicks: 0,
    chillTicks: 0,
    telegraphCooldown: 26,
  };

  world.enemies.push(boss);
  world.floorData.bossSpawned = true;
  pushLog(state, 'boss', `Floor ${state.floor} Boss awakened: ${name}!`);
}

export function createSimWorld(state: GameState, rng = Math.random): SimWorld {
  const stats = computeHeroStats(state);
  const mods = getRiftModMultipliers(state.activeRiftMods);
  const floorData = generateFloorLayout(state.floor, mods.packSizeMult);

  const hero: HeroEntity = {
    x: 0,
    z: 8.2,
    prevX: 0,
    prevZ: 8.2,
    facing: Math.PI,
    hp: stats.maxHp,
    maxHp: stats.maxHp,
    barrier: 0,
    attackCooldown: 0,
    skillCooldowns: {
      health_potion: 0,
      whirlwind: 0,
      dash: 0,
      frost_nova: 0,
      chain_lightning: 0,
      battle_cry: 0,
      execute: 0,
    },
    uniqueIcds: {},
    buffs: {
      battleCryTicks: 0,
      hasteTicks: 0,
      invulnTicks: 0,
    },
    outOfCombatTicks: 0,
    lastHitTick: -999,
    lastAttackTick: -999,
    lastDashTick: -999,
    isMoving: false,
    targetEnemyId: null,
  };

  const world: SimWorld = {
    hero,
    enemies: [],
    projectiles: [],
    telegraphs: [],
    groundLoot: [],
    vfx: [],
    damageNumbers: [],
    floorData,
    floorXpAcc: 0,
    floorSalvageAcc: 0,
    floorRiftShardsAcc: 0,
    floorItemsAcc: 0,
  };

  // Spawn initial 3 enemy packs across the tabletop diorama
  spawnPack(state, world, -4.5, 2.5, 4, rng);
  spawnPack(state, world, 4.8, -0.5, 5, rng);
  spawnPack(state, world, -2.0, -4.5, 4, rng);

  return world;
}

function resetFloorOnRespawn(state: GameState, world: SimWorld, rng: () => number) {
  Object.assign(world, createSimWorld(state, rng));
}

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

function nextFloor(state: GameState) {
  return state.floorMode === 'farm' ? state.floor : state.floor + 1;
}

function recordDroppedItem(state: GameState, world: SimWorld, item: Item): void {
  const res = processDroppedItem(state, item);
  world.floorSalvageAcc += res.salvageGain;
  world.floorItemsAcc += 1;
  if (item.rarity === 'unique') {
    if (res.outcome === 'queued_overflow') {
      pushLog(
        state,
        'loot',
        `UNIQUE OVERFLOW: ${item.name} (${item.slot}) queued for claim (${state.uniqueClaimOverflow.length}/${UNIQUE_CLAIM_OVERFLOW_CAPACITY}).`,
      );
    } else if (res.outcome === 'lost') {
      pushLog(
        state,
        'system',
        `Unique Claim Overflow full (${UNIQUE_CLAIM_OVERFLOW_CAPACITY}/${UNIQUE_CLAIM_OVERFLOW_CAPACITY})! Lost ${item.name}.`,
      );
    } else {
      pushLog(state, 'loot', `UNIQUE DROP: ${item.name} (${item.slot})!`);
    }
  } else if (res.outcome === 'equipped') {
    pushLog(state, 'loot', `Auto-equipped ${item.name} (${item.rarity}).`);
  } else if (res.outcome === 'lost') {
    pushLog(
      state,
      'system',
      `Inventory full (${INVENTORY_CAPACITY}/${INVENTORY_CAPACITY})! Lost ${item.name}.`,
    );
  }
}

function collectGroundLoot(state: GameState, world: SimWorld): void {
  for (const drop of world.groundLoot) {
    if (!drop.collected) {
      drop.collected = true;
      recordDroppedItem(state, world, drop.item);
    }
  }
}

export function changeFloorMode(
  state: GameState,
  world: SimWorld,
  mode: FloorMode,
  farmFloor?: number,
): SimWorld {
  if (mode === 'push' && state.floorMode === 'push') return world;

  let target: number;
  if (mode === 'farm' && farmFloor !== undefined && isClearedFloor(state, farmFloor)) {
    target = farmFloor;
  } else if (mode === 'push') {
    target = state.maxFloorThisSeason;
  } else {
    return world;
  }

  if (mode === state.floorMode && target === state.floor) return world;
  state.floorMode = mode;
  if (target === state.floor) return world;

  collectGroundLoot(state, world);
  state.floor = target;
  // A manual switch starts a new encounter while keeping the cost of the unfinished attempt.
  const nextWorld = createSimWorld(state);
  const spawn = nextWorld.hero;
  nextWorld.hero = {
    ...world.hero,
    x: spawn.x,
    z: spawn.z,
    prevX: spawn.x,
    prevZ: spawn.z,
    facing: spawn.facing,
    hp: Math.min(world.hero.hp, spawn.maxHp),
    maxHp: spawn.maxHp,
    isMoving: false,
    targetEnemyId: null,
  };
  return nextWorld;
}

function advanceFloor(state: GameState, world: SimWorld, rng: () => number) {
  const durationTicks = Math.max(10, state.tick - (state.floorStartedAtTick ?? state.tick));
  const durationSeconds = durationTicks * TICK_SECONDS;
  collectGroundLoot(state, world);
  recordClearedFloor(state);

  const modeClears = state.certifiedClears.filter(
    (clear) => (clear.mode ?? 'push') === state.floorMode,
  );
  if (modeClears.length >= 3)
    state.certifiedClears.splice(state.certifiedClears.indexOf(modeClears[0]), 1);
  state.certifiedClears.push({
    floor: state.floor,
    mode: state.floorMode,
    durationSeconds,
    deaths: state.floorDeaths,
    xpGained: world.floorXpAcc,
    salvageGained: world.floorSalvageAcc,
    riftShardsGained: world.floorRiftShardsAcc,
    itemsDropped: world.floorItemsAcc,
  });

  state.streak = Math.min(MAX_STREAK_STACKS, state.streak + 1);
  const clearedFloor = state.floor;
  state.floor = nextFloor(state);
  state.floorStartedAtTick = state.tick;
  state.floorDeaths = 0;
  state.maxFloorThisSeason = Math.max(state.maxFloorThisSeason, state.floor);
  state.highestFloorEver = Math.max(state.highestFloorEver, state.floor);

  pushLog(
    state,
    'clear',
    `Cleared Floor ${clearedFloor} in ${durationSeconds.toFixed(1)}s! Streak: +${state.streak * 5}% Drop Qty.`,
  );

  const nextWorld = createSimWorld(state, rng);
  // Preserve hero current HP ratio gently + small breather heal on floor advance
  nextWorld.hero.hp = Math.min(
    nextWorld.hero.maxHp,
    Math.max(nextWorld.hero.maxHp * 0.6, world.hero.hp + nextWorld.hero.maxHp * 0.25),
  );
  Object.assign(world, nextWorld);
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

export function getCertifiedClearRate(history: readonly FloorClearRecord[]) {
  if (history.length < 3) return null;
  const clears = history.slice(-3);
  const durationSeconds = clears.reduce((sum, clear) => sum + clear.durationSeconds, 0);
  // Each record represents one successful attempt and the preceding failed attempts.
  const failedAttempts = clears.reduce((sum, clear) => sum + (clear.deaths ?? 0), 0);
  const averageSeconds = Math.max(4, durationSeconds / clears.length);

  return {
    averageSeconds,
    floorsPerMin: 60 / averageSeconds,
    survivalRate: clears.length / (clears.length + failedAttempts),
  };
}

export function getOfflineClearHistory(state: GameState): readonly FloorClearRecord[] {
  return state.certifiedClears
    .filter((clear) =>
      state.floorMode === 'farm' ? clear.floor === state.floor : clear.mode !== 'farm',
    )
    .slice(-3);
}

export function computeOfflineProgress(
  state: GameState,
  elapsedSeconds: number,
  rng = Math.random,
): OfflineReport | null {
  const farming = state.floorMode === 'farm';
  const clears = getOfflineClearHistory(state);
  const rate = getCertifiedClearRate(clears);
  if (!rate || elapsedSeconds < 30) return null;

  // Cap offline catch-up at 12 hours (per spec: 1–12 hour idle runs).
  const cappedSeconds = Math.min(elapsedSeconds, 12 * 3600);
  const effectiveSeconds = cappedSeconds * rate.survivalRate;
  const floorsSimulated = Math.floor(effectiveSeconds / rate.averageSeconds);

  const avgXp = clears.reduce((sum, clear) => sum + clear.xpGained, 0) / clears.length;
  const avgSalvage = clears.reduce((sum, clear) => sum + clear.salvageGained, 0) / clears.length;
  const avgRift = clears.reduce((sum, clear) => sum + clear.riftShardsGained, 0) / clears.length;

  const xpGained = Math.round(avgXp * floorsSimulated);
  const baseSalvage = Math.round(avgSalvage * floorsSimulated);
  const riftShardsGained = Math.round(avgRift * floorsSimulated);

  state.xp += xpGained;
  while (state.xp >= state.xpToNext) {
    state.xp -= state.xpToNext;
    state.level += 1;
    state.xpToNext = xpRequiredForLevel(state.level);
  }
  state.salvageShards += baseSalvage;
  state.riftShards += riftShardsGained;

  // Simulate sample drops through the player's Loot Filter
  const stats = computeHeroStats(state);
  const deathlessFloors = Math.floor(cappedSeconds / rate.averageSeconds);
  const deathlessDrops = Math.min(60, Math.max(3, Math.round(deathlessFloors * 0.8)));
  const sampleDrops = floorsSimulated > 0 ? Math.floor(deathlessDrops * rate.survivalRate) : 0;
  let itemsKept = 0;
  let itemsSalvaged = 0;
  let uniquesQueued = 0;
  let itemsLost = 0;
  let extraSalvage = 0;

  for (let i = 0; i < sampleDrops; i++) {
    const item = generateItem(state.floor, stats.magicFind, { rng });
    const res = processDroppedItem(state, item);
    if (res.outcome === 'salvaged') {
      itemsSalvaged += 1;
      extraSalvage += res.salvageGain;
    } else if (res.outcome === 'kept' || res.outcome === 'equipped') {
      itemsKept += 1;
      extraSalvage += res.salvageGain;
    } else if (res.outcome === 'queued_overflow') {
      uniquesQueued += 1;
    } else if (res.outcome === 'lost') {
      itemsLost += 1;
    }
  }

  let floorsAdvanced = 0;
  if (!farming) {
    // Repeated farming drives rewards. Pushing harder floors costs progressively more time.
    const certifiedFloor = Math.max(...clears.map((clear) => clear.floor));
    const certifiedHp = monsterHpForFloor(certifiedFloor);
    // Require new live evidence before extrapolating more than three unobserved clears.
    const highestProjectedClear = certifiedFloor + 3;
    let remainingSeconds = effectiveSeconds;
    while (
      floorsAdvanced < floorsSimulated &&
      state.floor + floorsAdvanced <= highestProjectedClear
    ) {
      const nextFloorHp = monsterHpForFloor(state.floor + floorsAdvanced);
      const clearSeconds = rate.averageSeconds * Math.max(1, nextFloorHp / certifiedHp);
      if (!Number.isFinite(clearSeconds) || clearSeconds > remainingSeconds) break;
      remainingSeconds -= clearSeconds;
      floorsAdvanced += 1;
    }
    if (floorsAdvanced > 0) {
      state.floor += floorsAdvanced;
      state.maxFloorThisSeason = Math.max(state.maxFloorThisSeason, state.floor);
      state.highestFloorEver = Math.max(state.highestFloorEver, state.floor);
      state.floorStartedAtTick = null;
      state.floorDeaths = 0;
    }
  }
  if (floorsSimulated > 0) {
    state.streak =
      farming && rate.survivalRate === 1
        ? Math.min(MAX_STREAK_STACKS, state.streak + floorsSimulated)
        : Math.floor(state.streak * rate.survivalRate);
  }

  return {
    elapsedSeconds: cappedSeconds,
    certifiedFloorsPerMin: rate.floorsPerMin,
    certifiedSurvivalRate: rate.survivalRate,
    floorsSimulated,
    floorsAdvanced,
    xpGained,
    salvageShardsGained: baseSalvage + extraSalvage,
    riftShardsGained,
    itemsKept,
    itemsSalvaged,
    uniquesQueued,
    itemsLost,
  };
}

export function triggerPrestige(
  state: GameState,
  nextClass: HeroClassId,
): { paragonGained: number } {
  if (state.maxFloorThisSeason < PRESTIGE_UNLOCK_FLOOR) {
    return { paragonGained: 0 };
  }

  const paragonGained = computeParagonYield(state.maxFloorThisSeason);
  state.paragonPoints += paragonGained;
  state.totalParagonEarned += paragonGained;
  state.season += 1;
  state.heroClass = nextClass;

  // Reset seasonal progress
  state.level = 1;
  state.xp = 0;
  state.xpToNext = xpRequiredForLevel(1);
  state.floor = 1;
  state.floorMode = 'push';
  state.clearedFloorRanges = [];
  state.maxFloorThisSeason = 1;
  state.streak = 0;
  state.activeRiftMods = [];
  state.certifiedClears = [];
  state.floorStartedAtTick = null;
  state.floorDeaths = 0;
  state.inventory = [];
  state.uniqueClaimOverflow = [];

  // Seed Capital Paragon passive
  const seedRank = state.paragonRanks.starting_shards ?? 0;
  state.salvageShards = 15 + seedRank * 80;
  state.riftShards = 25 + seedRank * 60;

  // Fresh starter equipment + Heirloom carry-over (level requirement removed!)
  const starterWeapon = generateItem(1, 0, { forcedRarity: 'magic', forcedSlot: 'weapon' });
  const starterChest = generateItem(1, 0, { forcedRarity: 'common', forcedSlot: 'chest' });
  state.equipment = {
    weapon: starterWeapon,
    helm: null,
    chest: starterChest,
    gloves: null,
    boots: null,
    ring: null,
  };

  if (state.heirloomItem) {
    const heirloomCopy = {
      ...state.heirloomItem,
      requiredLevel: 1,
      isHeirloom: true,
    };
    state.equipment[heirloomCopy.slot] = heirloomCopy;
  }

  pushLog(
    state,
    'system',
    `Season ${state.season} begun! Earned +${paragonGained} Paragon.${state.heirloomItem ? ` Heirloom "${state.heirloomItem.name}" carried over!` : ''}`,
  );

  return { paragonGained };
}
