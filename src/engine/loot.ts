import {
  EQUIPMENT_SLOTS,
  INVENTORY_CAPACITY,
  RARITY_META,
  RARITY_ORDER,
  STAT_META,
  UNIQUE_CLAIM_OVERFLOW_CAPACITY,
  UNIQUE_TEMPLATES,
} from './data';
import { computeItemScore, getItemStatValue } from './stats';
import {
  Affix,
  EquipmentSlot,
  GameState,
  Item,
  LootFilterConfig,
  Rarity,
  StatFilterRule,
  StatKey,
} from './types';

let itemSeq = 1;
export function nextItemId(): string {
  return `itm_${Date.now().toString(36)}_${(itemSeq++).toString(36)}`;
}

const SLOT_BASE_NAMES: Record<EquipmentSlot, string[]> = {
  weapon: ['Runeblade', 'Warhammer', 'Rift Cleaver', 'Arcane Edge', 'Greatsword'],
  helm: ['Visor', 'Greathelm', 'Crown', 'Casque', 'Circlet'],
  chest: ['Cuirass', 'Breastplate', 'Aegis Mail', 'Brigandine', 'Carapace'],
  gloves: ['Gauntlets', 'Vambraces', 'Grips', 'Handguards', 'Claws'],
  boots: ['Greaves', 'Sabatons', 'Striders', 'Treads', 'Warboots'],
  ring: ['Signet', 'Band', 'Loop', 'Seal', 'Coil'],
};

const PREFIXES = [
  'Brutal',
  'Vicious',
  'Gilded',
  'Obsidian',
  'Astral',
  'Runic',
  'Sovereign',
  'Tempered',
  'Radiant',
  'Abyssal',
];

const SUFFIXES = [
  'of the Rift',
  'of Haste',
  'of Ruin',
  'of the Bastion',
  'of Fortune',
  'of Precision',
  'of Titans',
  'of Storms',
];

const SLOT_PRIMARY_STAT: Record<EquipmentSlot, StatKey> = {
  weapon: 'weaponDamage',
  helm: 'maxHp',
  chest: 'armor',
  gloves: 'attackSpeed',
  boots: 'moveSpeed',
  ring: 'critChance',
};

const GENERAL_AFFIX_POOL: StatKey[] = [
  'weaponDamage',
  'attackSpeed',
  'critChance',
  'critMult',
  'maxHp',
  'armor',
  'resistance',
  'moveSpeed',
  'magicFind',
];

const RARITY_MULT: Record<Rarity, number> = {
  common: 0.78,
  magic: 1.0,
  rare: 1.24,
  epic: 1.52,
  unique: 1.72,
};

function randRange(min: number, max: number, rng: () => number): number {
  return min + (max - min) * rng();
}

function pick<T>(arr: T[], rng: () => number): T {
  return arr[Math.floor(rng() * arr.length) % arr.length];
}

export function rollAffixValue(
  stat: StatKey,
  itemLevel: number,
  rarity: Rarity,
  rng = Math.random,
): number {
  const mult = RARITY_MULT[rarity];
  const poly = Math.pow(Math.max(1, itemLevel), 1.32);
  const jitter = randRange(0.82, 1.18, rng);

  switch (stat) {
    case 'weaponDamage':
      return Math.max(2, Math.round((4 + poly * 1.45) * mult * jitter));
    case 'maxHp':
      return Math.max(12, Math.round((24 + poly * 6.8) * mult * jitter));
    case 'armor':
      return Math.max(6, Math.round((12 + poly * 3.1) * mult * jitter));
    case 'attackSpeed':
      return Math.round(randRange(4, 14, rng) * mult * (1 + itemLevel * 0.008));
    case 'critChance':
      return Math.round(randRange(2, 7, rng) * mult * (1 + itemLevel * 0.006) * 10) / 10;
    case 'critMult':
      return Math.round(randRange(8, 26, rng) * mult * (1 + itemLevel * 0.009));
    case 'resistance':
      return Math.min(28, Math.round(randRange(3, 10, rng) * mult * (1 + itemLevel * 0.005)));
    case 'moveSpeed':
      return Math.min(35, Math.round(randRange(4, 13, rng) * mult * (1 + itemLevel * 0.005)));
    case 'magicFind':
      return Math.round(randRange(6, 22, rng) * mult * (1 + itemLevel * 0.01));
    case 'skillLevel':
      return itemLevel >= 30 && rng() < 0.35 ? 2 : 1;
  }
}

