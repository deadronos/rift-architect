import { HERO_RADIUS } from '../navigation';
import type {
  AoETelegraph,
  CombatLogEntry,
  DungeonFloor,
  EnemyEntity,
  GameState,
  GroundLoot,
  HeroEntity,
  ProjectileEntity,
  SkillVfx,
  Vec2,
} from '../types';

let entitySeq = 1;
export function nextEntityId(prefix: string): string {
  return `${prefix}_${(entitySeq++).toString(36)}`;
}

export const MAX_DAMAGE_NUMBERS = 48;
export const DAMAGE_NUMBER_HISTORY_TICKS = 8;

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

export function dist(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(bx - ax, bz - az);
}

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export const PROJECTILE_RADIUS = 0.35;

export function livingBodies(world: SimWorld, mover: HeroEntity | EnemyEntity | null = null) {
  const bodies = world.enemies.filter((enemy) => enemy.hp > 0 && enemy !== mover);
  const { x, z } = world.hero;
  return mover === world.hero ? bodies : [...bodies, { x, z, radius: HERO_RADIUS }];
}

export function applyMovement(entity: HeroEntity | EnemyEntity, position: Vec2): boolean {
  const dx = position.x - entity.x;
  const dz = position.z - entity.z;
  if (dx === 0 && dz === 0) return false;
  entity.x = position.x;
  entity.z = position.z;
  entity.facing = Math.atan2(dx, dz);
  return true;
}
