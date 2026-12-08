import {
  HERO_CLASSES,
  MAX_STREAK_STACKS,
  PARAGON_NODES,
  RIFT_MODIFIERS,
  type ParagonNodeDef,
} from './data';
import {
  AutoEquipWeights,
  GameState,
  HeroDerivedStats,
  HeroEntity,
  Item,
  ParagonNodeId,
  RiftModifierId,
  StatKey,
  UniqueEffectId,
} from './types';

export function computeArmorDR(armor: number, floor: number): number {
  const denom = Math.max(1, armor + 50 * Math.max(1, floor));
  return Math.max(0, Math.min(0.85, armor / denom));
}

export function computeParagonYield(maxFloor: number): number {
  if (maxFloor < 50) return 0;
  return Math.floor(Math.pow(Math.max(0, maxFloor - 40), 1.5));
}

export function getParagonNodeCost(nodeId: ParagonNodeId, currentRank: number): number {
  const def = PARAGON_NODES.find((n) => n.id === nodeId);
  if (!def) return 999999;
  return def.baseCost + currentRank * def.costStep;
}

export function hasParagonPrerequisite(
  node: ParagonNodeDef,
  ranks: GameState['paragonRanks'],
): boolean {
  const prerequisite = node.prerequisite;
  return !prerequisite || (ranks[prerequisite.nodeId] ?? 0) >= prerequisite.rank;
}

export function getParagonNodeStatus(
  node: ParagonNodeDef,
  state: Pick<GameState, 'paragonRanks' | 'paragonPoints'>,
): 'maxed' | 'locked' | 'unaffordable' | 'available' {
  const rank = state.paragonRanks[node.id] ?? 0;
  if (rank >= node.maxRank) return 'maxed';
  if (!hasParagonPrerequisite(node, state.paragonRanks)) return 'locked';
  return state.paragonPoints >= getParagonNodeCost(node.id, rank) ? 'available' : 'unaffordable';
}

type RuleCapState = { paragonRanks: Partial<GameState['paragonRanks']> };

export function getMaxGambitSlots(state: RuleCapState): number {
  return Math.min(6, 3 + (state.paragonRanks.extra_skill_slot ?? 0));
}

export function getMaxFilterRules(state: RuleCapState): number {
  return 2 + (state.paragonRanks.filter_logic_gate ?? 0) * 2;
}

export function getStreakDropQtyBonus(streak: number): number {
  return Math.min(MAX_STREAK_STACKS, Math.max(0, streak)) * 0.05; // 0..2.0 (+200%)
}

export function getRiftModMultipliers(activeMods: RiftModifierId[]) {
  let enemyDamageMult = 1;
  let enemyHpMult = 1;
  let enemySpeedMult = 1;
  let packSizeMult = 1;
  let heroMaxHpMult = 1;
  let shardDropMult = 1;
  let xpMult = 1;
  let uniqueWeightMult = 1;
  let dropQtyBonus = 0;
  let magicFindBonus = 0;

  for (const id of activeMods) {
    const mod = RIFT_MODIFIERS[id];
    if (!mod) continue;
    enemyDamageMult *= mod.enemyDamageMult;
    enemyHpMult *= mod.enemyHpMult;
    enemySpeedMult *= mod.enemySpeedMult;
    packSizeMult *= mod.packSizeMult;
    heroMaxHpMult *= mod.heroMaxHpMult;
    shardDropMult *= mod.shardDropMult;
    xpMult *= mod.xpMult;
    uniqueWeightMult *= mod.uniqueWeightMult;
    dropQtyBonus += mod.dropQtyBonus;
    magicFindBonus += mod.magicFindBonus;
  }

  return {
    enemyDamageMult,
    enemyHpMult,
    enemySpeedMult,
    packSizeMult,
    heroMaxHpMult,
    shardDropMult,
    xpMult,
    uniqueWeightMult,
    dropQtyBonus,
    magicFindBonus,
  };
}

export function getEquippedUniqueEffects(equipment: GameState['equipment']): Set<UniqueEffectId> {
  const effects = new Set<UniqueEffectId>();
  for (const item of Object.values(equipment)) {
    if (item?.uniqueEffect) {
      effects.add(item.uniqueEffect);
    }
  }
  return effects;
}

export function getItemStatValue(item: Item, stat: StatKey): number {
  let sum = 0;
  for (const affix of item.affixes) {
    if (affix.stat === stat) sum += affix.value;
  }
  return sum;
}

export function computeItemScore(item: Item, weights: AutoEquipWeights): number {
  let score = 0;
  for (const affix of item.affixes) {
    score += affix.value * (weights[affix.stat] ?? 0);
  }
  return Math.round(score * 10) / 10;
}

