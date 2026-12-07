import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateItem } from './loot';
import {
  computeOfflineProgress,
  createInitialGameState,
  createSimWorld,
  stepSimulation,
} from './simulation';

function seededRun(seed: number) {
  let calls = 0;
  const rng = () => {
    seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
    calls += 1;
    return seed / 0x1_0000_0000;
  };
  vi.spyOn(Math, 'random').mockImplementation(rng);
  vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
  return { rng, calls: () => calls };
}

afterEach(() => vi.restoreAllMocks());

describe('simulation characterization', () => {
  it('keeps combat, reward rolls, and first portal clears in order for a seeded run', () => {
    const { rng, calls } = seededRun(0x4152);
    const state = createInitialGameState();
    const world = createSimWorld(state, rng);
    const transitions = [];

    for (let i = 0; i < 1_200 && state.floor < 4; i++) {
      const floorBefore = state.floor;
      const bossBefore = world.floorData.bossDefeated;
      stepSimulation(state, world, rng);
      if (!bossBefore && world.floorData.bossDefeated) {
        transitions.push(['boss', state.floor, state.tick, state.totalKills, calls()]);
      }
      if (state.floor !== floorBefore) {
        const clear = state.certifiedClears.at(-1)!;
        transitions.push(['portal', clear.floor, state.tick, clear.itemsDropped, calls()]);
      }
    }

    expect(transitions).toEqual([
      ['boss', 1, 183, 19, 271],
      ['portal', 1, 219, 7, 330],
      ['boss', 2, 377, 42, 499],
      ['portal', 2, 407, 5, 557],
      ['boss', 3, 576, 63, 780],
      ['portal', 3, 622, 10, 842],
    ]);
    expect(state.floor).toBe(4);
    expect(state.totalDeaths).toBe(0);
    expect(state.level).toBe(7);
    expect(state.inventory.filter((item) => item.rarity === 'unique')).toHaveLength(2);
  });

  it('fires only the first ready Gambit before movement and skips later phases on lethal damage', () => {
    const { rng } = seededRun(33);
    const state = createInitialGameState();
    const world = createSimWorld(state, rng);
    world.enemies = [];
    world.hero.hp = 1;
    for (const slot of state.gambits) slot.conditionId = 'always';
    const oldHero = world.hero;
    const doomedDrop = {
      id: 'later-loot',
      rarity: 'rare' as const,
      item: generateItem(10, 0, { forcedRarity: 'rare', rng }),
      x: oldHero.x,
      z: oldHero.z,
      spawnTick: -22,
      collected: false,
    };
    world.groundLoot = [doomedDrop];
    world.telegraphs = [
      {
        id: 'lethal',
        fromHero: false,
        x: oldHero.x,
        z: oldHero.z,
        radius: 2,
        damage: 100_000,
        elapsedTicks: 1,
        durationTicks: 2,
        color: '#ffffff',
      },
    ];

    stepSimulation(state, world, rng);
    expect(state.gambits.map((slot) => slot.lastTriggeredTick)).toEqual([1, -999, -999]);
    expect(oldHero.lastHitTick).toBe(1);
    expect(state.totalDeaths).toBe(1);
    expect(state.floorDeaths).toBe(1);
    expect(state.log[0].kind).toBe('death');
    expect(world.hero).not.toBe(oldHero);
    expect(doomedDrop.collected).toBe(false);
    expect(state.inventory).toHaveLength(0);
  });

  it('uses the certified scale and seeded rolls for offline rewards and Push advancement', () => {
    const { rng, calls } = seededRun(45);
    const state = createInitialGameState();
    state.floor = 4;
    state.maxFloorThisSeason = 4;
    state.certifiedClears = [1, 2, 3].map((floor) => ({
      floor,
      mode: 'push',
      durationSeconds: 20,
      deaths: floor === 2 ? 1 : 0,
      xpGained: 50,
      salvageGained: 10,
      riftShardsGained: 12,
      itemsDropped: 2,
    }));
    const report = computeOfflineProgress(state, 300, rng);
    expect(report).toMatchObject({
      certifiedSurvivalRate: 0.75,
      rewardEquivalentClears: 2.25,
      floorsAdvanced: 3,
      xpGained: 112,
      salvageShardsGained: 0,
      riftShardsGained: 13,
      itemRolls: 3,
      itemsKept: 3,
    });
    expect(state.floor).toBe(7);
    expect(state.level).toBe(2);
    expect(calls()).toBe(28);
  });
});
