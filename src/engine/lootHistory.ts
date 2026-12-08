import { EQUIPMENT_SLOTS, RARITY_ORDER, STAT_META } from './data';
import type { GameState, Item, LootDropOutcome, RecentLootDrop } from './types';

export const RECENT_LOOT_LIMIT = 30;

const LOOT_OUTCOMES: LootDropOutcome[] = [
  'equipped',
  'kept',
  'queued_overflow',
  'salvaged',
  'lost',
];

function snapshotItem(item: Item): Item {
  return {
    id: item.id,
    name: item.name,
    slot: item.slot,
    rarity: item.rarity,
    itemLevel: item.itemLevel,
    requiredLevel: item.requiredLevel,
    affixes: item.affixes.map(({ stat, value, label }) => ({ stat, value, label })),
  };
}

export function rememberLootDrop(state: GameState, item: Item, outcome: LootDropOutcome): void {
  state.recentLootDrops.unshift({ item: snapshotItem(item), outcome });
  if (state.recentLootDrops.length > RECENT_LOOT_LIMIT)
    state.recentLootDrops.length = RECENT_LOOT_LIMIT;
}

function isPreviewItem(item: Partial<Item> | null | undefined): item is Item {
  return Boolean(
    item &&
    typeof item.id === 'string' &&
    item.id.length <= 160 &&
    typeof item.name === 'string' &&
    item.name.length <= 160 &&
    EQUIPMENT_SLOTS.some(({ id }) => id === item.slot) &&
    item.rarity &&
    RARITY_ORDER.includes(item.rarity) &&
    Number.isFinite(item.itemLevel) &&
    Number.isFinite(item.requiredLevel) &&
    Array.isArray(item.affixes) &&
    item.affixes.length <= 10 &&
    item.affixes.every(
      (affix) =>
        affix &&
        Object.hasOwn(STAT_META, affix.stat) &&
        Number.isFinite(affix.value) &&
        typeof affix.label === 'string' &&
        affix.label.length <= 160,
    ),
  );
}

export function hydrateRecentLootDrops(input: unknown): RecentLootDrop[] {
  if (!Array.isArray(input)) return [];
  return input
    .slice(0, RECENT_LOOT_LIMIT)
    .flatMap((record) =>
      record && LOOT_OUTCOMES.includes(record.outcome) && isPreviewItem(record.item)
        ? [{ item: snapshotItem(record.item), outcome: record.outcome }]
        : [],
    );
}
