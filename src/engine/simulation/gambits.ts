import { recordHealWindow } from '../deathRecap';
import { SKILLS } from '../data';
import { recordGambitFiredForGuidance } from '../firstRunGuidance';
import { HERO_RADIUS, sweepMove } from '../navigation';
import { getEquippedUniqueEffects } from '../stats';
import type { EnemyEntity, GameState, SkillId } from '../types';
import { dealDamageToEnemy, triggerChainLightning, triggerFrostNova } from './damage';
import { applyMovement, dist, livingBodies, nextEntityId, type SimWorld } from './world';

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

export function runGambits(
  state: GameState,
  world: SimWorld,
  nearest: EnemyEntity | null,
  rng: () => number,
): void {
  const { hero } = world;
  // Sample the potion condition even if cooldown or a higher-priority action blocks it.
  const potionConditionMet = state.gambits.some(
    (slot) =>
      slot.enabled &&
      slot.skillId === 'health_potion' &&
      evaluateCondition(slot.conditionId, world, nearest),
  );
  const preHealHp = hero.hp;
  const onCooldown = hero.skillCooldowns.health_potion > 0;
  let potionFired = false;
  for (const slot of state.gambits) {
    if (!slot.enabled) continue;
    if ((hero.skillCooldowns[slot.skillId] ?? 0) > 0) continue;
    if (evaluateCondition(slot.conditionId, world, nearest)) {
      const fired = executeSkill(slot.skillId, state, world, nearest, rng);
      if (fired) {
        potionFired = slot.skillId === 'health_potion';
        slot.lastTriggeredTick = state.tick;
        recordGambitFiredForGuidance(state, slot);
        break; // Execute highest-priority ready gambit this tick
      }
    }
  }
  if (potionConditionMet) {
    recordHealWindow(
      hero,
      state.tick,
      preHealHp,
      potionFired ? 'fired' : onCooldown ? 'cooldown' : 'higher_priority',
    );
  }
}
