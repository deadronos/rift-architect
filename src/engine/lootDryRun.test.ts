import { describe, expect, it } from 'vitest';
import { INVENTORY_CAPACITY } from './data';
import { generateItem, planLootPickup, processDroppedItem } from './loot';
import { RECENT_LOOT_LIMIT } from './lootHistory';
import { exportSaveString, importSaveString } from './persistence';
import {
  createInitialGameState,
  createSimWorld,
  computeOfflineProgress,
  stepSimulation,
} from './simulation';

function setup() {
  let seed = 0x4152;
  const rng = () => {
    seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
    return seed / 0x1_0000_0000;
  };
  const state = createInitialGameState();
  state.level = 30;
  state.lootFilter.autoSalvageRarities.rare = true;
  state.lootFilter.tier2Rules = [
    {
      id: 'keep-damage',
      minRarity: 'magic',
      slot: 'weapon',
      stat1: 'weaponDamage',
      minVal1: 1,
      useSecondStat: false,
      stat2: 'weaponDamage',
      minVal2: 0,
    },
  ];
  state.equipment.weapon = generateItem(5, 0, {
    forcedRarity: 'rare',
    forcedSlot: 'weapon',
    rng,
  });
  const drop = generateItem(30, 0, {
    forcedRarity: 'rare',
    forcedSlot: 'weapon',
    rng,
  });
  return { state, drop };
}

describe('loot filter dry run', () => {
  it.each([true, false])('matches real intake in every tier combination (bag full: %s)', (full) => {
    for (const tier1 of [false, true]) {
      for (const tier2 of [false, true]) {
        for (const tier3 of [false, true]) {
          const { state, drop } = setup();
          if (full)
            state.inventory = Array.from({ length: INVENTORY_CAPACITY }, (_, index) => ({
              ...drop,
              id: `bag_${index}`,
            }));
          state.lootFilter.tier1Unlocked = tier1;
          state.lootFilter.tier2Unlocked = tier2;
          state.lootFilter.tier3Unlocked = tier3;
          state.lootFilter.tier3AutoEquipEnabled = true;
          const before = structuredClone(state);
          const preview = planLootPickup(state, drop);
          expect(state).toEqual(before);
          const expected = tier3
            ? 'equipped'
            : tier1 && !tier2
              ? 'salvaged'
              : full
                ? 'lost'
                : 'kept';
          expect(preview.outcome).toBe(expected);
          if (tier2 && tier3) {
            expect(preview.decision.overridden).toEqual(
              expect.arrayContaining([expect.stringContaining('Matched Tier 2 rule 1')]),
            );
            expect(preview.displaced?.action).toBe(full ? 'salvage' : 'keep');
          }
          if (tier2 && tier1 && !tier3) {
            expect(preview.decision.overridden).toEqual(['Tier 1 auto-salvage (rare)']);
          }
          expect(processDroppedItem(state, drop)).toEqual({
            outcome: expected,
            salvageGain: preview.salvageGain,
          });
          expect(state.totalItemsLost).toBe(expected === 'lost' ? 1 : 0);
          expect(state.recentLootDrops[0]?.outcome).toBe(expected);
          expect(state.salvageShards - before.salvageShards).toBe(preview.salvageGain);
        }
      }
    }
  });

  it('only considers Tier 3 when unlocked and enabled', () => {
    const { state, drop } = setup();
    state.lootFilter.tier2Unlocked = true;
    state.lootFilter.tier3Unlocked = true;
    state.lootFilter.tier3AutoEquipEnabled = false;
    expect(planLootPickup(state, drop).outcome).toBe('kept');
  });

  it('counts ordinary losses for timed pickups, portal pickup and offline rewards', () => {
    const { state } = setup();
    const item = (id: string) => ({
      ...generateItem(10, 0, { forcedRarity: 'common', rng: () => 0.4 }),
      id,
    });
    state.inventory = Array.from({ length: INVENTORY_CAPACITY }, (_, i) => item(`bag-${i}`));
    const world = createSimWorld(state, () => 0.5);
    world.enemies = [];
    world.groundLoot.push({
      id: 'timed-drop',
      item: item('timed-item'),
      rarity: 'common',
      x: world.hero.x,
      z: world.hero.z,
      spawnTick: state.tick,
      collected: false,
    });
    for (let i = 0; i < 9; i++) stepSimulation(state, world, () => 0.5);
    expect(state.totalItemsLost).toBe(1);
    expect(state.recentLootDrops[0]?.item.id).toBe('timed-item');

    world.enemies = [];
    world.floorData.bossSpawned = true;
    world.floorData.bossDefeated = true;
    world.groundLoot.push({
      id: 'portal-drop',
      item: item('portal-item'),
      rarity: 'common',
      x: -9,
      z: -9,
      spawnTick: state.tick,
      collected: false,
    });
    world.hero.x = world.floorData.portalPos.x;
    world.hero.z = world.floorData.portalPos.z;
    stepSimulation(state, world, () => 0.5);
    expect(state.totalItemsLost).toBe(2);
    expect(state.recentLootDrops[0]?.item.id).toBe('portal-item');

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
    const report = computeOfflineProgress(state, 3600, () => 0.1);
    expect(report!.itemsLost).toBeGreaterThan(0);
    expect(report!.itemsLost).toBe(report!.itemRolls);
    expect(state.totalItemsLost).toBe(2 + report!.itemsLost);
    expect(state.recentLootDrops.every((entry) => entry.outcome === 'lost')).toBe(true);
    expect(state.inventory).toHaveLength(INVENTORY_CAPACITY);
  });

  it('bounds recent drops, snapshots their original stats and persists the loss count', () => {
    const { state, drop } = setup();
    for (let i = 0; i < RECENT_LOOT_LIMIT + INVENTORY_CAPACITY; i++) {
      processDroppedItem(state, { ...drop, id: `drop-${i}` });
    }
    const originalAffixValue = drop.affixes[0].value;
    drop.affixes[0].value = 9999;
    expect(state.recentLootDrops).toHaveLength(RECENT_LOOT_LIMIT);
    expect(state.recentLootDrops[0]?.item.affixes[0].value).toBe(originalAffixValue);
    const restored = importSaveString(exportSaveString(state));
    expect(restored.totalItemsLost).toBe(RECENT_LOOT_LIMIT);
    expect(restored.recentLootDrops).toEqual(state.recentLootDrops);
    expect(restored.recentLootDrops.at(-1)?.item.id).toBe(`drop-${INVENTORY_CAPACITY}`);
  });

  it('drops malformed optional history without rejecting a save', () => {
    const { state } = setup();
    state.recentLootDrops = [
      null,
      { item: { ...state.equipment.weapon, rarity: 'unknown' }, outcome: 'lost' },
    ] as unknown as typeof state.recentLootDrops;
    state.totalItemsLost = -1;
    const restored = importSaveString(exportSaveString(state));
    expect(restored.recentLootDrops).toEqual([]);
    expect(restored.totalItemsLost).toBe(0);
  });
});
