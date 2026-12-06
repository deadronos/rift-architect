import { create } from 'zustand';
import {
  CRAFTING_COSTS,
  INVENTORY_CAPACITY,
  LOOT_FILTER_UNLOCK_COSTS,
  PARAGON_NODES,
  RIFT_MODIFIERS,
  TICK_MS,
} from '../engine/data';
import { getSalvageValue, reforgeItem, upgradeItemRarity } from '../engine/loot';
import {
  clearLocalStorageSave,
  exportSaveString,
  importSaveString,
  loadFromLocalStorage,
  saveToLocalStorage,
} from '../engine/persistence';
import {
  computeOfflineProgress,
  createInitialGameState,
  createSimWorld,
  pushLog,
  SimWorld,
  stepSimulation,
  triggerPrestige,
} from '../engine/simulation';
import {
  computeHeroStats,
  getMaxFilterRules,
  getMaxGambitSlots,
  getParagonNodeCost,
} from '../engine/stats';
import {
  AutoEquipWeights,
  EquipmentSlot,
  GambitConditionId,
  GameState,
  HeroClassId,
  HeroDerivedStats,
  OfflineReport,
  ParagonNodeId,
  RiftModifierId,
  SkillId,
  StatFilterRule,
} from '../engine/types';

// Decoupled mutable simulation runtime — R3F reads this directly in useFrame without React re-renders
export interface SimRuntime {
  state: GameState;
  world: SimWorld;
  lastStepTimestamp: number;
  accumulatorMs: number;
  alpha: number; // 0..1 interpolation factor between 10 Hz ticks
}

function initRuntime(): { runtime: SimRuntime; offlineReport: OfflineReport | null } {
  const loaded = loadFromLocalStorage();
  const state = loaded ? loaded.state : createInitialGameState();
  let offlineReport: OfflineReport | null = null;
  if (loaded && loaded.elapsedSeconds >= 30) {
    offlineReport = computeOfflineProgress(state, loaded.elapsedSeconds);
  }
  const world = createSimWorld(state);
  return {
    runtime: {
      state,
      world,
      lastStepTimestamp: Date.now(),
      accumulatorMs: 0,
      alpha: 0,
    },
    offlineReport,
  };
}

const initial = initRuntime();
export const simRuntime: SimRuntime = initial.runtime;

export interface FloorHudSnapshot {
  floorNumber: number;
  kills: number;
  killQuota: number;
  bossSpawned: boolean;
  bossDefeated: boolean;
  bossHp: number;
  bossMaxHp: number;
  bossName: string | null;
  heroHp: number;
  heroMaxHp: number;
  heroBarrier: number;
  enemyCount: number;
  activeBuffs: {
    battleCry: boolean;
    haste: boolean;
  };
}

function buildHudSnapshot(world: SimWorld): FloorHudSnapshot {
  const boss = world.enemies.find((e) => e.kind === 'boss') ?? null;
  return {
    floorNumber: world.floorData.floorNumber,
    kills: world.floorData.kills,
    killQuota: world.floorData.killQuota,
    bossSpawned: world.floorData.bossSpawned,
    bossDefeated: world.floorData.bossDefeated,
    bossHp: boss ? Math.max(0, Math.round(boss.hp)) : 0,
    bossMaxHp: boss ? boss.maxHp : 0,
    bossName: boss ? boss.name : null,
    heroHp: Math.max(0, Math.round(world.hero.hp)),
    heroMaxHp: Math.round(world.hero.maxHp),
    heroBarrier: Math.round(world.hero.barrier),
    enemyCount: world.enemies.length,
    activeBuffs: {
      battleCry: world.hero.buffs.battleCryTicks > 0,
      haste: world.hero.buffs.hasteTicks > 0,
    },
  };
}

export interface GameStore {
  gameState: GameState;
  stats: HeroDerivedStats;
  hud: FloorHudSnapshot;
  offlineReport: OfflineReport | null;
  version: number;

  syncFromRuntime: () => void;
  dismissOfflineReport: () => void;

  // Controls
  toggleEcoMode: () => void;
  togglePaused: () => void;
  setSimSpeed: (speed: 1 | 2 | 4) => void;

  // Gear & Crafting
  equipItem: (itemId: string) => void;
  unequipSlot: (slot: EquipmentSlot) => void;
  salvageItem: (itemId: string) => void;
  salvageAllNonUnique: () => void;
  craftReforge: (itemId: string, isEquipped: boolean) => void;
  craftUpgrade: (itemId: string, isEquipped: boolean) => void;
  lockHeirloom: (slot: EquipmentSlot) => void;
  clearHeirloom: () => void;

