import { gameRng, newSeed, nextRunId, type Random, type RandomState } from '../random';
import { PRESTIGE_UNLOCK_FLOOR } from '../data';
import { createDefaultFirstRunGuidance } from '../firstRunGuidance';
import { generateItem } from '../loot';
import { createDefaultPushFarmGuidanceState } from '../pushFarmGuidance';
import { computeParagonYield, xpRequiredForLevel } from '../stats';
import type { GameState, HeroClassId, ParagonNodeId } from '../types';
import { pushLog } from './world';

export function createDefaultParagonRanks(): Record<ParagonNodeId, number> {
  return {
    extra_skill_slot: 0,
    filter_logic_gate: 0,
    global_damage: 0,
    global_ehp: 0,
    global_mf: 0,
    clear_speed: 0,
    starting_shards: 0,
    unlock_arcanist: 0,
    unlock_shadowblade: 0,
  };
}

function starterEquipment(state: RandomState, rng: Random) {
  return {
    weapon: generateItem(1, 0, {
      forcedRarity: 'magic',
      forcedSlot: 'weapon',
      rng,
      id: nextRunId(state, 'itm'),
    }),
    chest: generateItem(1, 0, {
      forcedRarity: 'common',
      forcedSlot: 'chest',
      rng,
      id: nextRunId(state, 'itm'),
    }),
  };
}

export function createInitialGameState({
  seed = newSeed(),
  rng,
  savedAt = Date.now(),
}: { seed?: number; rng?: Random; savedAt?: number } = {}): GameState {
  const randomState = { rngState: seed >>> 0, nextId: 1 };
  const starters = starterEquipment(randomState, rng ?? gameRng(randomState));

  return {
    ...randomState,
    tick: 0,
    season: 1,
    heroClass: 'vanguard',
    level: 1,
    xp: 0,
    xpToNext: xpRequiredForLevel(1),
    floor: 1,
    floorMode: 'push',
    clearedFloorRanges: [],
    maxFloorThisSeason: 1,
    highestFloorEver: 1,
    streak: 0,
    salvageShards: 15,
    riftShards: 25,
    paragonPoints: 0,
    totalParagonEarned: 0,
    paragonRanks: createDefaultParagonRanks(),
    equipment: {
      weapon: starters.weapon,
      helm: null,
      chest: starters.chest,
      gloves: null,
      boots: null,
      ring: null,
    },
    inventory: [],
    uniqueClaimOverflow: [],
    heirloomItem: null,
    gambits: [
      {
        id: 'gambit_1',
        enabled: true,
        skillId: 'health_potion',
        conditionId: 'hp_below_40',
        lastTriggeredTick: -999,
      },
      {
        id: 'gambit_2',
        enabled: true,
        skillId: 'whirlwind',
        conditionId: 'enemies_melee_3',
        lastTriggeredTick: -999,
      },
      {
        id: 'gambit_3',
        enabled: true,
        skillId: 'dash',
        conditionId: 'boss_telegraph_or_ooc_2s',
        lastTriggeredTick: -999,
      },
    ],
    lootFilter: {
      tier1Unlocked: false,
      tier2Unlocked: false,
      tier3Unlocked: false,
      autoSalvageRarities: {
        common: true,
        magic: false,
        rare: false,
        epic: false,
      },
      tier2Rules: [
        {
          id: 'rule_1',
          minRarity: 'rare',
          stat1: 'attackSpeed',
          minVal1: 12,
          useSecondStat: true,
          stat2: 'critChance',
          minVal2: 5,
        },
      ],
      tier3AutoEquipEnabled: false,
      weights: {
        weaponDamage: 1.5,
        attackSpeed: 2.2,
        critChance: 3.0,
        critMult: 1.2,
        maxHp: 0.25,
        armor: 0.4,
        resistance: 1.8,
        moveSpeed: 1.0,
        magicFind: 0.6,
        skillLevel: 18.0,
      },
    },
    autoSalvageGuidanceDismissed: false,
    activeRiftMods: [],
    queuedRiftMods: [],
    certifiedClears: [],
    floorStartedAtTick: null,
    floorDeaths: 0,
    pushFarmGuidance: createDefaultPushFarmGuidanceState(),
    log: [
      {
        id: 'log_init',
        tick: 0,
        kind: 'system',
        message: 'Rift Architect initialized. Hero deployed to Floor 1.',
      },
    ],
    ecoMode: false,
    paused: false,
    simSpeed: 1,
    lastSavedAt: savedAt,
    totalKills: 0,
    totalDeaths: 0,
    lastDeath: null,
    totalItemsSalvaged: 0,
    totalItemsLost: 0,
    recentLootDrops: [],
    firstRunGuidance: createDefaultFirstRunGuidance(),
  };
}

export function triggerPrestige(
  state: GameState,
  nextClass: HeroClassId,
  rng = gameRng(state),
): { paragonGained: number } {
  if (state.maxFloorThisSeason < PRESTIGE_UNLOCK_FLOOR) {
    return { paragonGained: 0 };
  }

  const paragonGained = computeParagonYield(state.maxFloorThisSeason);
  state.paragonPoints += paragonGained;
  state.totalParagonEarned += paragonGained;
  state.season += 1;
  state.heroClass = nextClass;

  // Reset seasonal progress
  state.level = 1;
  state.xp = 0;
  state.xpToNext = xpRequiredForLevel(1);
  state.floor = 1;
  state.floorMode = 'push';
  state.clearedFloorRanges = [];
  state.maxFloorThisSeason = 1;
  state.streak = 0;
  state.activeRiftMods = [];
  state.queuedRiftMods = [];
  state.certifiedClears = [];
  state.floorStartedAtTick = null;
  state.floorDeaths = 0;
  state.inventory = [];
  state.uniqueClaimOverflow = [];

  // Seed Capital Paragon passive
  const seedRank = state.paragonRanks.starting_shards ?? 0;
  state.salvageShards = 15 + seedRank * 80;
  state.riftShards = 25 + seedRank * 60;

  // Fresh starter equipment + Heirloom carry-over (level requirement removed!)
  const starters = starterEquipment(state, rng);
  state.equipment = {
    weapon: starters.weapon,
    helm: null,
    chest: starters.chest,
    gloves: null,
    boots: null,
    ring: null,
  };

  if (state.heirloomItem) {
    const heirloomCopy = {
      ...state.heirloomItem,
      requiredLevel: 1,
      isHeirloom: true,
    };
    state.equipment[heirloomCopy.slot] = heirloomCopy;
  }

  pushLog(
    state,
    'system',
    `Season ${state.season} begun! Earned +${paragonGained} Paragon.${state.heirloomItem ? ` Heirloom "${state.heirloomItem.name}" carried over!` : ''}`,
  );

  return { paragonGained };
}
