import { describe, expect, it } from 'vitest';
import {
  AUTO_SALVAGE_BAG_PRESSURE_THRESHOLD,
  getAutoSalvageGuidanceContext,
  getAutoSalvagePromptReason,
  previewAutoSalvageRules,
} from './autoSalvageGuidance';
import { LOOT_FILTER_UNLOCK_COSTS } from './data';
import { generateItem, getSalvageValue } from './loot';
import { exportSaveString, importSaveString } from './persistence';
import { createPlayerActionHandler, type PlayerAction } from './playerActions';
import { createInitialGameState, createSimWorld, triggerPrestige } from './simulation';
import type { Item, Rarity } from './types';

function makeItem(id: string, rarity: Rarity, overrides: Partial<Item> = {}): Item {
  const base = generateItem(10, 0, {
    forcedRarity: rarity,
    forcedSlot: overrides.slot ?? 'weapon',
    rng: () => 0,
  });
  return {
    ...base,
    ...overrides,
    id,
    rarity,
  };
}

describe('auto-salvage guidance triggers', () => {
  it('stays hidden on a fresh game before unlock or bag pressure', () => {
    const state = createInitialGameState();
    expect(getAutoSalvagePromptReason(state)).toBeNull();
    expect(getAutoSalvageGuidanceContext(state)).toMatchObject({
      shouldPrompt: false,
      canAffordUnlock: false,
      shardsNeeded: LOOT_FILTER_UNLOCK_COSTS.tier1 - state.salvageShards,
      bagCount: 0,
    });
  });

  it('prompts at the Tier 1 unlock threshold', () => {
    const state = createInitialGameState();
    state.salvageShards = LOOT_FILTER_UNLOCK_COSTS.tier1;
    expect(getAutoSalvagePromptReason(state)).toBe('unlock_ready');
    expect(getAutoSalvageGuidanceContext(state)).toMatchObject({
      shouldPrompt: true,
      canAffordUnlock: true,
      shardsNeeded: 0,
    });
  });

  it('prompts on bag pressure or Unique overflow and tracks bag salvage potential', () => {
    const state = createInitialGameState();
    state.salvageShards = 10;
    state.inventory = Array.from({ length: AUTO_SALVAGE_BAG_PRESSURE_THRESHOLD }, (_, i) =>
      makeItem(`c_${i}`, 'common'),
    );

    expect(getAutoSalvagePromptReason(state)).toBe('bag_pressure');
    const ctx = getAutoSalvageGuidanceContext(state);
    expect(ctx).toMatchObject({
      shouldPrompt: true,
      canAffordUnlock: false,
      shardsNeeded: LOOT_FILTER_UNLOCK_COSTS.tier1 - 10,
      bagCount: AUTO_SALVAGE_BAG_PRESSURE_THRESHOLD,
      potentialBagSalvageShards:
        AUTO_SALVAGE_BAG_PRESSURE_THRESHOLD * getSalvageValue(state.inventory[0]),
    });

    // Also triggers on Unique overflow even if inventory is below threshold
    state.inventory = [makeItem('u_only', 'unique')];
    state.uniqueClaimOverflow = [makeItem('u_ov', 'unique')];
    expect(getAutoSalvagePromptReason(state)).toBe('bag_pressure');
    expect(getAutoSalvageGuidanceContext(state).potentialBagSalvageShards).toBe(0);
  });

  it('reports both when unlock-ready and under bag pressure, and stops once unlocked or dismissed', () => {
    const state = createInitialGameState();
    state.salvageShards = LOOT_FILTER_UNLOCK_COSTS.tier1;
    state.inventory = Array.from({ length: AUTO_SALVAGE_BAG_PRESSURE_THRESHOLD }, (_, i) =>
      makeItem(`m_${i}`, 'magic'),
    );
    expect(getAutoSalvagePromptReason(state)).toBe('both');

    const dismissedState = { ...state, autoSalvageGuidanceDismissed: true };
    expect(getAutoSalvagePromptReason(dismissedState)).toBeNull();

    const unlockedState = {
      ...state,
      lootFilter: { ...state.lootFilter, tier1Unlocked: true },
    };
    expect(getAutoSalvagePromptReason(unlockedState)).toBeNull();
  });
});

