import {
  INVENTORY_CAPACITY,
  LOOT_FILTER_UNLOCK_COSTS,
  RARITY_META,
  RARITY_ORDER,
  UNIQUE_CLAIM_OVERFLOW_CAPACITY,
} from './data';
import { evaluateLootFilter, getSalvageValue, type FilterDecision } from './loot';
import type { GameState, Item, LootFilterConfig, Rarity } from './types';

export const AUTO_SALVAGE_BAG_PRESSURE_THRESHOLD = 18;

export const AUTO_SALVAGE_RARITIES = ['common', 'magic', 'rare', 'epic'] as const;
export type AutoSalvageRarity = (typeof AUTO_SALVAGE_RARITIES)[number];
export type AutoSalvageRarities = GameState['lootFilter']['autoSalvageRarities'];

export type AutoSalvagePromptReason = 'unlock_ready' | 'bag_pressure' | 'both' | null;

export interface AutoSalvageGuidanceContext {
  reason: AutoSalvagePromptReason;
  shouldPrompt: boolean;
  tier1Unlocked: boolean;
  dismissed: boolean;
  tier1Cost: number;
  salvageShards: number;
  canAffordUnlock: boolean;
  shardsNeeded: number;
  bagCount: number;
  bagCapacity: number;
  bagIsFull: boolean;
  overflowCount: number;
  overflowCapacity: number;
  potentialBagSalvageShards: number;
}

export interface RarityPreviewRow {
  rarity: Rarity;
  label: string;
  action: 'salvage' | 'keep' | 'protected';
  baseSalvageValue: number;
  bagCount: number;
  bagSalvageCount: number;
  bagKeepCount: number;
  bagSalvageShards: number;
}

export interface PreviewItemEntry {
  item: Item;
  action: FilterDecision['action'];
  reason: string;
  salvageValue: number;
  protectedReason?: 'unique' | 'heirloom' | 'tier2_rule' | 'tier3_equip';
}

export interface AutoSalvagePreview {
  candidateRarities: AutoSalvageRarities;
  rarityRows: RarityPreviewRow[];
  salvagedItems: PreviewItemEntry[];
  keptItems: PreviewItemEntry[];
  totalBagItems: number;
  salvageCount: number;
  keptCount: number;
  autoEquipCount: number;
  estimatedShards: number;
  protectedUniqueCount: number;
}

export function isValidAutoSalvageRarities(value: unknown): value is AutoSalvageRarities {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return AUTO_SALVAGE_RARITIES.every((rarity) => typeof candidate[rarity] === 'boolean');
}

export function normalizeAutoSalvageRarities(
  rarities: Partial<AutoSalvageRarities> | undefined,
  fallback: AutoSalvageRarities,
): AutoSalvageRarities {
  return {
    common: rarities?.common ?? fallback.common,
    magic: rarities?.magic ?? fallback.magic,
    rare: rarities?.rare ?? fallback.rare,
    epic: rarities?.epic ?? fallback.epic,
  };
}

export function getAutoSalvagePromptReason(state: GameState): AutoSalvagePromptReason {
  if (state.lootFilter.tier1Unlocked || state.autoSalvageGuidanceDismissed) {
    return null;
  }

  const unlockReady = state.salvageShards >= LOOT_FILTER_UNLOCK_COSTS.tier1;
  const bagPressure =
    state.inventory.length >= AUTO_SALVAGE_BAG_PRESSURE_THRESHOLD ||
    state.uniqueClaimOverflow.length > 0;

  if (unlockReady && bagPressure) return 'both';
  if (unlockReady) return 'unlock_ready';
  if (bagPressure) return 'bag_pressure';
  return null;
}

