import type { SimWorld } from './simulation';
import type { GameState } from './types';

export interface FloorHudSnapshot {
  floorNumber: number;
  kills: number;
  killQuota: number;
  bossSpawned: boolean;
  bossDefeated: boolean;
  bossHp: number;
  bossMaxHp: number;
  bossName: string | null;
  heroHp: number;
  heroMaxHp: number;
  heroBarrier: number;
  enemyCount: number;
  activeBuffs: {
    battleCry: boolean;
    haste: boolean;
  };
}

export function buildHudSnapshot(world: SimWorld): FloorHudSnapshot {
  const boss = world.enemies.find((e) => e.kind === 'boss') ?? null;
  return {
    floorNumber: world.floorData.floorNumber,
    kills: world.floorData.kills,
    killQuota: world.floorData.killQuota,
    bossSpawned: world.floorData.bossSpawned,
    bossDefeated: world.floorData.bossDefeated,
    bossHp: boss ? Math.max(0, Math.round(boss.hp)) : 0,
    bossMaxHp: boss ? boss.maxHp : 0,
    bossName: boss ? boss.name : null,
    heroHp: Math.max(0, Math.round(world.hero.hp)),
    heroMaxHp: Math.round(world.hero.maxHp),
    heroBarrier: Math.round(world.hero.barrier),
    enemyCount: world.enemies.length,
    activeBuffs: {
      battleCry: world.hero.buffs.battleCryTicks > 0,
      haste: world.hero.buffs.hasteTicks > 0,
    },
  };
}

interface Position {
  x: number;
  z: number;
}

interface MovingPosition extends Position {
  prevX: number;
  prevZ: number;
}

export function buildRenderFrame(state: GameState, world: SimWorld, encounterRevision = 0) {
  function position({ x, z }: Position): Position {
    return { x, z };
  }

  function movingPosition({ x, z, prevX, prevZ }: MovingPosition): MovingPosition {
    return { x, z, prevX, prevZ };
  }

  const { floorData, hero } = world;
  return {
    tick: state.tick,
    encounterRevision,
    paused: state.paused,
    simSpeed: state.simSpeed,
    world: {
      floorData: {
        props: floorData.props,
        bossDefeated: floorData.bossDefeated,
        portalPos: floorData.portalPos,
      },
      hero: {
        ...movingPosition(hero),
        facing: hero.facing,
        isMoving: hero.isMoving,
        lastHitTick: hero.lastHitTick,
        lastAttackTick: hero.lastAttackTick,
        barrier: hero.barrier,
      },
      damageNumbers: state.ecoMode ? [] : world.damageNumbers.slice(),
      enemies: world.enemies.map((enemy) => ({
        ...movingPosition(enemy),
        facing: enemy.facing,
        kind: enemy.kind,
        hp: enemy.hp,
        maxHp: enemy.maxHp,
        lastHitTick: enemy.lastHitTick,
        chillTicks: enemy.chillTicks,
      })),
      projectiles: world.projectiles.map((projectile) => ({
        ...movingPosition(projectile),
        color: projectile.color,
      })),
      groundLoot: world.groundLoot.map((drop) => ({
        ...position(drop),
        collected: drop.collected,
        rarity: drop.rarity,
      })),
      telegraphs: world.telegraphs.map(({ x, z, color, radius, elapsedTicks, durationTicks }) => ({
        x,
        z,
        color,
        radius,
        elapsedTicks,
        durationTicks,
      })),
      vfx: world.vfx.map(({ x, z, kind, radius, ttlTicks, maxTicks }) => ({
        x,
        z,
        kind,
        radius,
        ttlTicks,
        maxTicks,
      })),
    },
  };
}

export type RenderFrame = ReturnType<typeof buildRenderFrame>;
