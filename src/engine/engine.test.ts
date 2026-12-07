import { describe, expect, it } from 'vitest';
import { evaluateLootFilter, generateItem, processDroppedItem } from './loot';
import { exportSaveString, importSaveString } from './persistence';
import {
  computeOfflineProgress,
  createInitialGameState,
  createSimWorld,
  stepSimulation,
  triggerPrestige,
} from './simulation';
import {
  computeArmorDR,
  computeHeroStats,
  computeParagonYield,
  getStreakDropQtyBonus,
  monsterDamageForFloor,
  monsterHpForFloor,
} from './stats';

// Deterministic PRNG for repeatable combat tests
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('Rift Architect — Core Formulas', () => {
  it('computes Armor DR with diminishing returns: Armor / (Armor + 50 * Floor)', () => {
    expect(computeArmorDR(50, 1)).toBeCloseTo(0.5, 4);
    expect(computeArmorDR(100, 2)).toBeCloseTo(0.5, 4);
    expect(computeArmorDR(250, 5)).toBeCloseTo(0.5, 4);
    expect(computeArmorDR(0, 10)).toBe(0);
  });

  it('eases the mid-season enemy ramp and resumes the original growth after Floor 50', () => {
    expect(monsterHpForFloor(10) / monsterHpForFloor(1)).toBeCloseTo(1.18 ** 9, 1);
    expect(monsterHpForFloor(30) / monsterHpForFloor(20)).toBeLessThan(3);
    expect(monsterDamageForFloor(30) / monsterDamageForFloor(20)).toBeLessThan(2.5);
    expect(monsterHpForFloor(51) / monsterHpForFloor(50)).toBeCloseTo(1.18, 2);
    expect(monsterDamageForFloor(51) / monsterDamageForFloor(50)).toBeCloseTo(1.135, 2);
  });

  it('calculates Paragon yield as floor((MaxFloor - 40)^1.5) when MaxFloor >= 50', () => {
    expect(computeParagonYield(49)).toBe(0);
    expect(computeParagonYield(50)).toBe(Math.floor(Math.pow(10, 1.5))); // 31
    expect(computeParagonYield(60)).toBe(Math.floor(Math.pow(20, 1.5))); // 89
  });

  it('caps Streak Drop Quantity bonus at +200%', () => {
    expect(getStreakDropQtyBonus(0)).toBe(0);
    expect(getStreakDropQtyBonus(10)).toBeCloseTo(0.5, 4);
    expect(getStreakDropQtyBonus(40)).toBeCloseTo(2.0, 4);
    expect(getStreakDropQtyBonus(99)).toBeCloseTo(2.0, 4);
  });
});

describe('Rift Architect — 3-Tier Loot Filter', () => {
  it('salvages Common/Magic on Tier 1 while respecting Tier 2 stat exceptions', () => {
    const state = createInitialGameState();
    state.lootFilter.tier1Unlocked = true;
    state.lootFilter.autoSalvageRarities.common = true;
    state.lootFilter.autoSalvageRarities.rare = true;
    state.lootFilter.tier2Unlocked = true;
    state.lootFilter.tier2Rules = [
      {
        id: 'r1',
        minRarity: 'rare',
        stat1: 'attackSpeed',
        minVal1: 12,
        useSecondStat: true,
        stat2: 'critChance',
        minVal2: 5,
      },
    ];

    const commonItem = generateItem(5, 0, { forcedRarity: 'common', rng: mulberry32(1) });
    expect(evaluateLootFilter(commonItem, state.lootFilter, state.equipment, 10).action).toBe(
      'salvage',
    );

    const matchingRare = {
      id: 'rare_good',
      name: 'Gilded Grips',
      slot: 'gloves' as const,
      rarity: 'rare' as const,
      itemLevel: 10,
      requiredLevel: 5,
      affixes: [
        { stat: 'attackSpeed' as const, value: 15, label: '+15% Attack Speed' },
        { stat: 'critChance' as const, value: 6, label: '+6% Crit Chance' },
      ],
    };
    expect(evaluateLootFilter(matchingRare, state.lootFilter, state.equipment, 10).action).toBe(
      'keep',
    );
  });

  it('auto-equips higher-scored non-uniques on Tier 3, but NEVER auto-equips Uniques', () => {
    const state = createInitialGameState();
    state.level = 20;
    state.lootFilter.tier1Unlocked = true;
    state.lootFilter.tier2Unlocked = true;
    state.lootFilter.tier3Unlocked = true;
    state.lootFilter.tier3AutoEquipEnabled = true;

    const strongRareWeapon = {
      id: 'rare_wpn',
      name: 'Sovereign Runeblade',
      slot: 'weapon' as const,
      rarity: 'rare' as const,
      itemLevel: 20,
      requiredLevel: 10,
      affixes: [
        { stat: 'weaponDamage' as const, value: 150, label: '+150 Weapon Damage' },
        { stat: 'critChance' as const, value: 12, label: '+12% Crit Chance' },
      ],
    };
    const res1 = processDroppedItem(state, strongRareWeapon);
    expect(res1.outcome).toBe('equipped');
    expect(state.equipment.weapon?.id).toBe('rare_wpn');

    const uniqueWeapon = generateItem(25, 100, {
      forcedRarity: 'unique',
      forcedSlot: 'weapon',
      rng: mulberry32(42),
    });
    const decision = evaluateLootFilter(uniqueWeapon, state.lootFilter, state.equipment, 25);
    expect(decision.action).toBe('keep');
  });
});