export function formatAffixLabel(stat: StatKey, value: number): string {
  const meta = STAT_META[stat];
  const sign = '+';
  return `${sign}${value}${meta.suffix} ${meta.label}`;
}

export function rollRarity(
  magicFind: number,
  uniqueWeightMult = 1,
  isBoss = false,
  rng = Math.random,
): Rarity {
  // Magic Find boosts rarity roll weight without inflating drop quantity
  const mfFactor = 1 + Math.max(0, magicFind) / 100;
  const wCommon = isBoss ? 0 : 100;
  const wMagic = (isBoss ? 25 : 70) * Math.pow(mfFactor, 0.35);
  const wRare = (isBoss ? 55 : 28) * Math.pow(mfFactor, 0.72);
  const wEpic = (isBoss ? 26 : 8) * Math.pow(mfFactor, 1.0);
  const wUnique = (isBoss ? 9 : 1.8) * Math.pow(mfFactor, 1.15) * uniqueWeightMult;

  const total = wCommon + wMagic + wRare + wEpic + wUnique;
  let r = rng() * total;
  if ((r -= wCommon) < 0) return 'common';
  if ((r -= wMagic) < 0) return 'magic';
  if ((r -= wRare) < 0) return 'rare';
  if ((r -= wEpic) < 0) return 'epic';
  return 'unique';
}

export function generateItem(
  floor: number,
  magicFind: number,
  options?: {
    forcedRarity?: Rarity;
    forcedSlot?: EquipmentSlot;
    uniqueWeightMult?: number;
    isBoss?: boolean;
    rng?: () => number;
    lockedAffix?: Affix;
  },
): Item {
  const rng = options?.rng ?? Math.random;
  const rarity =
    options?.forcedRarity ??
    rollRarity(magicFind, options?.uniqueWeightMult ?? 1, options?.isBoss ?? false, rng);
  const itemLevel = Math.max(1, floor);
  const requiredLevel = Math.max(1, Math.floor(floor * 0.75));

  if (rarity === 'unique') {
    const candidates = options?.forcedSlot
      ? UNIQUE_TEMPLATES.filter((u) => u.slot === options.forcedSlot)
      : UNIQUE_TEMPLATES;
    const tpl = pick(candidates.length > 0 ? candidates : UNIQUE_TEMPLATES, rng);
    const affixes: Affix[] = tpl.fixedStats.map((stat) => {
      const value = rollAffixValue(stat, itemLevel, 'unique', rng);
      return { stat, value, label: formatAffixLabel(stat, value) };
    });
    // Add 1 bonus random affix
    const extraStat = pick(
      GENERAL_AFFIX_POOL.filter((s) => !tpl.fixedStats.includes(s)),
      rng,
    );
    const extraVal = rollAffixValue(extraStat, itemLevel, 'unique', rng);
    affixes.push({
      stat: extraStat,
      value: extraVal,
      label: formatAffixLabel(extraStat, extraVal),
    });

    return {
      id: nextItemId(),
      name: tpl.name,
      slot: tpl.slot,
      rarity: 'unique',
      itemLevel,
      requiredLevel,
      affixes,
      uniqueEffect: tpl.effect,
      uniqueDescription: tpl.description,
    };
  }

  const slot = options?.forcedSlot ?? pick(EQUIPMENT_SLOTS, rng).id;
  const affixCounts: Record<Exclude<Rarity, 'unique'>, [number, number]> = {
    common: [1, 1],
    magic: [1, 2],
    rare: [3, 4],
    epic: [4, 5],
  };
  const [minA, maxA] = affixCounts[rarity];
  const count = minA === maxA ? minA : Math.floor(randRange(minA, maxA + 0.999, rng));

  const lockedAffix = options?.lockedAffix;
  const primaryStat = SLOT_PRIMARY_STAT[slot];
  const chosenStats: StatKey[] = [primaryStat];
  if (lockedAffix && lockedAffix.stat !== primaryStat) {
    chosenStats.push(lockedAffix.stat);
  }
  const pool = GENERAL_AFFIX_POOL.filter((stat) => !chosenStats.includes(stat));
  if (rarity === 'epic' && rng() < 0.45 && lockedAffix?.stat !== 'skillLevel') {
    pool.push('skillLevel');
  }

  while (chosenStats.length < count && pool.length > 0) {
    const idx = Math.floor(rng() * pool.length);
    chosenStats.push(pool.splice(idx, 1)[0]);
  }

  const affixes: Affix[] = chosenStats.map((stat) => {
    if (lockedAffix?.stat === stat) return { ...lockedAffix };
    const value = rollAffixValue(stat, itemLevel, rarity, rng);
    return { stat, value, label: formatAffixLabel(stat, value) };
  });

  const baseName = pick(SLOT_BASE_NAMES[slot], rng);
  let name = baseName;
  if (rarity === 'magic') name = `${pick(PREFIXES, rng)} ${baseName}`;
  else if (rarity === 'rare' || rarity === 'epic') {
    name = `${pick(PREFIXES, rng)} ${baseName} ${pick(SUFFIXES, rng)}`;
  }

  return {
    id: nextItemId(),
    name,
    slot,
    rarity,
    itemLevel,
    requiredLevel,
    affixes,
  };
}