describe('auto-salvage rule preview', () => {
  it('previews which rarities and bag items would be salvaged vs kept without mutating state', () => {
    const state = createInitialGameState();
    const common = makeItem('c1', 'common');
    const magic = makeItem('m1', 'magic');
    const rare = makeItem('r1', 'rare');
    const epic = makeItem('e1', 'epic');
    const unique = makeItem('u1', 'unique');
    const overflowUnique = makeItem('u2', 'unique');
    state.inventory = [common, magic, rare, epic, unique];
    state.uniqueClaimOverflow = [overflowUnique];

    const preview = previewAutoSalvageRules(state, {
      common: true,
      magic: true,
      rare: false,
      epic: false,
    });

    expect(state.lootFilter.tier1Unlocked).toBe(false);
    expect(state.lootFilter.autoSalvageRarities).toEqual({
      common: true,
      magic: false,
      rare: false,
      epic: false,
    });
    expect(preview.salvagedItems.map((entry) => entry.item.id)).toEqual(['c1', 'm1']);
    expect(preview.keptItems.map((entry) => entry.item.id)).toEqual(['r1', 'e1', 'u1']);
    expect(preview.estimatedShards).toBe(getSalvageValue(common) + getSalvageValue(magic));
    expect(preview.protectedUniqueCount).toBe(2);
    expect(preview.rarityRows.map((row) => [row.rarity, row.action])).toEqual([
      ['common', 'salvage'],
      ['magic', 'salvage'],
      ['rare', 'keep'],
      ['epic', 'keep'],
      ['unique', 'protected'],
    ]);
  });

  it('always protects Uniques and Heirlooms even when all salvageable rarities are selected', () => {
    const state = createInitialGameState();
    const unique = makeItem('u_bag', 'unique');
    const heirloom = makeItem('h_bag', 'common', { isHeirloom: true });
    const ordinary = makeItem('c_bag', 'common');
    state.inventory = [unique, heirloom, ordinary];

    const preview = previewAutoSalvageRules(state, {
      common: true,
      magic: true,
      rare: true,
      epic: true,
    });

    expect(preview.salvagedItems.map((entry) => entry.item.id)).toEqual(['c_bag']);
    expect(preview.keptItems.map((entry) => [entry.item.id, entry.protectedReason])).toEqual([
      ['u_bag', 'unique'],
      ['h_bag', 'heirloom'],
    ]);
  });

  it('respects Tier 2 keep exceptions and Tier 3 auto-equip in the preview', () => {
    const state = createInitialGameState();
    state.level = 20;
    state.equipment.weapon = null;
    state.equipment.gloves = makeItem('equipped_gloves', 'epic', {
      slot: 'gloves',
      affixes: [{ stat: 'attackSpeed', value: 40, label: '+40% Attack Speed' }],
    });
    state.lootFilter.tier2Unlocked = true;
    state.lootFilter.tier2Rules = [
      {
        id: 'keep_fast_rare',
        minRarity: 'rare',
        slot: 'gloves',
        operator: 'and',
        stat1: 'attackSpeed',
        minVal1: 10,
        useSecondStat: false,
        stat2: 'critChance',
        minVal2: 5,
      },
    ];
    state.lootFilter.tier3Unlocked = true;
    state.lootFilter.tier3AutoEquipEnabled = true;

    const matchingRareGloves = makeItem('rare_match', 'rare', {
      slot: 'gloves',
      requiredLevel: 5,
      affixes: [{ stat: 'attackSpeed', value: 14, label: '+14% Attack Speed' }],
    });
    const weakRareGloves = makeItem('rare_trash', 'rare', {
      slot: 'gloves',
      requiredLevel: 5,
      affixes: [{ stat: 'armor', value: 10, label: '+10 Armor' }],
    });
    const upgradeWeapon = makeItem('wpn_equip', 'common', {
      slot: 'weapon',
      requiredLevel: 1,
      affixes: [{ stat: 'weaponDamage', value: 50, label: '+50 Weapon Damage' }],
    });
    state.inventory = [matchingRareGloves, weakRareGloves, upgradeWeapon];

    const preview = previewAutoSalvageRules(state, {
      common: true,
      magic: true,
      rare: true,
      epic: false,
    });

    expect(preview.salvagedItems.map((entry) => entry.item.id)).toEqual(['rare_trash']);
    expect(preview.keptItems.map((entry) => [entry.item.id, entry.protectedReason])).toEqual([
      ['rare_match', 'tier2_rule'],
      ['wpn_equip', 'tier3_equip'],
    ]);
    expect(preview.autoEquipCount).toBe(1);
  });
});

