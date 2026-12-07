import { afterEach, describe, expect, it, vi } from 'vitest';
import { INVENTORY_CAPACITY, UNIQUE_CLAIM_OVERFLOW_CAPACITY } from './data';
import { generateItem, getSalvageValue, processDroppedItem } from './loot';
import {
  exportSaveString,
  importSaveString,
  loadFromLocalStorage,
  saveToLocalStorage,
} from './persistence';
import { createPlayerActionHandler } from './playerActions';
import {
  computeOfflineProgress,
  createInitialGameState,
  createSimWorld,
  stepSimulation,
} from './simulation';

function fillInventory(
  state: ReturnType<typeof createInitialGameState>,
  count = INVENTORY_CAPACITY,
) {
  state.inventory = Array.from({ length: count }, (_, idx) => {
    const item = generateItem(10, 0, { forcedRarity: 'rare', rng: () => 0.4 });
    return { ...item, id: `bag_${idx}` };
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Unique claim overflow (#26)', () => {
  it('queues Uniques at 30/30 without deleting bag gear, bounds overflow, and allows claiming when space frees', () => {
    const state = createInitialGameState();
    fillInventory(state, INVENTORY_CAPACITY);
    const originalBagIds = state.inventory.map((i) => i.id);

    // Non-unique at 30/30 is lost without entering overflow.
    const extraRare = generateItem(10, 0, { forcedRarity: 'rare', rng: () => 0.2 });
    expect(processDroppedItem(state, extraRare)).toEqual({ outcome: 'lost', salvageGain: 0 });
    expect(state.uniqueClaimOverflow).toHaveLength(0);
    expect(state.inventory.map((i) => i.id)).toEqual(originalBagIds);

    // Up to UNIQUE_CLAIM_OVERFLOW_CAPACITY Uniques are preserved in bounded overflow.
    for (let i = 0; i < UNIQUE_CLAIM_OVERFLOW_CAPACITY; i++) {
      const unique = generateItem(15, 0, { forcedRarity: 'unique', rng: () => 0.3 });
      unique.id = `uniq_${i}`;
      expect(processDroppedItem(state, unique)).toEqual({
        outcome: 'queued_overflow',
        salvageGain: 0,
      });
    }
    expect(state.uniqueClaimOverflow).toHaveLength(UNIQUE_CLAIM_OVERFLOW_CAPACITY);
    expect(state.inventory.map((i) => i.id)).toEqual(originalBagIds);

    // Overflow is bounded: 11th Unique is lost rather than evicting earlier Uniques or bag gear.
    const eleventh = generateItem(15, 0, { forcedRarity: 'unique', rng: () => 0.3 });
    eleventh.id = 'uniq_overflow_extra';
    expect(processDroppedItem(state, eleventh)).toEqual({ outcome: 'lost', salvageGain: 0 });
    expect(state.uniqueClaimOverflow).toHaveLength(UNIQUE_CLAIM_OVERFLOW_CAPACITY);
    expect(state.uniqueClaimOverflow[0].id).toBe('uniq_0');

    // Claiming is blocked while bag is 30/30, then works as soon as space frees.
    const handle = createPlayerActionHandler({ state, world: createSimWorld(state) });
    handle(['claimOverflowItem', 'uniq_0']);
    expect(state.inventory).toHaveLength(INVENTORY_CAPACITY);
    expect(state.uniqueClaimOverflow).toHaveLength(UNIQUE_CLAIM_OVERFLOW_CAPACITY);

    handle(['salvageItem', 'bag_0']);
    expect(state.inventory).toHaveLength(INVENTORY_CAPACITY - 1);

    handle(['claimOverflowItem', 'uniq_0']);
    expect(state.inventory).toHaveLength(INVENTORY_CAPACITY);
    expect(state.inventory.at(-1)?.id).toBe('uniq_0');
    expect(state.uniqueClaimOverflow).toHaveLength(UNIQUE_CLAIM_OVERFLOW_CAPACITY - 1);
  });

  it('honors live timed drops and portal pickup when inventory is full', () => {
    const state = createInitialGameState();
    fillInventory(state, INVENTORY_CAPACITY);
    const world = createSimWorld(state, () => 0.5);
    world.enemies = [];

    // 1. Live timed drop pickup
    const timedUnique = generateItem(12, 0, { forcedRarity: 'unique', rng: () => 0.5 });
    timedUnique.id = 'timed_unique';
    world.groundLoot.push({
      id: 'drop_timed',
      x: world.hero.x,
      z: world.hero.z,
      rarity: 'unique',
      item: timedUnique,
      spawnTick: state.tick,
      collected: false,
    });
    for (let i = 0; i < 9; i++) stepSimulation(state, world, () => 0.5);
    expect(state.uniqueClaimOverflow.map((i) => i.id)).toContain('timed_unique');
    expect(state.log.some((entry) => entry.message.includes('UNIQUE OVERFLOW'))).toBe(true);

    // 2. Portal pickup (uncollected ground Unique when entering portal)
    world.enemies = [];
    world.floorData.bossSpawned = true;
    world.floorData.bossDefeated = true;
    const portalUnique = generateItem(12, 0, { forcedRarity: 'unique', rng: () => 0.5 });
    portalUnique.id = 'portal_unique';
    world.groundLoot.push({
      id: 'drop_portal',
      x: -9,
      z: -9,
      rarity: 'unique',
      item: portalUnique,
      spawnTick: state.tick,
      collected: false,
    });
    world.floorData.bossDefeated = true;
    world.hero.x = world.floorData.portalPos.x;
    world.hero.z = world.floorData.portalPos.z;
    stepSimulation(state, world, () => 0.5);

    expect(state.uniqueClaimOverflow.map((i) => i.id)).toEqual(['timed_unique', 'portal_unique']);
  });

  it('queues Uniques and accurately reports queued and lost counts in offline progress', () => {
    const state = createInitialGameState();
    fillInventory(state, INVENTORY_CAPACITY);
    state.floor = 10;
    state.maxFloorThisSeason = 10;
    state.certifiedClears = [8, 9, 10].map((floor) => ({
      floor,
      durationSeconds: 20,
      deaths: 0,
      xpGained: 50,
      salvageGained: 10,
      riftShardsGained: 10,
      itemsDropped: 2,
    }));

    // rng = 0.999 rolls Unique rarity in rollRarity(), so every sample drop is a Unique.
    const report = computeOfflineProgress(state, 3600, () => 0.999)!;
    expect(report).not.toBeNull();
    expect(report.uniquesQueued).toBe(UNIQUE_CLAIM_OVERFLOW_CAPACITY);
    expect(report.itemsLost).toBe(report.itemRolls - report.uniquesQueued);
    expect(state.uniqueClaimOverflow).toHaveLength(UNIQUE_CLAIM_OVERFLOW_CAPACITY);
    expect(state.inventory).toHaveLength(INVENTORY_CAPACITY);
  });

  it('persists Unique claim overflow across export/import and localStorage save/reload', () => {
    const entries = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      setItem: (k: string, v: string) => entries.set(k, v),
      getItem: (k: string) => entries.get(k) ?? null,
    });

    const state = createInitialGameState();
    fillInventory(state, INVENTORY_CAPACITY);
    const unique = generateItem(20, 0, { forcedRarity: 'unique', rng: () => 0.5 });
    unique.id = 'persisted_unique';
    processDroppedItem(state, unique);

    const exported = exportSaveString(state);
    const imported = importSaveString(exported);
    expect(imported.uniqueClaimOverflow.map((i) => i.id)).toEqual(['persisted_unique']);

    saveToLocalStorage(state, state.lastSavedAt);
    const loaded = loadFromLocalStorage();
    expect(loaded?.state.uniqueClaimOverflow.map((i) => i.id)).toEqual(['persisted_unique']);
  });
});

