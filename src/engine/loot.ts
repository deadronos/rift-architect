import type { Random } from './random';
import {
  EQUIPMENT_SLOTS,
  INVENTORY_CAPACITY,
  RARITY_META,
  RARITY_ORDER,
  STAT_META,
  UNIQUE_CLAIM_OVERFLOW_CAPACITY,
  UNIQUE_TEMPLATES,
} from './data';
import { rememberLootDrop } from './lootHistory';
import { computeItemScore, getItemStatValue } from './stats';
import {
  Affix,
  EquipmentSlot,
  GameState,
  Item,
  LootDropOutcome,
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
  rng: Random,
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
  rng: Random,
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
  options: {
    forcedRarity?: Rarity;
    forcedSlot?: EquipmentSlot;
    uniqueWeightMult?: number;
    isBoss?: boolean;
    rng: Random;
    id?: string;
    lockedAffix?: Affix;
  },
): Item {
  const { rng } = options;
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
      id: options.id ?? nextItemId(),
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
    id: options.id ?? nextItemId(),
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

interface FilterDecisionDetails {
  reason: string;
  overridden?: string[];
}

export type FilterDecision = FilterDecisionDetails &
  (
    | { action: 'auto_equip' }
    | { action: 'keep'; matchedRule?: { id: string; number: number } }
    | { action: 'salvage' }
  );

function getTier2Keep(
  item: Item,
  filter: LootFilterConfig,
): (FilterDecision & { action: 'keep' }) | undefined {
  if (!filter.tier2Unlocked) return;
  for (const [index, rule] of filter.tier2Rules.entries()) {
    // Older imports may carry obsolete stat names. Ignore those rules rather
    // than failing a pickup while constructing the reason shown in preview.
    if (
      !Object.hasOwn(STAT_META, rule.stat1) ||
      (rule.useSecondStat && !Object.hasOwn(STAT_META, rule.stat2))
    )
      continue;
    if (rarityIndex(item.rarity) < rarityIndex(rule.minRarity)) continue;
    if (rule.slot != null && item.slot !== rule.slot) continue;

    const pass1 = getItemStatValue(item, rule.stat1) >= rule.minVal1;
    const operator = rule.operator ?? 'and';
    if (rule.useSecondStat) {
      const pass2 = getItemStatValue(item, rule.stat2) >= rule.minVal2;
      if (!(operator === 'or' ? pass1 || pass2 : pass1 && pass2)) continue;
    } else if (!pass1) continue;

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

export function evaluateLootFilter(
  item: Item,
  filter: LootFilterConfig,
  equipment: GameState['equipment'],
  heroLevel: number,
): FilterDecision {
  if (item.rarity === 'unique') {
    return { action: 'keep', reason: 'Unique items always kept for manual build-crafting' };
  }

  const tier2 = getTier2Keep(item, filter);
  const tier1 =
    filter.tier1Unlocked &&
    Object.hasOwn(filter.autoSalvageRarities, item.rarity) &&
    filter.autoSalvageRarities[item.rarity]
      ? `Tier 1 auto-salvage (${item.rarity})`
      : undefined;

  // Preserve the actual priority: an eligible upgrade is equipped before keep rules.
  if (filter.tier3Unlocked && filter.tier3AutoEquipEnabled && heroLevel >= item.requiredLevel) {
    const equipped = equipment[item.slot];
    if (!equipped || (equipped.rarity !== 'unique' && !equipped.isHeirloom)) {
      const newScore = computeItemScore(item, filter.weights);
      const curScore = equipped ? computeItemScore(equipped, filter.weights) : -1;
      if (newScore > curScore) {
        const overridden = [tier2?.reason, tier1].filter((reason) => reason !== undefined);
        return {
          action: 'auto_equip',
          reason: `Score ${newScore} > ${curScore < 0 ? 'Empty' : curScore}`,
          ...(overridden.length > 0 && { overridden }),
        };
      }
    }
  }

  if (tier2) return tier1 ? { ...tier2, overridden: [tier1] } : tier2;
  if (tier1) return { action: 'salvage', reason: tier1 };
  return { action: 'keep', reason: 'Passed loot filter' };
}

interface LootPickupResult {
  outcome: LootDropOutcome;
  salvageGain: number;
}

interface LootPickupPlan extends LootPickupResult {
  decision: FilterDecision;
  capacityReason?: string;
  displaced?: {
    item: Item;
    action: 'keep' | 'salvage';
    reason: string;
    overridden?: string[];
  };
}

type DropContext = Pick<
  GameState,
  'lootFilter' | 'equipment' | 'level' | 'inventory' | 'uniqueClaimOverflow'
>;

// The preview and real commit use exactly the same decisions, including capacity
// and the treatment of the replaced item. A plan alone changes no game state.
export function planLootPickup(state: DropContext, item: Item): LootPickupPlan {
  const decision = evaluateLootFilter(item, state.lootFilter, state.equipment, state.level);
  const full = state.inventory.length >= INVENTORY_CAPACITY;

  if (decision.action === 'salvage') {
    return { decision, outcome: 'salvaged', salvageGain: getSalvageValue(item) };
  }

  if (decision.action === 'auto_equip') {
    const previous = state.equipment[item.slot];
    if (!previous) return { decision, outcome: 'equipped', salvageGain: 0 };

    // Score against the replacement, just as a live equip would. The displaced
    // item can match a keep rule, but still salvages if the bag is full.
    const recheck = evaluateLootFilter(
      previous,
      state.lootFilter,
      { ...state.equipment, [item.slot]: item },
      state.level,
    );
    const salvaged = recheck.action === 'salvage' || full;
    const displaced: NonNullable<LootPickupPlan['displaced']> = {
      item: previous,
      action: salvaged ? 'salvage' : 'keep',
      reason:
        full && recheck.action !== 'salvage' ? 'No space for the displaced item' : recheck.reason,
      overridden:
        full && recheck.action === 'keep' && recheck.matchedRule
          ? [recheck.reason, ...(recheck.overridden ?? [])]
          : recheck.overridden,
    };
    return {
      decision,
      outcome: 'equipped',
      salvageGain: salvaged ? getSalvageValue(previous) : 0,
      displaced,
    };
  }

  if (!full) return { decision, outcome: 'kept', salvageGain: 0 };
  if (
    item.rarity === 'unique' &&
    state.uniqueClaimOverflow.length < UNIQUE_CLAIM_OVERFLOW_CAPACITY
  ) {
    return {
      decision,
      outcome: 'queued_overflow',
      salvageGain: 0,
      capacityReason: 'Bag full; claim it from Unique Overflow',
    };
  }
  return {
    decision,
    outcome: 'lost',
    salvageGain: 0,
    capacityReason:
      item.rarity === 'unique' ? 'Bag and Unique Overflow both full' : 'No space in bag',
  };
}

export function processDroppedItem(state: GameState, item: Item): LootPickupResult {
  const { outcome, salvageGain, displaced } = planLootPickup(state, item);
  if (outcome === 'equipped') {
    state.equipment[item.slot] = item;
    if (displaced?.action === 'keep') state.inventory.push(displaced.item);
  } else if (outcome === 'kept') {
    state.inventory.push(item);
  } else if (outcome === 'queued_overflow') {
    state.uniqueClaimOverflow.push(item);
  } else if (outcome === 'lost') {
    state.totalItemsLost = Math.min(Number.MAX_SAFE_INTEGER, state.totalItemsLost + 1);
  }
  if (outcome === 'salvaged' || displaced?.action === 'salvage') {
    state.totalItemsSalvaged += 1;
    state.salvageShards += salvageGain;
  }
  rememberLootDrop(state, item, outcome);
  return { outcome, salvageGain };
}

export function reforgeItem(item: Item, rng: Random, lockedAffix?: Affix): Item {
  const regenerated = generateItem(item.itemLevel, 0, {
    forcedRarity: item.rarity,
    forcedSlot: item.slot,
    rng,
    id: item.id,
    lockedAffix,
  });
  return {
    ...regenerated,
    id: item.id,
    isHeirloom: item.isHeirloom,
    requiredLevel: item.isHeirloom ? 1 : regenerated.requiredLevel,
  };
}

export function upgradeItemRarity(item: Item, rng: Random): Item {
  const nextRarity: Rarity =
    item.rarity === 'magic' ? 'rare' : item.rarity === 'rare' ? 'epic' : item.rarity;
  const regenerated = generateItem(item.itemLevel, 0, {
    forcedRarity: nextRarity,
    forcedSlot: item.slot,
    rng,
    id: item.id,
  });
  return {
    ...regenerated,
    id: item.id,
    isHeirloom: item.isHeirloom,
    requiredLevel: item.isHeirloom ? 1 : regenerated.requiredLevel,
  };
}