export function getSalvageValue(item: Item): number {
  const base = RARITY_META[item.rarity].salvageValue;
  return Math.round(base * (1 + item.itemLevel * 0.08));
}

export function rarityIndex(r: Rarity): number {
  return RARITY_ORDER.indexOf(r);
}

export function hasValidTier2RuleOptions({ slot, operator }: Partial<StatFilterRule>): boolean {
  return (
    (slot == null || EQUIPMENT_SLOTS.some(({ id }) => id === slot)) &&
    (operator === undefined || operator === 'and' || operator === 'or')
  );
}

export type FilterDecision =
  | { action: 'auto_equip'; reason: string }
  | { action: 'keep'; reason: string; matchedRule?: { id: string; number: number } }
  | { action: 'salvage'; reason: string };

export function evaluateLootFilter(
  item: Item,
  filter: LootFilterConfig,
  equipment: GameState['equipment'],
  heroLevel: number,
): FilterDecision {
  // Unique items are ALWAYS kept manually and NEVER auto-equipped or auto-salvaged
  if (item.rarity === 'unique') {
    return { action: 'keep', reason: 'Unique items always kept for manual build-crafting' };
  }

  // Tier 3: Auto-equip scoring via user-defined stat weights
  if (filter.tier3Unlocked && filter.tier3AutoEquipEnabled && heroLevel >= item.requiredLevel) {
    const equipped = equipment[item.slot];
    // Never replace a Unique or Heirloom automatically!
    if (!equipped || (equipped.rarity !== 'unique' && !equipped.isHeirloom)) {
      const newScore = computeItemScore(item, filter.weights);
      const curScore = equipped ? computeItemScore(equipped, filter.weights) : -1;
      if (newScore > curScore) {
        return {
          action: 'auto_equip',
          reason: `Score ${newScore} > ${curScore < 0 ? 'Empty' : curScore}`,
        };
      }
    }
  }

  // Tier 2: Stat-based keep exceptions
  if (filter.tier2Unlocked) {
    for (const [index, rule] of filter.tier2Rules.entries()) {
      if (rarityIndex(item.rarity) < rarityIndex(rule.minRarity)) continue;
      if (rule.slot != null && item.slot !== rule.slot) continue;

      const pass1 = getItemStatValue(item, rule.stat1) >= rule.minVal1;
      const operator = rule.operator ?? 'and';
      if (rule.useSecondStat) {
        const pass2 = getItemStatValue(item, rule.stat2) >= rule.minVal2;
        const passes = operator === 'or' ? pass1 || pass2 : pass1 && pass2;
        if (!passes) continue;
      } else if (!pass1) {
        continue;
      }

      const number = index + 1;
      const firstClause = `${STAT_META[rule.stat1].short} ≥ ${rule.minVal1}`;
      const clauses = rule.useSecondStat
        ? `${firstClause} ${operator.toUpperCase()} ${STAT_META[rule.stat2].short} ≥ ${rule.minVal2}`
        : firstClause;
      return {
        action: 'keep',
        reason: `Matched Tier 2 rule ${number} (${clauses})`,
        matchedRule: { id: rule.id, number },
      };
    }
  }

  // Tier 1: Auto-salvage by rarity
  if (filter.tier1Unlocked) {
    if (
      (item.rarity === 'common' && filter.autoSalvageRarities.common) ||
      (item.rarity === 'magic' && filter.autoSalvageRarities.magic) ||
      (item.rarity === 'rare' && filter.autoSalvageRarities.rare) ||
      (item.rarity === 'epic' && filter.autoSalvageRarities.epic)
    ) {
      return { action: 'salvage', reason: `Tier 1 auto-salvage (${item.rarity})` };
    }
  }

  return { action: 'keep', reason: 'Passed loot filter' };
}

