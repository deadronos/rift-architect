import { afterEach, describe, expect, it, vi } from 'vitest';
import { CRAFTING_COSTS } from './data';
import { evaluateLootFilter, generateItem, processDroppedItem, reforgeItem } from './loot';
import {
  exportSaveString,
  importSaveString,
  loadFromLocalStorage,
  saveToLocalStorage,
} from './persistence';
import { createPlayerActionHandler, type PlayerAction } from './playerActions';
import { createInitialGameState, createSimWorld } from './simulation';
import { createSimulationDriver, type Checkpoint, type SavedMutation } from './simulationDriver';
import type { StatFilterRule } from './types';

const legacyRule: StatFilterRule = {
  id: 'legacy',
  minRarity: 'rare',
  stat1: 'weaponDamage',
  minVal1: 20,
  useSecondStat: true,
  stat2: 'critChance',
  minVal2: 5,
};

function filterFixture() {
  const state = createInitialGameState();
  state.lootFilter.tier1Unlocked = true;
  state.lootFilter.tier2Unlocked = true;
  state.lootFilter.tier2Rules = [];
  state.lootFilter.autoSalvageRarities.rare = true;
  state.lootFilter.autoSalvageRarities.magic = true;
  const item = generateItem(10, 0, { forcedRarity: 'rare', forcedSlot: 'weapon', rng: () => 0 });
  item.affixes = [
    { stat: 'weaponDamage', value: 20, label: '+20 Weapon Damage' },
    { stat: 'critChance', value: 4, label: '+4% Critical Chance' },
  ];
  return { state, item };
}

describe('Tier 2 keep exceptions', () => {
  it('uses the first eligible OR rule for both preview and dropped loot', () => {
    const { state, item } = filterFixture();
    state.lootFilter.tier2Rules = [
      { ...legacyRule, id: 'wrong-slot', slot: 'ring', operator: 'or' },
      { ...legacyRule, id: 'right-slot', slot: 'weapon', operator: 'or' },
      { ...legacyRule, id: 'second-match', operator: 'or' },
    ];
    expect(evaluateLootFilter(item, state.lootFilter, state.equipment, state.level)).toMatchObject({
      action: 'keep',
      matchedRule: { id: 'right-slot', number: 2 },
    });
    expect(processDroppedItem(state, item)).toMatchObject({ outcome: 'kept' });
    expect(state.inventory).toContain(item);
    expect(processDroppedItem(state, { ...item, rarity: 'magic' }).outcome).toBe('salvaged');
  });

  it('allows the second clause alone with OR and uses AND for legacy rules', () => {
    const { state, item } = filterFixture();
    const secondOnly = { ...legacyRule, minVal1: 21, minVal2: 4 };
    state.lootFilter.tier2Rules = [secondOnly];
    expect(processDroppedItem(state, item).outcome).toBe('salvaged');
    state.lootFilter.tier2Rules = [{ ...secondOnly, operator: 'or' }];
    expect(processDroppedItem(state, item).outcome).toBe('kept');
    state.lootFilter.tier2Rules = [{ ...secondOnly, operator: 'or', useSecondStat: false }];
    expect(processDroppedItem(state, item).outcome).toBe('salvaged');
    state.lootFilter.tier2Rules = [{ ...legacyRule, minVal2: 4 }];
    expect(processDroppedItem(state, item).outcome).toBe('kept');
  });

  it('preserves locked-tier, unique and Tier 3 precedence in the preview', () => {
    const { state, item } = filterFixture();
    const evaluate = () => evaluateLootFilter(item, state.lootFilter, state.equipment, state.level);
    state.lootFilter.tier2Rules = [{ ...legacyRule, operator: 'or' }];
    state.lootFilter.tier2Unlocked = false;
    expect(evaluate().action).toBe('salvage');
    state.lootFilter.tier2Unlocked = true;
    item.rarity = 'unique';
    const uniqueDecision = evaluate();
    expect(uniqueDecision.action).toBe('keep');
    expect(uniqueDecision).not.toHaveProperty('matchedRule');
    item.rarity = 'rare';
    item.requiredLevel = 1;
    state.equipment.weapon = null;
    state.lootFilter.tier3Unlocked = true;
    state.lootFilter.tier3AutoEquipEnabled = true;
    expect(evaluate().action).toBe('auto_equip');
    expect(evaluate()).not.toHaveProperty('matchedRule');
  });

  it('keeps new rule IDs distinct and respects the existing rule limit', () => {
    const { state } = filterFixture();
    const handle = createPlayerActionHandler({ state, world: createSimWorld(state) });
    vi.spyOn(Date, 'now').mockReturnValue(state.lastSavedAt);
    try {
      handle(['addTier2Rule']);
      handle(['addTier2Rule']);
      handle(['addTier2Rule']);
    } finally {
      vi.restoreAllMocks();
    }

    expect(state.lootFilter.tier2Rules).toHaveLength(2);
    expect(new Set(state.lootFilter.tier2Rules.map(({ id }) => id)).size).toBe(2);
    expect(state.lootFilter.tier2Rules).toEqual([
      expect.objectContaining({ slot: null, operator: 'and' }),
      expect.objectContaining({ slot: null, operator: 'and' }),
    ]);
  });

  it('validates slot and operator edits without changing a rule on invalid input', () => {
    const { state } = filterFixture();
    state.lootFilter.tier2Rules = [{ ...legacyRule }];
    const handle = createPlayerActionHandler({ state, world: createSimWorld(state) });
    handle(['updateTier2Rule', 'legacy', { slot: 'weapon', operator: 'or' }]);
    for (const patch of [{ slot: 'cape' }, { operator: 'xor' }]) {
      handle(['updateTier2Rule', 'legacy', patch] as unknown as PlayerAction);
    }
    expect(state.lootFilter.tier2Rules).toEqual([
      { ...legacyRule, slot: 'weapon', operator: 'or' },
    ]);
    handle(['updateTier2Rule', 'legacy', { slot: null }]);
    expect(state.lootFilter.tier2Rules[0].slot).toBeNull();
  });
});