describe('Rift Architect — Headless 10 Hz Simulation & Meta Loop', () => {
  it('advances combat, triggers gambits, and clears Floor 1 deterministically', () => {
    const rng = mulberry32(1337);
    const state = createInitialGameState();
    const world = createSimWorld(state, rng);

    let cleared = false;
    for (let i = 0; i < 1500; i++) {
      stepSimulation(state, world, rng);
      if (state.floor > 1) {
        cleared = true;
        break;
      }
    }

    expect(cleared).toBe(true);
    expect(state.streak).toBeGreaterThanOrEqual(1);
    expect(state.totalKills).toBeGreaterThan(10);
    expect(state.certifiedClears.length).toBeGreaterThanOrEqual(1);
  });

  it('resets Streak and clears Rift Modifiers on Hero death', () => {
    const rng = mulberry32(7);
    const state = createInitialGameState();
    state.floor = 25; // High floor so starter hero dies quickly
    state.streak = 12;
    state.activeRiftMods = ['volatile_packs', 'glass_cannon'];
    const world = createSimWorld(state, rng);

    for (let i = 0; i < 400; i++) {
      stepSimulation(state, world, rng);
      if (state.totalDeaths > 0) break;
    }

    expect(state.totalDeaths).toBeGreaterThan(0);
    expect(state.streak).toBe(0);
    expect(state.activeRiftMods.length).toBe(0);
  });

  it('supports Prestige with Heirloom Vault level-requirement removal and Base64 Save round-trip', () => {
    const state = createInitialGameState();
    state.maxFloorThisSeason = 55;
    const highUnique = generateItem(55, 200, {
      forcedRarity: 'unique',
      forcedSlot: 'ring',
      rng: mulberry32(9),
    });
    state.equipment.ring = highUnique;
    state.heirloomItem = { ...highUnique, requiredLevel: 1, isHeirloom: true };

    const { paragonGained } = triggerPrestige(state, 'vanguard');
    expect(paragonGained).toBe(computeParagonYield(55));
    expect(state.season).toBe(2);
    expect(state.floor).toBe(1);
    expect(state.equipment.ring?.isHeirloom).toBe(true);
    expect(state.equipment.ring?.requiredLevel).toBe(1);

    const encoded = exportSaveString(state);
    const decoded = importSaveString(encoded);
    expect(decoded.season).toBe(2);
    expect(decoded.paragonPoints).toBe(paragonGained);
    expect(decoded.equipment.ring?.name).toBe(highUnique.name);
  });

  it('computes analytical Offline Progress when 3 certified clears exist', () => {
    const state = createInitialGameState();
    state.certifiedClears = [
      {
        floor: 5,
        durationSeconds: 20,
        xpGained: 300,
        salvageGained: 40,
        riftShardsGained: 20,
        itemsDropped: 5,
      },
      {
        floor: 6,
        durationSeconds: 22,
        xpGained: 350,
        salvageGained: 45,
        riftShardsGained: 22,
        itemsDropped: 5,
      },
      {
        floor: 7,
        durationSeconds: 24,
        xpGained: 400,
        salvageGained: 50,
        riftShardsGained: 24,
        itemsDropped: 6,
      },
    ];
    const report = computeOfflineProgress(state, 3600, mulberry32(99));
    expect(report).not.toBeNull();
    expect(report!.floorsSimulated).toBeGreaterThan(100);
    expect(report!.xpGained).toBeGreaterThan(30000);
    expect(computeHeroStats(state).baseDps).toBeGreaterThan(0);
  });
});