export function processDroppedItem(
  state: GameState,
  item: Item,
): { outcome: 'equipped' | 'kept' | 'queued_overflow' | 'salvaged' | 'lost'; salvageGain: number } {
  const decision = evaluateLootFilter(item, state.lootFilter, state.equipment, state.level);

  if (decision.action === 'salvage') {
    const gain = getSalvageValue(item);
    state.salvageShards += gain;
    state.totalItemsSalvaged += 1;
    return { outcome: 'salvaged', salvageGain: gain };
  }

  if (decision.action === 'auto_equip') {
    const previous = state.equipment[item.slot];
    state.equipment[item.slot] = item;
    if (previous) {
      // Salvage replaced item automatically if inventory full or Tier 1 would salvage it
      const prevDecision = evaluateLootFilter(
        previous,
        state.lootFilter,
        state.equipment,
        state.level,
      );
      if (prevDecision.action === 'salvage' || state.inventory.length >= INVENTORY_CAPACITY) {
        const gain = getSalvageValue(previous);
        state.salvageShards += gain;
        state.totalItemsSalvaged += 1;
        return { outcome: 'equipped', salvageGain: gain };
      } else {
        state.inventory.push(previous);
      }
    }
    return { outcome: 'equipped', salvageGain: 0 };
  }

  // Keep in inventory (30 slots max; Uniques overflow into bounded claim queue, others lost)
  if (state.inventory.length >= INVENTORY_CAPACITY) {
    if (item.rarity === 'unique') {
      if (state.uniqueClaimOverflow.length < UNIQUE_CLAIM_OVERFLOW_CAPACITY) {
        state.uniqueClaimOverflow.push(item);
        return { outcome: 'queued_overflow', salvageGain: 0 };
      }
      return { outcome: 'lost', salvageGain: 0 };
    }
    return { outcome: 'lost', salvageGain: 0 };
  }
  state.inventory.push(item);
  return { outcome: 'kept', salvageGain: 0 };
}

export function reforgeItem(item: Item, rng = Math.random, lockedAffix?: Affix): Item {
  const regenerated = generateItem(item.itemLevel, 0, {
    forcedRarity: item.rarity,
    forcedSlot: item.slot,
    rng,
    lockedAffix,
  });
  return {
    ...regenerated,
    id: item.id,
    isHeirloom: item.isHeirloom,
    requiredLevel: item.isHeirloom ? 1 : regenerated.requiredLevel,
  };
}

export function upgradeItemRarity(item: Item, rng = Math.random): Item {
  const nextRarity: Rarity =
    item.rarity === 'magic' ? 'rare' : item.rarity === 'rare' ? 'epic' : item.rarity;
  const regenerated = generateItem(item.itemLevel, 0, {
    forcedRarity: nextRarity,
    forcedSlot: item.slot,
    rng,
  });
  return {
    ...regenerated,
    id: item.id,
    isHeirloom: item.isHeirloom,
    requiredLevel: item.isHeirloom ? 1 : regenerated.requiredLevel,
  };
}