  // Gambits
  addGambitSlot: () => void;
  updateGambit: (
    id: string,
    patch: Partial<{ enabled: boolean; skillId: SkillId; conditionId: GambitConditionId }>
  ) => void;
  moveGambit: (id: string, direction: -1 | 1) => void;
  removeGambit: (id: string) => void;

  // Loot Filter
  unlockFilterTier: (tier: 1 | 2 | 3) => void;
  toggleAutoSalvageRarity: (rarity: 'common' | 'magic' | 'rare' | 'epic') => void;
  addTier2Rule: () => void;
  updateTier2Rule: (id: string, patch: Partial<StatFilterRule>) => void;
  removeTier2Rule: (id: string) => void;
  toggleTier3AutoEquip: () => void;
  updateFilterWeight: (stat: keyof AutoEquipWeights, value: number) => void;

  // Rift Mods
  activateRiftMod: (modId: RiftModifierId) => void;

  // Paragon & Prestige
  buyParagonNode: (nodeId: ParagonNodeId) => void;
  performPrestige: (nextClass: HeroClassId) => void;

  // Persistence
  getExportString: () => string;
  importSave: (encoded: string) => { ok: boolean; error?: string };
  hardReset: () => void;
}

function cloneSnapshot(state: GameState): GameState {
  return {
    ...state,
    equipment: { ...state.equipment },
    inventory: [...state.inventory],
    gambits: state.gambits.map((g) => ({ ...g })),
    activeRiftMods: [...state.activeRiftMods],
    paragonRanks: { ...state.paragonRanks },
    certifiedClears: [...state.certifiedClears],
    log: [...state.log],
    lootFilter: {
      ...state.lootFilter,
      autoSalvageRarities: { ...state.lootFilter.autoSalvageRarities },
      tier2Rules: state.lootFilter.tier2Rules.map((r) => ({ ...r })),
      weights: { ...state.lootFilter.weights },
    },
  };
}