export function computeHeroStats(
  state: Pick<
    GameState,
    'heroClass' | 'level' | 'floor' | 'equipment' | 'paragonRanks' | 'activeRiftMods'
  >,
  heroBuffs?: HeroEntity['buffs'],
): HeroDerivedStats {
  const cls = HERO_CLASSES[state.heroClass];
  const lvl = Math.max(1, state.level);

  // Polynomial base growth with level
  let flatDamage = cls.baseDamage + (lvl - 1) * 4.5 + Math.pow(lvl - 1, 1.35) * 0.6;
  let maxHp = cls.baseHp + (lvl - 1) * 28 + Math.pow(lvl - 1, 1.25) * 3.5;
  let armor = cls.baseArmor + (lvl - 1) * 9;
  let attackSpeedPct = 0;
  let critChancePct = cls.baseCritChance * 100;
  let critMultPct = cls.baseCritMult * 100;
  let resistance = 5;
  let moveSpeedPct = 0;
  let magicFind = state.heroClass === 'arcanist' ? 20 : 0;
  let skillLevelBonus = 0;

  for (const item of Object.values(state.equipment)) {
    if (!item) continue;
    for (const affix of item.affixes) {
      switch (affix.stat) {
        case 'weaponDamage':
          flatDamage += affix.value;
          break;
        case 'attackSpeed':
          attackSpeedPct += affix.value;
          break;
        case 'critChance':
          critChancePct += affix.value;
          break;
        case 'critMult':
          critMultPct += affix.value;
          break;
        case 'maxHp':
          maxHp += affix.value;
          break;
        case 'armor':
          armor += affix.value;
          break;
        case 'resistance':
          resistance += affix.value;
          break;
        case 'moveSpeed':
          moveSpeedPct += affix.value;
          break;
        case 'magicFind':
          magicFind += affix.value;
          break;
        case 'skillLevel':
          skillLevelBonus += affix.value;
          break;
      }
    }
    if (item.uniqueEffect === 'kill_heal_mf') {
      magicFind += 50;
    }
  }

  // Paragon passives
  const dmgParagonMult = 1 + (state.paragonRanks.global_damage ?? 0) * 0.18;
  const ehpParagonMult = 1 + (state.paragonRanks.global_ehp ?? 0) * 0.18;
  const clearRank = state.paragonRanks.clear_speed ?? 0;
  const mfRank = state.paragonRanks.global_mf ?? 0;

  attackSpeedPct += clearRank * 6;
  moveSpeedPct += clearRank * 8;
  magicFind += mfRank * 25;

  // Active buffs
  const battleCryActive = (heroBuffs?.battleCryTicks ?? 0) > 0;
  const hasteActive = (heroBuffs?.hasteTicks ?? 0) > 0;
  if (hasteActive) attackSpeedPct += 40;

  // Rift modifiers
  const riftMods = getRiftModMultipliers(state.activeRiftMods);
  magicFind += riftMods.magicFindBonus;

  const weaponDamage = flatDamage * dmgParagonMult * (battleCryActive ? 1.3 : 1);
  const finalMaxHp = Math.max(20, Math.round(maxHp * ehpParagonMult * riftMods.heroMaxHpMult));
  const finalArmor = Math.round(armor * ehpParagonMult * (battleCryActive ? 1.3 : 1));
  const finalRes = Math.min(75, Math.max(0, resistance));
  const armorDR = computeArmorDR(finalArmor, state.floor);
  const ehp = Math.round(finalMaxHp / ((1 - armorDR) * (1 - finalRes / 100)));

  const attackSpeed = cls.baseAttackSpeed * (1 + attackSpeedPct / 100);
  const critChance = Math.min(0.95, Math.max(0.05, critChancePct / 100));
  const critMult = Math.max(1.25, critMultPct / 100);
  const effectiveCritFactor = 1 + critChance * (critMult - 1);
  const baseDps = weaponDamage * attackSpeed * effectiveCritFactor;

  const moveSpeed = Math.min(14, cls.baseMoveSpeed * (1 + moveSpeedPct / 100));

  return {
    maxHp: finalMaxHp,
    armor: finalArmor,
    armorDR,
    resistance: finalRes,
    ehp,
    weaponDamage,
    attackSpeed,
    critChance,
    critMult,
    baseDps,
    moveSpeed,
    magicFind: Math.round(magicFind),
    skillLevelBonus: Math.round(skillLevelBonus),
  };
}

export function xpRequiredForLevel(level: number): number {
  return Math.round(90 * Math.pow(1.26, Math.max(0, level - 1)));
}

function monsterGrowth(floor: number, earlyGrowth: number, midGrowth: number): number {
  const steps = Math.max(0, floor - 1);
  const earlySteps = Math.min(steps, 19);
  const midSteps = Math.min(steps - earlySteps, 30);
  const lateSteps = steps - earlySteps - midSteps;
  return earlyGrowth ** (earlySteps + lateSteps) * midGrowth ** midSteps;
}

export function monsterHpForFloor(floor: number): number {
  return Math.round(45 * monsterGrowth(floor, 1.18, 1.105));
}

export function monsterDamageForFloor(floor: number): number {
  return Math.round(8 * monsterGrowth(floor, 1.135, 1.065));
}