describe('auto-salvage guidance actions and save compatibility', () => {
  it('unlocks Tier 1 with previewed rarities, validates input, and persists dismissal', () => {
    const state = createInitialGameState();
    const world = createSimWorld(state);
    const handle = createPlayerActionHandler({ state, world });

    // Rejects unlock if shards are insufficient
    state.salvageShards = LOOT_FILTER_UNLOCK_COSTS.tier1 - 1;
    handle([
      'applyAutoSalvageRules',
      { common: true, magic: true, rare: false, epic: false },
      true,
    ]);
    expect(state.lootFilter.tier1Unlocked).toBe(false);

    // Rejects malformed rarity payloads
    state.salvageShards = LOOT_FILTER_UNLOCK_COSTS.tier1 + 20;
    handle(['applyAutoSalvageRules', { common: 'yes' }, true] as unknown as PlayerAction);
    expect(state.lootFilter.tier1Unlocked).toBe(false);
    expect(state.salvageShards).toBe(LOOT_FILTER_UNLOCK_COSTS.tier1 + 20);

    // Unlocks and applies candidate rarities atomically
    handle([
      'applyAutoSalvageRules',
      { common: true, magic: true, rare: false, epic: false },
      true,
    ]);
    expect(state.lootFilter.tier1Unlocked).toBe(true);
    expect(state.salvageShards).toBe(20);
    expect(state.lootFilter.autoSalvageRarities).toEqual({
      common: true,
      magic: true,
      rare: false,
      epic: false,
    });
    expect(state.autoSalvageGuidanceDismissed).toBe(true);

    // Round-trips dismissal state through export/import
    const restored = importSaveString(exportSaveString(state));
    expect(restored.autoSalvageGuidanceDismissed).toBe(true);
    expect(getAutoSalvagePromptReason(restored)).toBeNull();
  });

  it('hydrates legacy saves missing autoSalvageGuidanceDismissed cleanly', () => {
    const state = createInitialGameState();
    state.salvageShards = 50;
    const legacyPayload = JSON.parse(JSON.stringify({ v: 1, savedAt: state.lastSavedAt, state }));
    delete legacyPayload.state.autoSalvageGuidanceDismissed;
    const encoded = btoa(
      Array.from(new TextEncoder().encode(JSON.stringify(legacyPayload)), (b) =>
        String.fromCharCode(b),
      ).join(''),
    );

    const imported = importSaveString(encoded);
    expect(imported.autoSalvageGuidanceDismissed).toBe(false);
    expect(getAutoSalvagePromptReason(imported)).toBe('unlock_ready');

    // Veteran save that already unlocked Tier 1 does not trigger the prompt
    legacyPayload.state.lootFilter.tier1Unlocked = true;
    const veteranEncoded = btoa(
      Array.from(new TextEncoder().encode(JSON.stringify(legacyPayload)), (b) =>
        String.fromCharCode(b),
      ).join(''),
    );
    const veteran = importSaveString(veteranEncoded);
    expect(getAutoSalvagePromptReason(veteran)).toBeNull();
  });

  it('supports dismissing guidance without unlocking Tier 1 and preserves dismissal on prestige', () => {
    const state = createInitialGameState();
    state.salvageShards = LOOT_FILTER_UNLOCK_COSTS.tier1;
    state.maxFloorThisSeason = 50;
    const handle = createPlayerActionHandler({ state, world: createSimWorld(state) });

    expect(getAutoSalvagePromptReason(state)).toBe('unlock_ready');
    handle(['dismissAutoSalvageGuidance']);
    expect(state.autoSalvageGuidanceDismissed).toBe(true);
    expect(state.lootFilter.tier1Unlocked).toBe(false);
    expect(getAutoSalvagePromptReason(state)).toBeNull();

    triggerPrestige(state, 'vanguard');
    expect(state.season).toBe(2);
    expect(state.autoSalvageGuidanceDismissed).toBe(true);
    expect(getAutoSalvagePromptReason(state)).toBeNull();
  });

  it('rejects non-boolean autoSalvageGuidanceDismissed values in corrupted saves', () => {
    const state = createInitialGameState();
    const corrupted = JSON.parse(JSON.stringify({ v: 1, savedAt: state.lastSavedAt, state }));
    corrupted.state.autoSalvageGuidanceDismissed = 'invalid';
    const encoded = btoa(
      Array.from(new TextEncoder().encode(JSON.stringify(corrupted)), (b) =>
        String.fromCharCode(b),
      ).join(''),
    );
    expect(() => importSaveString(encoded)).toThrow('Invalid Rift Architect save string');
  });
});