export const useGameStore = create<GameStore>((set, get) => ({
  gameState: cloneSnapshot(simRuntime.state),
  stats: computeHeroStats(simRuntime.state, simRuntime.world.hero.buffs),
  hud: buildHudSnapshot(simRuntime.world),
  offlineReport: initial.offlineReport,
  version: 0,

  syncFromRuntime: () => {
    set((prev) => ({
      gameState: cloneSnapshot(simRuntime.state),
      stats: computeHeroStats(simRuntime.state, simRuntime.world.hero.buffs),
      hud: buildHudSnapshot(simRuntime.world),
      version: prev.version + 1,
    }));
  },

  dismissOfflineReport: () => set({ offlineReport: null }),

  toggleEcoMode: () => {
    simRuntime.state.ecoMode = !simRuntime.state.ecoMode;
    saveToLocalStorage(simRuntime.state);
    get().syncFromRuntime();
  },

  togglePaused: () => {
    simRuntime.state.paused = !simRuntime.state.paused;
    simRuntime.lastStepTimestamp = Date.now();
    get().syncFromRuntime();
  },

  setSimSpeed: (speed) => {
    simRuntime.state.simSpeed = speed;
    get().syncFromRuntime();
  },

  equipItem: (itemId) => {
    const s = simRuntime.state;
    const idx = s.inventory.findIndex((i) => i.id === itemId);
    if (idx === -1) return;
    const item = s.inventory[idx];
    if (s.level < item.requiredLevel && !item.isHeirloom) return;

    const prevEquipped = s.equipment[item.slot];
    s.equipment[item.slot] = item;
    s.inventory.splice(idx, 1);
    if (prevEquipped) {
      s.inventory.splice(idx, 0, prevEquipped);
    }
    const stats = computeHeroStats(s, simRuntime.world.hero.buffs);
    simRuntime.world.hero.maxHp = stats.maxHp;
    simRuntime.world.hero.hp = Math.min(simRuntime.world.hero.hp, stats.maxHp);
    saveToLocalStorage(s);
    get().syncFromRuntime();
  },

  unequipSlot: (slot) => {
    const s = simRuntime.state;
    const item = s.equipment[slot];
    if (!item || s.inventory.length >= INVENTORY_CAPACITY) return;
    s.equipment[slot] = null;
    s.inventory.push(item);
    saveToLocalStorage(s);
    get().syncFromRuntime();
  },

  salvageItem: (itemId) => {
    const s = simRuntime.state;
    const idx = s.inventory.findIndex((i) => i.id === itemId);
    if (idx === -1) return;
    const [removed] = s.inventory.splice(idx, 1);
    s.salvageShards += getSalvageValue(removed);
    s.totalItemsSalvaged += 1;
    saveToLocalStorage(s);
    get().syncFromRuntime();
  },

  salvageAllNonUnique: () => {
    const s = simRuntime.state;
    const kept = [];
    let gained = 0;
    let count = 0;
    for (const item of s.inventory) {
      if (item.rarity === 'unique' || item.isHeirloom) {
        kept.push(item);
      } else {
        gained += getSalvageValue(item);
        count += 1;
      }
    }
    if (count === 0) return;
    s.inventory = kept;
    s.salvageShards += gained;
    s.totalItemsSalvaged += count;
    pushLog(s, 'system', `Salvaged ${count} items for +${gained} Salvage Shards.`);
    saveToLocalStorage(s);
    get().syncFromRuntime();
  },

  craftReforge: (itemId, isEquipped) => {
    const s = simRuntime.state;
    if (s.salvageShards < CRAFTING_COSTS.reforgeRare) return;
    if (isEquipped) {
      for (const slot of Object.keys(s.equipment) as EquipmentSlot[]) {
        const it = s.equipment[slot];
        if (it && it.id === itemId && (it.rarity === 'rare' || it.rarity === 'epic')) {
          s.salvageShards -= CRAFTING_COSTS.reforgeRare;
          s.equipment[slot] = reforgeItem(it);
          pushLog(s, 'system', `Reforged ${s.equipment[slot]!.name}.`);
          saveToLocalStorage(s);
          get().syncFromRuntime();
          return;
        }
      }
    } else {
      const idx = s.inventory.findIndex((i) => i.id === itemId);
      if (idx === -1) return;
      const it = s.inventory[idx];
      if (it.rarity !== 'rare' && it.rarity !== 'epic') return;
      s.salvageShards -= CRAFTING_COSTS.reforgeRare;
      s.inventory[idx] = reforgeItem(it);
      pushLog(s, 'system', `Reforged ${s.inventory[idx].name}.`);
      saveToLocalStorage(s);
      get().syncFromRuntime();
    }
  },

  craftUpgrade: (itemId, isEquipped) => {
    const s = simRuntime.state;
    const findItem = () => {
      if (isEquipped) {
        for (const slot of Object.keys(s.equipment) as EquipmentSlot[]) {
          if (s.equipment[slot]?.id === itemId) return { item: s.equipment[slot]!, slot };
        }
        return null;
      }
      const idx = s.inventory.findIndex((i) => i.id === itemId);
      return idx >= 0 ? { item: s.inventory[idx], idx } : null;
    };
    const found = findItem();
    if (!found) return;
    const cost =
      found.item.rarity === 'magic'
        ? CRAFTING_COSTS.upgradeMagic
        : found.item.rarity === 'rare'
          ? CRAFTING_COSTS.empowerEpic
          : Infinity;
    if (s.salvageShards < cost) return;
    s.salvageShards -= cost;
    const upgraded = upgradeItemRarity(found.item);
    if ('slot' in found && found.slot) {
      s.equipment[found.slot] = upgraded;
    } else if ('idx' in found && found.idx !== undefined) {
      s.inventory[found.idx] = upgraded;
    }
    pushLog(s, 'system', `Upgraded item to ${upgraded.rarity.toUpperCase()}: ${upgraded.name}!`);
    saveToLocalStorage(s);
    get().syncFromRuntime();
  },

  lockHeirloom: (slot) => {
    const s = simRuntime.state;
    const item = s.equipment[slot];
    if (!item) return;
    s.heirloomItem = { ...item, requiredLevel: 1, isHeirloom: true };
    pushLog(s, 'system', `Locked "${item.name}" into the Heirloom Vault.`);
    saveToLocalStorage(s);
    get().syncFromRuntime();
  },

  clearHeirloom: () => {
    simRuntime.state.heirloomItem = null;
    saveToLocalStorage(simRuntime.state);
    get().syncFromRuntime();
  },

  addGambitSlot: () => {
    const s = simRuntime.state;
    const maxSlots = getMaxGambitSlots(s);
    if (s.gambits.length >= maxSlots) return;
    s.gambits.push({
      id: `gambit_${Date.now().toString(36)}`,
      enabled: true,
      skillId: 'chain_lightning',
      conditionId: 'in_combat',
      lastTriggeredTick: -999,
    });
    saveToLocalStorage(s);
    get().syncFromRuntime();
  },

  updateGambit: (id, patch) => {
    const s = simRuntime.state;
    const g = s.gambits.find((x) => x.id === id);
    if (!g) return;
    Object.assign(g, patch);
    saveToLocalStorage(s);
    get().syncFromRuntime();
  },

  moveGambit: (id, direction) => {
    const s = simRuntime.state;
    const idx = s.gambits.findIndex((x) => x.id === id);
    const target = idx + direction;
    if (idx === -1 || target < 0 || target >= s.gambits.length) return;
    const [item] = s.gambits.splice(idx, 1);
    s.gambits.splice(target, 0, item);
    saveToLocalStorage(s);
    get().syncFromRuntime();
  },

  removeGambit: (id) => {
    const s = simRuntime.state;
    if (s.gambits.length <= 1) return;
    s.gambits = s.gambits.filter((g) => g.id !== id);
    saveToLocalStorage(s);
    get().syncFromRuntime();
  },

  unlockFilterTier: (tier) => {
    const s = simRuntime.state;
    if (tier === 1 && !s.lootFilter.tier1Unlocked && s.salvageShards >= LOOT_FILTER_UNLOCK_COSTS.tier1) {
      s.salvageShards -= LOOT_FILTER_UNLOCK_COSTS.tier1;
      s.lootFilter.tier1Unlocked = true;
      pushLog(s, 'system', 'Unlocked Loot Filter Tier 1: Auto-Salvage by Rarity!');
    } else if (
      tier === 2 &&
      s.lootFilter.tier1Unlocked &&
      !s.lootFilter.tier2Unlocked &&
      s.salvageShards >= LOOT_FILTER_UNLOCK_COSTS.tier2
    ) {
      s.salvageShards -= LOOT_FILTER_UNLOCK_COSTS.tier2;
      s.lootFilter.tier2Unlocked = true;
      pushLog(s, 'system', 'Unlocked Loot Filter Tier 2: Stat-Based Keep Exceptions!');
    } else if (
      tier === 3 &&
      s.lootFilter.tier2Unlocked &&
      !s.lootFilter.tier3Unlocked &&
      s.salvageShards >= LOOT_FILTER_UNLOCK_COSTS.tier3
    ) {
      s.salvageShards -= LOOT_FILTER_UNLOCK_COSTS.tier3;
      s.lootFilter.tier3Unlocked = true;
      s.lootFilter.tier3AutoEquipEnabled = true;
      pushLog(s, 'system', 'Unlocked Loot Filter Tier 3: Weighted Auto-Equip!');
    } else {
      return;
    }
    saveToLocalStorage(s);
    get().syncFromRuntime();
  },

  toggleAutoSalvageRarity: (rarity) => {
    simRuntime.state.lootFilter.autoSalvageRarities[rarity] =
      !simRuntime.state.lootFilter.autoSalvageRarities[rarity];
    saveToLocalStorage(simRuntime.state);
    get().syncFromRuntime();
  },

  addTier2Rule: () => {
    const s = simRuntime.state;
    if (s.lootFilter.tier2Rules.length >= getMaxFilterRules(s)) return;
    s.lootFilter.tier2Rules.push({
      id: `rule_${Date.now().toString(36)}`,
      minRarity: 'rare',
      stat1: 'weaponDamage',
      minVal1: 20,
      useSecondStat: false,
      stat2: 'critChance',
      minVal2: 5,
    });
    saveToLocalStorage(s);
    get().syncFromRuntime();
  },

  updateTier2Rule: (id, patch) => {
    const rule = simRuntime.state.lootFilter.tier2Rules.find((r) => r.id === id);
    if (!rule) return;
    Object.assign(rule, patch);
    saveToLocalStorage(simRuntime.state);
    get().syncFromRuntime();
  },

  removeTier2Rule: (id) => {
    simRuntime.state.lootFilter.tier2Rules = simRuntime.state.lootFilter.tier2Rules.filter(
      (r) => r.id !== id
    );
    saveToLocalStorage(simRuntime.state);
    get().syncFromRuntime();
  },

  toggleTier3AutoEquip: () => {
    simRuntime.state.lootFilter.tier3AutoEquipEnabled =
      !simRuntime.state.lootFilter.tier3AutoEquipEnabled;
    saveToLocalStorage(simRuntime.state);
    get().syncFromRuntime();
  },

  updateFilterWeight: (stat, value) => {
    simRuntime.state.lootFilter.weights[stat] = Math.max(0, Math.min(25, value));
    saveToLocalStorage(simRuntime.state);
    get().syncFromRuntime();
  },

  activateRiftMod: (modId) => {
    const s = simRuntime.state;
    if (s.activeRiftMods.includes(modId)) return;
    const def = RIFT_MODIFIERS[modId];
    if (!def || s.riftShards < def.cost) return;
    s.riftShards -= def.cost;
    s.activeRiftMods.push(modId);
    const stats = computeHeroStats(s, simRuntime.world.hero.buffs);
    simRuntime.world.hero.maxHp = stats.maxHp;
    simRuntime.world.hero.hp = Math.min(simRuntime.world.hero.hp, stats.maxHp);
    pushLog(s, 'system', `Attached Rift Modifier: ${def.name} (${def.riskText} / ${def.rewardText}).`);
    saveToLocalStorage(s);
    get().syncFromRuntime();
  },

  buyParagonNode: (nodeId) => {
    const s = simRuntime.state;
    const def = PARAGON_NODES.find((n) => n.id === nodeId);
    if (!def) return;
    const curRank = s.paragonRanks[nodeId] ?? 0;
    if (curRank >= def.maxRank) return;
    const cost = getParagonNodeCost(nodeId, curRank);
    if (s.paragonPoints < cost) return;
    s.paragonPoints -= cost;
    s.paragonRanks[nodeId] = curRank + 1;
    pushLog(s, 'system', `Upgraded Paragon Node: ${def.name} (Rank ${curRank + 1}/${def.maxRank}).`);
    saveToLocalStorage(s);
    get().syncFromRuntime();
  },

  performPrestige: (nextClass) => {
    const s = simRuntime.state;
    const res = triggerPrestige(s, nextClass);
    if (res.paragonGained <= 0) return;
    simRuntime.world = createSimWorld(s);
    saveToLocalStorage(s);
    get().syncFromRuntime();
  },

  getExportString: () => exportSaveString(simRuntime.state),

  importSave: (encoded) => {
    try {
      const imported = importSaveString(encoded);
      simRuntime.state = imported;
      simRuntime.world = createSimWorld(imported);
      simRuntime.lastStepTimestamp = Date.now();
      simRuntime.accumulatorMs = 0;
      saveToLocalStorage(imported);
      get().syncFromRuntime();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Invalid save data' };
    }
  },

  hardReset: () => {
    clearLocalStorageSave();
    simRuntime.state = createInitialGameState();
    simRuntime.world = createSimWorld(simRuntime.state);
    simRuntime.lastStepTimestamp = Date.now();
    simRuntime.accumulatorMs = 0;
    saveToLocalStorage(simRuntime.state);
    get().syncFromRuntime();
  },
}));

