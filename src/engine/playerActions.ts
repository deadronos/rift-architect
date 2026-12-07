import {
  CRAFTING_COSTS,
  INVENTORY_CAPACITY,
  LOOT_FILTER_UNLOCK_COSTS,
  PARAGON_NODES,
  RIFT_MODIFIERS,
} from './data';
import { getSalvageValue, reforgeItem, upgradeItemRarity } from './loot';
import { changeFloorMode, createSimWorld, pushLog, type SimWorld, triggerPrestige } from './simulation';
import {
  computeHeroStats,
  getMaxFilterRules,
  getMaxGambitSlots,
  getParagonNodeCost,
} from './stats';
import type {
  AutoEquipWeights,
  EquipmentSlot,
  FloorMode,
  GambitConditionId,
  GameState,
  HeroClassId,
  ParagonNodeId,
  RiftModifierId,
  SkillId,
  StatFilterRule,
} from './types';

export interface PlayerActions {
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
  setFloorMode: (mode: FloorMode, farmFloor?: number) => void;

  // Paragon & Prestige
  buyParagonNode: (nodeId: ParagonNodeId) => void;
  performPrestige: (nextClass: HeroClassId) => void;
}

type ActionName = keyof PlayerActions;
export type PlayerAction = {
  [Name in ActionName]: [Name, ...Parameters<PlayerActions[Name]>];
}[ActionName];

type ActionRuntime = { state: GameState; world: SimWorld };

function bindPlayerActions(simRuntime: ActionRuntime): PlayerActions {
  return {
    toggleEcoMode: () => {
      simRuntime.state.ecoMode = !simRuntime.state.ecoMode;
    },

    togglePaused: () => {
      simRuntime.state.paused = !simRuntime.state.paused;
    },

    setSimSpeed: (speed) => {
      simRuntime.state.simSpeed = speed;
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
    },

    unequipSlot: (slot) => {
      const s = simRuntime.state;
      const item = s.equipment[slot];
      if (!item || s.inventory.length >= INVENTORY_CAPACITY) return;
      s.equipment[slot] = null;
      s.inventory.push(item);
    },

    salvageItem: (itemId) => {
      const s = simRuntime.state;
      const idx = s.inventory.findIndex((i) => i.id === itemId);
      if (idx === -1) return;
      const [removed] = s.inventory.splice(idx, 1);
      s.salvageShards += getSalvageValue(removed);
      s.totalItemsSalvaged += 1;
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
    },

    lockHeirloom: (slot) => {
      const s = simRuntime.state;
      const item = s.equipment[slot];
      if (!item) return;
      s.heirloomItem = { ...item, requiredLevel: 1, isHeirloom: true };
      pushLog(s, 'system', `Locked "${item.name}" into the Heirloom Vault.`);
    },

    clearHeirloom: () => {
      simRuntime.state.heirloomItem = null;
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
    },

    updateGambit: (id, patch) => {
      const s = simRuntime.state;
      const g = s.gambits.find((x) => x.id === id);
      if (!g) return;
      Object.assign(g, patch);
    },

    moveGambit: (id, direction) => {
      const s = simRuntime.state;
      const idx = s.gambits.findIndex((x) => x.id === id);
      const target = idx + direction;
      if (idx === -1 || target < 0 || target >= s.gambits.length) return;
      const [item] = s.gambits.splice(idx, 1);
      s.gambits.splice(target, 0, item);
    },

    removeGambit: (id) => {
      const s = simRuntime.state;
      if (s.gambits.length <= 1) return;
      s.gambits = s.gambits.filter((g) => g.id !== id);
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
    },

    toggleAutoSalvageRarity: (rarity) => {
      simRuntime.state.lootFilter.autoSalvageRarities[rarity] =
        !simRuntime.state.lootFilter.autoSalvageRarities[rarity];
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
    },

    updateTier2Rule: (id, patch) => {
      const rule = simRuntime.state.lootFilter.tier2Rules.find((r) => r.id === id);
      if (!rule) return;
      Object.assign(rule, patch);
    },

    removeTier2Rule: (id) => {
      simRuntime.state.lootFilter.tier2Rules = simRuntime.state.lootFilter.tier2Rules.filter(
        (r) => r.id !== id
      );
    },

    toggleTier3AutoEquip: () => {
      simRuntime.state.lootFilter.tier3AutoEquipEnabled =
        !simRuntime.state.lootFilter.tier3AutoEquipEnabled;
    },

    updateFilterWeight: (stat, value) => {
      simRuntime.state.lootFilter.weights[stat] = Math.max(0, Math.min(25, value));
    },

    setFloorMode: (mode, farmFloor) => {
      simRuntime.world = changeFloorMode(simRuntime.state, simRuntime.world, mode, farmFloor);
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
    },

    performPrestige: (nextClass) => {
      const s = simRuntime.state;
      const res = triggerPrestige(s, nextClass);
      if (res.paragonGained <= 0) return;
      simRuntime.world = createSimWorld(s);
    },
  };
}

export function createPlayerActionHandler(runtime: ActionRuntime): (action: PlayerAction) => void {
  const handlers = bindPlayerActions(runtime);
  return ([name, ...args]) => {
    if (!Object.hasOwn(handlers, name)) return;
    // Each action tuple couples its name with the corresponding handler's parameter list.
    (handlers[name] as (...parameters: typeof args) => void)(...args);
  };
}