describe('Bulk salvage snapshot safety (#29)', () => {
  it('salvages only previewed non-unique items, skips Uniques/Heirlooms/new drops, and never double-awards', () => {
    const state = createInitialGameState();
    state.salvageShards = 0;

    const rare1 = { ...generateItem(10, 0, { forcedRarity: 'rare', rng: () => 0.3 }), id: 'r1' };
    const epic1 = { ...generateItem(10, 0, { forcedRarity: 'epic', rng: () => 0.3 }), id: 'e1' };
    const unique1 = {
      ...generateItem(10, 0, { forcedRarity: 'unique', rng: () => 0.3 }),
      id: 'u1',
    };
    const heirloom1 = {
      ...generateItem(10, 0, { forcedRarity: 'rare', rng: () => 0.3 }),
      id: 'h1',
      isHeirloom: true,
    };
    state.inventory = [rare1, epic1, unique1, heirloom1];

    // Preview snapshot captures only eligible IDs (plus we even test passing unique/heirloom IDs defensively).
    const previewIds = ['r1', 'e1', 'u1', 'h1'];
    const expectedShards = getSalvageValue(rare1) + getSalvageValue(epic1);

    // Simulate a new item dropping AFTER preview opened.
    const lateDrop = {
      ...generateItem(10, 0, { forcedRarity: 'magic', rng: () => 0.3 }),
      id: 'late_drop',
    };
    state.inventory.push(lateDrop);

    const handle = createPlayerActionHandler({ state, world: createSimWorld(state) });
    handle(['salvageAllNonUnique', previewIds]);

    expect(state.salvageShards).toBe(expectedShards);
    expect(state.totalItemsSalvaged).toBe(2);
    expect(state.inventory.map((i) => i.id)).toEqual(['u1', 'h1', 'late_drop']);

    // Re-invoking with the same preview IDs must never double-award.
    handle(['salvageAllNonUnique', previewIds]);
    expect(state.salvageShards).toBe(expectedShards);
    expect(state.totalItemsSalvaged).toBe(2);
    expect(state.inventory.map((i) => i.id)).toEqual(['u1', 'h1', 'late_drop']);
  });
});
