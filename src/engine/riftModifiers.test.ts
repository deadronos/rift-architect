import { describe, expect, it } from 'vitest';
import { RIFT_MODIFIERS } from './data';
import { exportSaveString, importSaveString } from './persistence';
import { createPlayerActionHandler } from './playerActions';
import { computeOfflineProgress, createInitialGameState, createSimWorld } from './simulation';
import { applyDamageToHero, handleEnemyDeath } from './simulation/damage';
import { advanceFloor, spawnFloorBoss } from './simulation/encounter';
import type { RiftModifierId } from './types';

const rng = () => 0.5;
// Use a floor past the early loot curve for fixed-count payout and rarity samples.
const payoutFloor = 11;
const allMods = Object.values(RIFT_MODIFIERS).map((mod) => mod.id);

describe('rift modifier timing', () => {
  it('charges once and applies all effects together after the live portal clear', () => {
    const state = createInitialGameState();
    state.riftShards = 100;
    const world = createSimWorld(state, rng);
    const act = createPlayerActionHandler({ state, world });
    const baseHp = world.hero.maxHp;

    act(['activateRiftMod', 'dense_floors']);
    act(['activateRiftMod', 'dense_floors']);
    act(['activateRiftMod', 'glass_cannon']);
    expect(state.riftShards).toBe(40);
    expect(state.activeRiftMods).toEqual([]);
    expect(state.queuedRiftMods).toEqual(['dense_floors', 'glass_cannon']);
    expect(world.hero.maxHp).toBe(baseHp);
    expect(world.floorData.killQuota).toBe(14);

    spawnFloorBoss(state, world);
    const boss = world.enemies.at(-1)!;
    handleEnemyDeath(state, world, boss, rng);

    const baseline = createInitialGameState();
    const baselineWorld = createSimWorld(baseline, rng);
    handleEnemyDeath(baseline, baselineWorld, boss, rng);
    expect(baselineWorld.groundLoot.length).toBeGreaterThan(0);

    advanceFloor(state, world, rng);
    expect(state.certifiedClears[0]).toMatchObject({
      xpGained: 85,
      riftShardsGained: 12,
      itemsDropped: baselineWorld.groundLoot.length,
    });
    expect(state.activeRiftMods).toEqual(['dense_floors', 'glass_cannon']);
    expect(state.queuedRiftMods).toEqual([]);
    expect(world.hero.maxHp).toBeLessThan(baseHp);
    expect(world.floorData.killQuota).toBe(23);
    act(['activateRiftMod', 'dense_floors']);
    expect(state.riftShards).toBe(52);
  });

  it('restores a queued purchase without applying it on reload, offline progress, or floor switch', () => {
    const state = createInitialGameState();
    state.floor = 4;
    state.maxFloorThisSeason = 4;
    state.clearedFloorRanges = [[1, 3]];
    state.certifiedClears = [1, 2, 3].map((floor) => ({
      floor,
      mode: 'push',
      durationSeconds: 30,
      deaths: 0,
      xpGained: 10,
      salvageGained: 0,
      riftShardsGained: 3,
      itemsDropped: 0,
    }));
    createPlayerActionHandler({ state, world: createSimWorld(state, rng) })([
      'activateRiftMod',
      'dense_floors',
    ]);

    const saved = importSaveString(exportSaveString(state));
    const baseline = importSaveString(exportSaveString(state));
    baseline.queuedRiftMods = [];
    const report = computeOfflineProgress(saved, 60, rng);
    expect(report?.floorsAdvanced).toBeGreaterThan(0);
    expect(report).toEqual(computeOfflineProgress(baseline, 60, rng));
    const runtime = { state: saved, world: createSimWorld(saved, rng) };
    createPlayerActionHandler(runtime)(['setFloorMode', 'farm', 1]);
    expect(runtime.world.floorData.killQuota).toBe(14);
    expect(saved).toMatchObject({ activeRiftMods: [], queuedRiftMods: ['dense_floors'] });

    advanceFloor(saved, runtime.world, rng);
    expect(saved).toMatchObject({ floor: 1, activeRiftMods: ['dense_floors'], queuedRiftMods: [] });
    expect(runtime.world.floorData.killQuota).toBe(21);
  });

  it('hydrates legacy active mods and discards both sets on death without refund', () => {
    const state = importSaveString(
      btoa(JSON.stringify({ state: { floor: 1, activeRiftMods: ['glass_cannon'] } })),
    );
    expect(state.queuedRiftMods).toEqual([]);
    const world = createSimWorld(state, rng);
    createPlayerActionHandler({ state, world })(['activateRiftMod', 'dense_floors']);

    applyDamageToHero(state, world, 100000, rng);
    expect(state).toMatchObject({ activeRiftMods: [], queuedRiftMods: [], riftShards: 5 });
    expect(world.floorData.killQuota).toBe(14);
    expect(world.hero.maxHp).toBe(createSimWorld(state, rng).hero.maxHp);
  });

  it('applies the Glass Cannon unique weight to boss drops only after activation', () => {
    const state = createInitialGameState();
    state.floor = payoutFloor;
    state.equipment = {
      weapon: null,
      helm: null,
      chest: null,
      gloves: null,
      boots: null,
      ring: null,
    };
    state.riftShards = 40;
    const runtime = { state, world: createSimWorld(state, rng) };
    createPlayerActionHandler(runtime)(['activateRiftMod', 'glass_cannon']);
    const lootRng = () => 0.9;
    spawnFloorBoss(state, runtime.world);
    handleEnemyDeath(state, runtime.world, runtime.world.enemies.at(-1)!, lootRng);
    expect(runtime.world.groundLoot.map(({ rarity }) => rarity)).toEqual(['epic', 'epic']);

    advanceFloor(state, runtime.world, rng);
    spawnFloorBoss(state, runtime.world);
    handleEnemyDeath(state, runtime.world, runtime.world.enemies.at(-1)!, lootRng);
    expect(runtime.world.groundLoot.map(({ rarity }) => rarity)).toEqual(['unique', 'unique']);
  });

  it.each<{ mods: RiftModifierId[]; xp: number; shards: number; drops: number }>([
    { mods: [], xp: 264, shards: 18, drops: 2 },
    { mods: ['volatile_packs'], xp: 264, shards: 32, drops: 2 },
    { mods: ['dense_floors'], xp: 370, shards: 18, drops: 3 },
    { mods: ['glass_cannon'], xp: 264, shards: 18, drops: 2 },
    { mods: ['frenzied_haste'], xp: 304, shards: 22, drops: 4 },
    { mods: ['armored_elites'], xp: 317, shards: 23, drops: 2 },
    { mods: ['boss_rush'], xp: 343, shards: 40, drops: 3 },
    { mods: allMods, xp: 663, shards: 107, drops: 5 },
  ])('pays floor 11 boss rewards for $mods', ({ mods, xp, shards, drops }) => {
    const state = createInitialGameState();
    state.floor = payoutFloor;
    state.activeRiftMods = mods;
    const world = createSimWorld(state, rng);
    spawnFloorBoss(state, world);
    handleEnemyDeath(state, world, world.enemies.at(-1)!, rng);

    expect(world.floorXpAcc).toBe(xp);
    expect(world.floorRiftShardsAcc).toBe(shards);
    expect(world.groundLoot).toHaveLength(drops);
  });
});