// Background-safe timestamp-delta 10 Hz simulation driver (decoupled from R3F render loop)
let loopStarted = false;
let autosaveCounter = 0;

export function startSimulationLoop(): () => void {
  if (loopStarted) return () => {};
  loopStarted = true;
  simRuntime.lastStepTimestamp = Date.now();

  let uiSyncAcc = 0;

  const intervalId = window.setInterval(() => {
    const now = Date.now();
    const rawDelta = Math.max(0, now - simRuntime.lastStepTimestamp);
    simRuntime.lastStepTimestamp = now;

    if (simRuntime.state.paused) {
      simRuntime.alpha = 0;
      return;
    }

    // Cap catch-up per interval to 30 seconds (300 ticks) so tab resume stays smooth
    const scaledDelta = Math.min(rawDelta, 30000) * simRuntime.state.simSpeed;
    simRuntime.accumulatorMs += scaledDelta;

    let stepped = 0;
    const maxStepsPerWake = 300;
    while (simRuntime.accumulatorMs >= TICK_MS && stepped < maxStepsPerWake) {
      stepSimulation(simRuntime.state, simRuntime.world);
      simRuntime.accumulatorMs -= TICK_MS;
      stepped += 1;
    }
    simRuntime.alpha = Math.min(1, simRuntime.accumulatorMs / TICK_MS);

    uiSyncAcc += rawDelta;
    if (uiSyncAcc >= 250) {
      uiSyncAcc = 0;
      useGameStore.getState().syncFromRuntime();
      autosaveCounter += 1;
      if (autosaveCounter >= 20) {
        // Autosave every ~5 seconds
        autosaveCounter = 0;
        saveToLocalStorage(simRuntime.state);
      }
    }
  }, 50);

  return () => {
    window.clearInterval(intervalId);
    loopStarted = false;
  };
}
