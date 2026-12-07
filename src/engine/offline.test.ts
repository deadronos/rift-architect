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
      floorsSimulated: 3,
      floorsAdvanced: 2,
      xpGained: 150,
      salvageShardsGained: 30,
      riftShardsGained: 60,
    });
    expect(flawlessReport).toMatchObject({
      certifiedSurvivalRate: 1,
      floorsSimulated: 5,
      floorsAdvanced: 3,
      xpGained: 250,
      salvageShardsGained: 50,
      riftShardsGained: 100,
    });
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
      floorsSimulated: 0,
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
    expect(report).toMatchObject({ certifiedSurvivalRate: 1, floorsSimulated: 5 });
  });

  it('caps offline advancement at three floors past live certification across repeated windows', () => {
    const state = certifiedState([0, 0, 0], 4);
    const firstReport = computeOfflineProgress(state, 12 * 3600, () => 0.5)!;
    expect(firstReport).toMatchObject({ floorsSimulated: 10800, floorsAdvanced: 3 });
    expect(state.floor).toBe(11);
    expect(state.maxFloorThisSeason).toBe(11);
    expect(state.highestFloorEver).toBe(11);

    const reloaded = importSaveString(exportSaveString(state));
    const secondReport = computeOfflineProgress(reloaded, 12 * 3600, () => 0.5)!;
    expect(secondReport).toMatchObject({ floorsSimulated: 10800, floorsAdvanced: 0 });
    expect(reloaded.floor).toBe(11);
  });
});
