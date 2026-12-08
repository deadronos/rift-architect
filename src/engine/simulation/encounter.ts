import { publishLootReceipt } from '../lootReceiptObserver';
import { gameRng } from '../random';
import {
  INVENTORY_CAPACITY,
  MAX_STREAK_STACKS,
  RIFT_MODIFIERS,
  TICK_SECONDS,
  UNIQUE_CLAIM_OVERFLOW_CAPACITY,
} from '../data';
import { markFirstBossDefeated } from '../firstRunGuidance';
import { isClearedFloor, recordClearedFloor } from '../floorProgress';
import { processDroppedItem } from '../loot';
import { recordFarmModeChosen } from '../pushFarmGuidance';
import { findSpawn } from '../navigation';
import {
  computeHeroStats,
  getRiftModMultipliers,
  monsterDamageForFloor,
  monsterHpForFloor,
} from '../stats';
import type {
  DungeonFloor,
  DungeonProp,
  EnemyEntity,
  EnemyKind,
  FloorMode,
  GameState,
  HeroEntity,
  Item,
} from '../types';
import { clamp, livingBodies, nextEntityId, pushLog, type SimWorld } from './world';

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

export function spawnPack(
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
      id: nextEntityId(state, 'mob'),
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

export function spawnFloorBoss(state: GameState, world: SimWorld) {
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
    id: nextEntityId(state, 'boss'),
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

export function createSimWorld(state: GameState, rng = gameRng(state)): SimWorld {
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

// Saves omit transient encounters. Rebuild them deterministically on startup
// without spending gameplay RNG draws or IDs before journal replay.
export function rebuildSimWorld(state: GameState): SimWorld {
  const reconstructionRng = gameRng({ rngState: (state.rngState ^ 0x72526674) >>> 0 });
  const world = createSimWorld({ ...state }, reconstructionRng);
  // Reconstructed mobs use a distinct namespace, so the next live spawn
  // cannot reuse an ID even though the persisted sequence was not advanced.
  for (const [index, enemy] of world.enemies.entries()) {
    enemy.id = `rebuilt_mob_${state.nextId.toString(36)}_${index.toString(36)}`;
  }
  return world;
}

export function resetFloorOnRespawn(state: GameState, world: SimWorld, rng: () => number) {
  Object.assign(world, createSimWorld(state, rng));
}

export function nextFloor(state: GameState) {
  return state.floorMode === 'farm' ? state.floor : state.floor + 1;
}

export function recordDroppedItem(state: GameState, world: SimWorld, item: Item): void {
  const res = processDroppedItem(state, item);
  publishLootReceipt(state, res.outcome);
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
  rng = gameRng(state),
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
  if (mode === 'farm') recordFarmModeChosen(state);
  if (target === state.floor) return world;

  collectGroundLoot(state, world);
  state.floor = target;
  // A manual switch starts a new encounter while keeping the cost of the unfinished attempt.
  const nextWorld = createSimWorld(state, rng);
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

export function advanceFloor(state: GameState, world: SimWorld, rng: () => number) {
  const durationTicks = Math.max(10, state.tick - (state.floorStartedAtTick ?? state.tick));
  const durationSeconds = durationTicks * TICK_SECONDS;
  collectGroundLoot(state, world);
  recordClearedFloor(state);
  markFirstBossDefeated(state);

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

  if (state.queuedRiftMods.length > 0) {
    const activated = state.queuedRiftMods.map((id) => RIFT_MODIFIERS[id].name);
    state.activeRiftMods.push(...state.queuedRiftMods);
    state.queuedRiftMods = [];
    pushLog(state, 'system', `Active Rift Mods: ${activated.join(', ')}.`);
  }

  const nextWorld = createSimWorld(state, rng);
  // Preserve hero current HP ratio gently + small breather heal on floor advance
  nextWorld.hero.hp = Math.min(
    nextWorld.hero.maxHp,
    Math.max(nextWorld.hero.maxHp * 0.6, world.hero.hp + nextWorld.hero.maxHp * 0.25),
  );
  Object.assign(world, nextWorld);
}