describe('locked reforges', () => {
  it.each([
    ['rare', 'weaponDamage'],
    ['rare', 'critChance'],
    ['epic', 'skillLevel'],
  ] as const)('preserves %s %s once while rerolling the other affixes', (rarity, stat) => {
    const item = generateItem(30, 0, { forcedRarity: rarity, forcedSlot: 'weapon', rng: () => 0 });
    const locked = { stat, value: 999, label: 'Original affix roll' };
    const lockedIndex = stat === 'weaponDamage' ? 0 : 1;
    item.affixes[lockedIndex] = locked;
    const reforged = reforgeItem(item, () => 0.9, locked);
    expect(reforged).toMatchObject({
      id: item.id,
      slot: item.slot,
      rarity,
      itemLevel: item.itemLevel,
    });
    expect(reforged.affixes.filter((affix) => affix.stat === stat)).toEqual([locked]);
    expect(reforged.affixes[0].stat).toBe('weaponDamage');
    expect(new Set(reforged.affixes.map((affix) => affix.stat)).size).toBe(reforged.affixes.length);
    expect(reforged.affixes.filter((affix) => affix.stat !== stat)).not.toEqual(
      item.affixes.filter((affix) => affix.stat !== stat),
    );
  });

  it.each(['magic', 'unique'] as const)('rejects a locked reforge for %s gear', (rarity) => {
    const state = createInitialGameState();
    const item = generateItem(12, 0, { forcedRarity: rarity, rng: () => 0 });
    state.inventory.push(item);
    state.salvageShards = 100;
    const handle = createPlayerActionHandler({ state, world: createSimWorld(state) });
    handle(['craftReforge', item.id, false, item.affixes[0]]);
    expect(state.inventory[0]).toBe(item);
    expect(state.salvageShards).toBe(100);
  });

  it.each([false, true])(
    'charges only successful locked and full rerolls (equipped %s)',
    (equipped) => {
      const state = createInitialGameState();
      const item = generateItem(12, 0, {
        forcedRarity: 'rare',
        forcedSlot: 'weapon',
        rng: () => 0,
      });
      if (equipped) state.equipment.weapon = item;
      else state.inventory.push(item);
      const getItem = () => (equipped ? state.equipment.weapon : state.inventory[0]);
      const handle = createPlayerActionHandler({ state, world: createSimWorld(state) });
      const locked = item.affixes[0];
      state.salvageShards = CRAFTING_COSTS.reforgeWithLock - 1;
      handle(['craftReforge', item.id, equipped, locked]);
      expect(getItem()).toBe(item);
      state.salvageShards = 100;
      for (const malformed of [
        null,
        0,
        [locked],
        { ...locked, value: locked.value + 1 },
        { stat: 'unrolled', value: 5 },
      ]) {
        handle(['craftReforge', item.id, equipped, malformed] as unknown as PlayerAction);
      }
      expect(getItem()).toBe(item);
      expect(state.salvageShards).toBe(100);
      handle(['craftReforge', item.id, equipped, locked]);
      expect(getItem()).not.toBe(item);
      expect(getItem()?.affixes).toContainEqual(locked);
      expect(state.salvageShards).toBe(100 - CRAFTING_COSTS.reforgeWithLock);
      handle(['craftReforge', item.id, equipped]);
      expect(state.salvageShards).toBe(
        100 - CRAFTING_COSTS.reforgeWithLock - CRAFTING_COSTS.reforgeRare,
      );
    },
  );
});

