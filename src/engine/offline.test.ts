import { describe, expect, it } from 'vitest';
import { exportSaveString, importSaveString } from './persistence';
import {
  computeOfflineProgress,
  createInitialGameState,
  createSimWorld,
  stepSimulation,
} from './simulation';

function clearRecord(floor: number, durationSeconds = 20) {
  return {
    floor,
    durationSeconds,
    xpGained: 50,
    salvageGained: 10,
    riftShardsGained: 20,
    itemsDropped: 2,
  };
}

function certifiedState(deaths: [number, number, number], durationSeconds = 20) {
  const state = createInitialGameState();
  state.floor = 8;
  state.maxFloorThisSeason = 8;
  state.highestFloorEver = 8;
  state.streak = 10;
  state.certifiedClears = deaths.map((count, index) => ({
    ...clearRecord(index + 5, durationSeconds),
    deaths: count,
  }));
  return state;
}

describe('certified offline progress', () => {
  it('records deaths and time since entering the floor even after reloading mid-floor', () => {
    const rng = () => 0.5;
    let state = createInitialGameState();
    state.gambits = [];
    state.certifiedClears = [clearRecord(1), clearRecord(2), clearRecord(3)];
    state.floor = 4;
    let world = createSimWorld(state, rng);
    for (let i = 0; i < 20; i++) stepSimulation(state, world, rng);
    world.enemies = [];
    world.projectiles.push({
      id: 'fatal-projectile',
      fromHero: false,
      x: world.hero.x,
      z: world.hero.z,
      prevX: world.hero.x,
      prevZ: world.hero.z,
      vx: 0,
      vz: 0,
      damage: 1e6,
      radius: 0.2,
      ttlTicks: 10,
      color: '',
    });
    stepSimulation(state, world, rng);
    expect(state.totalDeaths).toBe(1);
    expect(state.certifiedClears.map((clear) => clear.floor)).toEqual([1, 2, 3]);

    state = importSaveString(exportSaveString(state));
    world = createSimWorld(state, rng);
    world.enemies = [];
    world.floorData.bossDefeated = true;
    world.hero.x = world.floorData.portalPos.x;
    world.hero.z = world.floorData.portalPos.z;
    stepSimulation(state, world, rng);

    expect(state.certifiedClears.map((clear) => clear.floor)).toEqual([2, 3, 4]);
    expect(state.certifiedClears[2]).toMatchObject({ floor: 4, deaths: 1 });
    expect(state.certifiedClears[2].durationSeconds).toBeCloseTo(2.2);
  });

  it('scales rewards, streak retention, and estimated push by survival', () => {
    const partial = certifiedState([0, 2, 0]);
    const flawless = certifiedState([0, 0, 0]);
    const partialReport = computeOfflineProgress(partial, 100, () => 0.5)!;
    const flawlessReport = computeOfflineProgress(flawless, 100, () => 0.5)!;

    expect(partialReport).toMatchObject({
      certifiedFloorsPerMin: 3,
      certifiedSurvivalRate: 0.6,
      itemRolls: 0,
      floorsAdvanced: 2,
      xpGained: 30,
      salvageShardsGained: 0,
      riftShardsGained: 6,
    });
    expect(flawlessReport).toMatchObject({
      certifiedSurvivalRate: 1,
      rewardEquivalentClears: 1,
      itemRolls: 1,
      floorsAdvanced: 3,
      xpGained: 50,
      salvageShardsGained: 0,
      riftShardsGained: 10,
    });
    expect(partialReport.rewardEquivalentClears).toBeCloseTo(0.6);
    expect(partialReport.itemsKept).toBeLessThan(flawlessReport.itemsKept);
    expect(partial.streak).toBe(6);
    expect(flawless.streak).toBe(10);
    expect(partial.floor).toBeGreaterThan(8);
    expect(flawless.floor).toBeGreaterThan(partial.floor);
    expect(partial.maxFloorThisSeason).toBe(partial.floor);
    expect(partial.highestFloorEver).toBe(partial.floor);
    expect(partial.certifiedClears.map((clear) => clear.floor)).toEqual([5, 6, 7]);
  });

  it('does not award currency, loot, or floor progress if a full clear does not fit', () => {
    const state = certifiedState([0, 2, 0], 200);
    const report = computeOfflineProgress(state, 30, () => 0.5)!;
    expect(report).toMatchObject({
      rewardEquivalentClears: 0,
      floorsAdvanced: 0,
      xpGained: 0,
      salvageShardsGained: 0,
      riftShardsGained: 0,
      itemsKept: 0,
      itemsSalvaged: 0,
    });
    expect(state.floor).toBe(8);
    expect(state.inventory).toHaveLength(0);
    expect(state.streak).toBe(10);
  });

  it('treats old certified clear records as deathless', () => {
    const state = certifiedState([0, 0, 0]);
    state.certifiedClears = [5, 6, 7].map((floor) => clearRecord(floor));
    const legacy = btoa(JSON.stringify({ v: 1, state }));
    const imported = importSaveString(legacy);
    const report = computeOfflineProgress(imported, 100, () => 0.5)!;
    expect(report).toMatchObject({ certifiedSurvivalRate: 1, rewardEquivalentClears: 1 });
  });

  it.each([
    ['push', 1, 36, 1800, 360, 18, 3],
    ['push', 12, 135, 6750, 1350, 18, 3],
    ['farm', 1, 72, 3600, 720, 36, 0],
    ['farm', 12, 270, 13500, 2700, 36, 0],
  ] as const)(
    'budgets %s rewards after %i hours independently of floor advances',
    (
      mode,
      hours,
      rewardEquivalentClears,
      xpGained,
      riftShardsGained,
      itemRolls,
      floorsAdvanced,
    ) => {
      const state = certifiedState([0, 0, 0]);
      state.floorMode = mode;
      if (mode === 'farm') {
        state.certifiedClears = state.certifiedClears.map((clear) => ({
          ...clear,
          mode,
          floor: state.floor,
        }));
      }
      const report = computeOfflineProgress(state, hours * 3600, () => 0.5);
      expect(report).toMatchObject({
        rewardEquivalentClears,
        xpGained,
        riftShardsGained,
        itemRolls,
        floorsAdvanced,
        // The Loot Filter kept or lost every roll. Historical item salvage isn't paid again.
        salvageShardsGained: 0,
      });
    },
  );

  it('credits the actual salvage produced by the Loot Filter for the budgeted item rolls', () => {
    const state = certifiedState([0, 0, 0]);
    state.lootFilter.tier1Unlocked = true;
    const before = state.salvageShards;
    const report = computeOfflineProgress(state, 3600, () => 0)!;
    expect(report.itemsSalvaged).toBe(report.itemRolls);
    expect(report.salvageShardsGained).toBeGreaterThan(0);
    expect(state.salvageShards - before).toBe(report.salvageShardsGained);
  });

  it('does not apply active Rift magic find to offline loot rolls', () => {
    const state = certifiedState([0, 0, 0]);
    state.equipment.weapon = null;
    state.equipment.chest = null;
    state.activeRiftMods = ['armored_elites'];
    const unmodified = structuredClone(state);
    unmodified.activeRiftMods = [];

    computeOfflineProgress(state, 3600, () => 0.45);
    computeOfflineProgress(unmodified, 3600, () => 0.45);

    expect(state.inventory.map((item) => item.rarity)).toEqual(
      unmodified.inventory.map((item) => item.rarity),
    );
    expect(state.activeRiftMods).toEqual(['armored_elites']);
  });

  it('uses the legacy drop estimate only for missing item counts and observes the time cap', () => {
    const state = certifiedState([0, 0, 0], 300);
    const missingCounts = state.certifiedClears.map((clear) => {
      const { itemsDropped: _itemsDropped, ...legacyClear } = clear;
      return legacyClear;
    });
    const legacy = btoa(
      JSON.stringify({ v: 1, state: { ...state, certifiedClears: missingCounts } }),
    );
    const imported = importSaveString(legacy);
    expect(computeOfflineProgress(imported, 36 * 3600, () => 0.5)).toMatchObject({
      elapsedSeconds: 12 * 3600,
      itemRolls: 5,
      floorsAdvanced: 3,
    });
    for (const clear of state.certifiedClears) clear.itemsDropped = 0;
    expect(computeOfflineProgress(state, 36 * 3600, () => 0.5)).toMatchObject({ itemRolls: 0 });
  });

  it('ignores malformed certified time and never applies non-finite rewards from old saves', () => {
    const state = certifiedState([0, 0, 0]);
    state.certifiedClears[0].durationSeconds = -20;
    expect(computeOfflineProgress(state, 3600)).toBeNull();

    state.certifiedClears[0].durationSeconds = 20;
    for (const clear of state.certifiedClears) {
      clear.xpGained = 1e308;
      clear.riftShardsGained = 1e308;
    }
    const imported = importSaveString(exportSaveString(state));
    expect(computeOfflineProgress(imported, 3600, () => 0.5)).toMatchObject({
      xpGained: 0,
      riftShardsGained: 0,
    });
  });

  it('caps offline advancement at three floors past live certification across repeated windows', () => {
    const state = certifiedState([0, 0, 0], 4);
    const firstReport = computeOfflineProgress(state, 12 * 3600, () => 0.5)!;
    expect(firstReport).toMatchObject({ rewardEquivalentClears: 675, floorsAdvanced: 3 });
    expect(state.floor).toBe(11);
    expect(state.maxFloorThisSeason).toBe(11);
    expect(state.highestFloorEver).toBe(11);

    const reloaded = importSaveString(exportSaveString(state));
    const secondReport = computeOfflineProgress(reloaded, 12 * 3600, () => 0.5)!;
    expect(secondReport).toMatchObject({ rewardEquivalentClears: 675, floorsAdvanced: 0 });
    expect(reloaded.floor).toBe(11);
  });
});