export function getAutoSalvageGuidanceContext(state: GameState): AutoSalvageGuidanceContext {
  const reason = getAutoSalvagePromptReason(state);
  const tier1Cost = LOOT_FILTER_UNLOCK_COSTS.tier1;
  const potentialBagSalvageShards = state.inventory.reduce((sum, item) => {
    if (item.rarity === 'unique' || item.isHeirloom) return sum;
    return sum + getSalvageValue(item);
  }, 0);

  return {
    reason,
    shouldPrompt: reason !== null,
    tier1Unlocked: state.lootFilter.tier1Unlocked,
    dismissed: Boolean(state.autoSalvageGuidanceDismissed),
    tier1Cost,
    salvageShards: state.salvageShards,
    canAffordUnlock: state.salvageShards >= tier1Cost,
    shardsNeeded: Math.max(0, tier1Cost - state.salvageShards),
    bagCount: state.inventory.length,
    bagCapacity: INVENTORY_CAPACITY,
    bagIsFull: state.inventory.length >= INVENTORY_CAPACITY,
    overflowCount: state.uniqueClaimOverflow.length,
    overflowCapacity: UNIQUE_CLAIM_OVERFLOW_CAPACITY,
    potentialBagSalvageShards,
  };
}

export function previewAutoSalvageRules(
  state: GameState,
  candidateRarities?: Partial<AutoSalvageRarities>,
): AutoSalvagePreview {
  const normalized = normalizeAutoSalvageRarities(
    candidateRarities,
    state.lootFilter.autoSalvageRarities,
  );
  const previewFilter: LootFilterConfig = {
    ...state.lootFilter,
    tier1Unlocked: true,
    autoSalvageRarities: normalized,
  };

  const rowMap = new Map<Rarity, RarityPreviewRow>();
  for (const rarity of RARITY_ORDER) {
    rowMap.set(rarity, {
      rarity,
      label: RARITY_META[rarity].label,
      action:
        rarity === 'unique' ? 'protected' : normalized[rarity] ? 'salvage' : 'keep',
      baseSalvageValue: RARITY_META[rarity].salvageValue,
      bagCount: 0,
      bagSalvageCount: 0,
      bagKeepCount: 0,
      bagSalvageShards: 0,
    });
  }

  const salvagedItems: PreviewItemEntry[] = [];
  const keptItems: PreviewItemEntry[] = [];
  let estimatedShards = 0;
  let autoEquipCount = 0;
  let uniqueBagCount = 0;

  for (const item of state.inventory) {
    const row = rowMap.get(item.rarity)!;
    row.bagCount += 1;
    const salvageValue = getSalvageValue(item);

    if (item.rarity === 'unique') {
      uniqueBagCount += 1;
      row.bagKeepCount += 1;
      keptItems.push({
        item,
        action: 'keep',
        reason: 'Unique items always kept for manual build-crafting',
        salvageValue,
        protectedReason: 'unique',
      });
      continue;
    }

    if (item.isHeirloom) {
      row.bagKeepCount += 1;
      keptItems.push({
        item,
        action: 'keep',
        reason: 'Heirloom items are always protected',
        salvageValue,
        protectedReason: 'heirloom',
      });
      continue;
    }

    const decision = evaluateLootFilter(item, previewFilter, state.equipment, state.level);
    if (decision.action === 'salvage') {
      row.bagSalvageCount += 1;
      row.bagSalvageShards += salvageValue;
      estimatedShards += salvageValue;
      salvagedItems.push({
        item,
        action: 'salvage',
        reason: decision.reason,
        salvageValue,
      });
    } else {
      row.bagKeepCount += 1;
      if (decision.action === 'auto_equip') autoEquipCount += 1;
      keptItems.push({
        item,
        action: decision.action,
        reason: decision.reason,
        salvageValue,
        protectedReason:
          decision.action === 'auto_equip'
            ? 'tier3_equip'
            : decision.matchedRule
              ? 'tier2_rule'
              : undefined,
      });
    }
  }

  return {
    candidateRarities: normalized,
    rarityRows: RARITY_ORDER.map((rarity) => rowMap.get(rarity)!),
    salvagedItems,
    keptItems,
    totalBagItems: state.inventory.length,
    salvageCount: salvagedItems.length,
    keptCount: keptItems.length,
    autoEquipCount,
    estimatedShards,
    protectedUniqueCount: uniqueBagCount + state.uniqueClaimOverflow.length,
  };
}