describe('filter and crafting saves', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('imports a legacy rule without changing how it matches', () => {
    const { state, item } = filterFixture();
    state.lootFilter.tier2Rules = [legacyRule];
    const legacy = btoa(
      Array.from(
        new TextEncoder().encode(JSON.stringify({ v: 1, savedAt: state.lastSavedAt, state })),
        (byte) => String.fromCharCode(byte),
      ).join(''),
    );
    const restored = importSaveString(legacy);
    expect(restored.lootFilter.tier2Rules).toEqual([legacyRule]);
    expect(processDroppedItem(restored, item).outcome).toBe('salvaged');
  });

  it.each([{ slot: 'cape' }, { operator: 'xor' }])(
    'rejects invalid rule options in saves (%j)',
    (invalidOptions) => {
      const { state } = filterFixture();
      state.lootFilter.tier2Rules = [Object.assign({ ...legacyRule }, invalidOptions)];
      expect(() => importSaveString(exportSaveString(state))).toThrow(
        'Invalid Rift Architect save string',
      );
    },
  );

  it('replays journaled edits and locked crafts once, then round-trips the acknowledged checkpoint', () => {
    const { state, item } = filterFixture();
    state.paused = true;
    state.salvageShards = 100;
    state.inventory.push(item);
    state.lootFilter.tier2Rules = [{ ...legacyRule }];
    const { stat, value } = item.affixes[1];
    const pendingMutations: SavedMutation[] = [
      {
        type: 'action',
        mutationId: 1,
        action: ['updateTier2Rule', 'legacy', { slot: 'weapon', operator: 'or' }],
      },
      { type: 'action', mutationId: 2, action: ['craftReforge', item.id, false, { stat, value }] },
    ];
    const entries = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => entries.set(key, value),
    });
    saveToLocalStorage(state, state.lastSavedAt, pendingMutations);
    const loaded = loadFromLocalStorage()!;
    const checkpoints: Checkpoint[] = [];
    const driver = createSimulationDriver(
      (event) => {
        if (event.type === 'checkpoint') checkpoints.push(structuredClone(event));
      },
      () => ({ wallMs: state.lastSavedAt, monotonicMs: 0 }),
      (resume) => resume(),
    );

    driver.receive({ type: 'init', ...loaded, visible: true });
    const checkpoint = checkpoints.at(-1)!;
    expect(checkpoint.appliedMutationId).toBe(2);
    expect(checkpoint.state.lootFilter.tier2Rules[0]).toMatchObject({
      slot: 'weapon',
      operator: 'or',
    });
    expect(checkpoint.state.inventory[0].affixes).toContainEqual(item.affixes[1]);
    expect(checkpoint.state.salvageShards).toBe(100 - CRAFTING_COSTS.reforgeWithLock);

    driver.receive(pendingMutations[1]);
    expect(checkpoints.at(-1)?.state).toEqual(checkpoint.state);

    saveToLocalStorage(checkpoint.state, checkpoint.savedAt);
    const acknowledged = loadFromLocalStorage()!;
    expect(acknowledged.pendingMutations).toBeUndefined();
    expect(acknowledged.state.lootFilter.tier2Rules).toEqual(
      checkpoint.state.lootFilter.tier2Rules,
    );
    expect(acknowledged.state.inventory[0].affixes).toEqual(checkpoint.state.inventory[0].affixes);
    expect(acknowledged.state.salvageShards).toBe(checkpoint.state.salvageShards);
  });
});
