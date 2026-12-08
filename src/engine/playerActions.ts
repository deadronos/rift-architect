import { gameRng, nextRunId } from './random';
import {
  CRAFTING_COSTS,
  EQUIPMENT_SLOTS,
  GAMBIT_CONDITIONS,
  INVENTORY_CAPACITY,
  LOOT_FILTER_UNLOCK_COSTS,
  MAX_AUTO_EQUIP_WEIGHT,
  PARAGON_NODES,
  RIFT_MODIFIERS,
  SKILLS,
  STAT_META,
} from './data';
import { isValidAutoSalvageRarities } from './autoSalvageGuidance';
import { clearGambitEditGuidanceIfRemoved, recordGambitEditForGuidance } from './firstRunGuidance';
import { parseGambitCondition, type GambitCondition } from './gambitConditions';
import { getSalvageValue, hasValidTier2RuleOptions, reforgeItem, upgradeItemRarity } from './loot';
import { dismissPushFarmGuidanceState } from './pushFarmGuidance';
import {
  changeFloorMode,
  createSimWorld,
  pushLog,
  type SimWorld,
  triggerPrestige,
} from './simulation';
import {
  computeHeroStats,
  getMaxFilterRules,
  getMaxGambitSlots,
  getParagonNodeCost,
  getParagonNodeStatus,
} from './stats';
import type {
  Affix,
  AutoEquipWeights,
  EquipmentSlot,
  FloorMode,
  GambitConditionId,
  GameState,
  HeroClassId,
  ParagonNodeId,
  PushFarmGuidanceReason,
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
  salvageAllNonUnique: (itemIds?: string[]) => void;
  claimOverflowItem: (itemId: string) => void;
  claimAllOverflow: () => void;
  craftReforge: (itemId: string, isEquipped: boolean, lock?: Pick<Affix, 'stat' | 'value'>) => void;
  craftUpgrade: (itemId: string, isEquipped: boolean) => void;
  lockHeirloom: (slot: EquipmentSlot) => void;
  clearHeirloom: () => void;

  // Gambits
  addGambitSlot: () => void;
  updateGambit: (
    id: string,
    patch: Partial<{
      enabled: boolean;
      skillId: SkillId;
      conditionId: GambitConditionId;
      condition: GambitCondition;
    }>,
  ) => void;
  moveGambit: (id: string, direction: -1 | 1) => void;
  removeGambit: (id: string) => void;

  // Loot Filter
  unlockFilterTier: (tier: 1 | 2 | 3) => void;
  toggleAutoSalvageRarity: (rarity: 'common' | 'magic' | 'rare' | 'epic') => void;
  dismissAutoSalvageGuidance: () => void;
  applyAutoSalvageRules: (
    rarities: GameState['lootFilter']['autoSalvageRarities'],
    unlockTier1?: boolean,
  ) => void;
  addTier2Rule: () => void;
  updateTier2Rule: (id: string, patch: Partial<Omit<StatFilterRule, 'id'>>) => void;
  removeTier2Rule: (id: string) => void;
  toggleTier3AutoEquip: () => void;
  updateFilterWeight: (stat: keyof AutoEquipWeights, value: number) => void;

  // Rift Mods
  activateRiftMod: (modId: RiftModifierId) => void;
  setFloorMode: (mode: FloorMode, farmFloor?: number) => void;
  dismissPushFarmGuidance: (reason?: PushFarmGuidanceReason) => void;

  // Paragon & Prestige
  buyParagonNode: (nodeId: ParagonNodeId) => void;
  performPrestige: (nextClass: HeroClassId) => void;

  // First-Run Guidance
  dismissFirstRunGuidance: () => void;
}

type ActionName = keyof PlayerActions;
export type PlayerAction = {
  [Name in ActionName]: [Name, ...Parameters<PlayerActions[Name]>];
}[ActionName];

type ActionRuntime = { state: GameState; world: SimWorld };

function bindPlayerActions(simRuntime: ActionRuntime, rng: () => number): PlayerActions {
  return {
    toggleEcoMode: () => {
      simRuntime.state.ecoMode = !simRuntime.state.ecoMode;
      simRuntime.world.damageNumbers.length = 0;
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

    salvageAllNonUnique: (itemIds) => {
      const s = simRuntime.state;
      const allowedIds = Array.isArray(itemIds) ? new Set(itemIds) : null;
      const kept = [];
      let gained = 0;
      let count = 0;
      for (const item of s.inventory) {
        if (
          item.rarity === 'unique' ||
          item.isHeirloom ||
          (allowedIds !== null && !allowedIds.has(item.id))
        ) {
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

    claimOverflowItem: (itemId) => {
      const s = simRuntime.state;
      if (s.inventory.length >= INVENTORY_CAPACITY) return;
      const idx = s.uniqueClaimOverflow.findIndex((i) => i.id === itemId);
      if (idx === -1) return;
      const [claimed] = s.uniqueClaimOverflow.splice(idx, 1);
      s.inventory.push(claimed);
      pushLog(s, 'loot', `Claimed ${claimed.name} from Unique Claim Overflow.`);
    },

    claimAllOverflow: () => {
      const s = simRuntime.state;
      let claimedCount = 0;
      while (s.uniqueClaimOverflow.length > 0 && s.inventory.length < INVENTORY_CAPACITY) {
        const claimed = s.uniqueClaimOverflow.shift();
        if (!claimed) break;
        s.inventory.push(claimed);
        claimedCount += 1;
      }
      if (claimedCount === 0) return;
      pushLog(
        s,
        'loot',
        `Claimed ${claimedCount} Unique ${claimedCount === 1 ? 'item' : 'items'} from Claim Overflow.`,
      );
    },

    craftReforge: (itemId, isEquipped, lock) => {
      const s = simRuntime.state;
      const cost = lock === undefined ? CRAFTING_COSTS.reforgeRare : CRAFTING_COSTS.reforgeWithLock;
      if (typeof isEquipped !== 'boolean' || s.salvageShards < cost) return;

      const slot = isEquipped
        ? EQUIPMENT_SLOTS.find(({ id }) => s.equipment[id]?.id === itemId)?.id
        : undefined;
      const index = isEquipped ? -1 : s.inventory.findIndex((item) => item.id === itemId);
      const item = slot ? s.equipment[slot] : s.inventory[index];
      if (!item || (item.rarity !== 'rare' && item.rarity !== 'epic')) return;

      let lockedAffix: Affix | undefined;
      if (lock !== undefined) {
        if (
          !lock ||
          typeof lock !== 'object' ||
          Array.isArray(lock) ||
          !Number.isFinite(lock.value)
        )
          return;
        lockedAffix = item.affixes.find(
          (affix) => affix.stat === lock.stat && affix.value === lock.value,
        );
        if (!lockedAffix) return;
      }

      const reforged = reforgeItem(item, rng, lockedAffix);
      s.salvageShards -= cost;
      if (slot) s.equipment[slot] = reforged;
      else s.inventory[index] = reforged;
      const preserved = lockedAffix ? ` (kept ${lockedAffix.label})` : '';
      pushLog(s, 'system', `Reforged ${reforged.name}${preserved}.`);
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
      const upgraded = upgradeItemRarity(found.item, rng);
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
      const newSlot = {
        id: nextRunId(s, 'gambit'),
        enabled: true,
        skillId: 'chain_lightning' as const,
        conditionId: 'in_combat' as const,
        lastTriggeredTick: -999,
      };
      s.gambits.push(newSlot);
      recordGambitEditForGuidance(s, newSlot);
    },

    updateGambit: (id, patch) => {
      const s = simRuntime.state;
      const g = s.gambits.find((x) => x.id === id);
      if (!g || !patch || typeof patch !== 'object' || Array.isArray(patch)) return;
      if (patch.skillId !== undefined && !Object.hasOwn(SKILLS, patch.skillId)) return;
      if (patch.conditionId !== undefined && !Object.hasOwn(GAMBIT_CONDITIONS, patch.conditionId))
        return;
      if (patch.enabled !== undefined && typeof patch.enabled !== 'boolean') return;
      const custom =
        patch.condition === undefined ? undefined : parseGambitCondition(patch.condition);
      if (custom === null) return;

      const changed =
        (patch.skillId !== undefined && patch.skillId !== g.skillId) ||
        (patch.conditionId !== undefined &&
          (patch.conditionId !== g.conditionId || Boolean(g.condition))) ||
        (custom !== undefined && JSON.stringify(custom) !== JSON.stringify(g.condition)) ||
        (patch.enabled !== undefined && patch.enabled !== g.enabled);

      if (patch.enabled !== undefined) g.enabled = patch.enabled;
      if (patch.skillId !== undefined) g.skillId = patch.skillId;
      if (patch.conditionId !== undefined) {
        g.conditionId = patch.conditionId;
        delete g.condition;
      }
      if (custom !== undefined) g.condition = custom;

      if (changed) {
        recordGambitEditForGuidance(s, g);
      }
    },

    moveGambit: (id, direction) => {
      const s = simRuntime.state;
      const idx = s.gambits.findIndex((x) => x.id === id);
      const target = idx + direction;
      if (
        (direction !== -1 && direction !== 1) ||
        idx === -1 ||
        target < 0 ||
        target >= s.gambits.length
      )
        return;
      const [item] = s.gambits.splice(idx, 1);
      s.gambits.splice(target, 0, item);
      if (item.enabled) {
        recordGambitEditForGuidance(s, item);
      }
    },

    removeGambit: (id) => {
      const s = simRuntime.state;
      if (s.gambits.length <= 1) return;
      s.gambits = s.gambits.filter((g) => g.id !== id);
      clearGambitEditGuidanceIfRemoved(s, id);
    },

    unlockFilterTier: (tier) => {
      const s = simRuntime.state;
      if (
        tier === 1 &&
        !s.lootFilter.tier1Unlocked &&
        s.salvageShards >= LOOT_FILTER_UNLOCK_COSTS.tier1
      ) {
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
        s.lootFilter.tier3AutoEquipEnabled = s.lootFilter.tier3AutoEquipOnUnlock !== false;
        delete s.lootFilter.tier3AutoEquipOnUnlock;
        pushLog(s, 'system', 'Unlocked Loot Filter Tier 3: Weighted Auto-Equip!');
      } else {
        return;
      }
    },

    toggleAutoSalvageRarity: (rarity) => {
      simRuntime.state.lootFilter.autoSalvageRarities[rarity] =
        !simRuntime.state.lootFilter.autoSalvageRarities[rarity];
    },

    dismissAutoSalvageGuidance: () => {
      simRuntime.state.autoSalvageGuidanceDismissed = true;
    },

    applyAutoSalvageRules: (rarities, unlockTier1 = false) => {
      if (!isValidAutoSalvageRarities(rarities)) return;
      if (typeof unlockTier1 !== 'boolean') return;
      const s = simRuntime.state;
      const nextRarities = {
        common: rarities.common,
        magic: rarities.magic,
        rare: rarities.rare,
        epic: rarities.epic,
      };

      if (!s.lootFilter.tier1Unlocked) {
        if (!unlockTier1 || s.salvageShards < LOOT_FILTER_UNLOCK_COSTS.tier1) return;
        s.salvageShards -= LOOT_FILTER_UNLOCK_COSTS.tier1;
        s.lootFilter.tier1Unlocked = true;
        s.lootFilter.autoSalvageRarities = nextRarities;
        s.autoSalvageGuidanceDismissed = true;
        pushLog(s, 'system', 'Unlocked Loot Filter Tier 1: Auto-Salvage by Rarity!');
        return;
      }

      s.lootFilter.autoSalvageRarities = nextRarities;
      s.autoSalvageGuidanceDismissed = true;
    },

    addTier2Rule: () => {
      const s = simRuntime.state;
      if (s.lootFilter.tier2Rules.length >= getMaxFilterRules(s)) return;
      const baseId = nextRunId(s, 'rule');
      let id = baseId;
      for (let suffix = 1; s.lootFilter.tier2Rules.some((rule) => rule.id === id); suffix++) {
        id = `${baseId}_${suffix}`;
      }
      s.lootFilter.tier2Rules.push({
        id,
        minRarity: 'rare',
        slot: null,
        operator: 'and',
        stat1: 'weaponDamage',
        minVal1: 20,
        useSecondStat: false,
        stat2: 'critChance',
        minVal2: 5,
      });
    },

    updateTier2Rule: (id, patch) => {
      const rule = simRuntime.state.lootFilter.tier2Rules.find((r) => r.id === id);
      if (!rule || !patch || typeof patch !== 'object' || Array.isArray(patch)) return;
      const { slot, operator, minRarity, stat1, stat2, minVal1, minVal2, useSecondStat } = patch;
      if (
        !hasValidTier2RuleOptions(patch) ||
        (minRarity !== undefined &&
          minRarity !== 'magic' &&
          minRarity !== 'rare' &&
          minRarity !== 'epic') ||
        (stat1 !== undefined && !Object.hasOwn(STAT_META, stat1)) ||
        (stat2 !== undefined && !Object.hasOwn(STAT_META, stat2)) ||
        (minVal1 !== undefined && !Number.isFinite(minVal1)) ||
        (minVal2 !== undefined && !Number.isFinite(minVal2)) ||
        (useSecondStat !== undefined && typeof useSecondStat !== 'boolean')
      )
        return;

      Object.assign(rule, {
        minRarity: minRarity ?? rule.minRarity,
        stat1: stat1 ?? rule.stat1,
        stat2: stat2 ?? rule.stat2,
        minVal1: minVal1 ?? rule.minVal1,
        minVal2: minVal2 ?? rule.minVal2,
        useSecondStat: useSecondStat ?? rule.useSecondStat,
        ...(slot !== undefined ? { slot } : {}),
        ...(operator !== undefined ? { operator } : {}),
      });
    },

    removeTier2Rule: (id) => {
      simRuntime.state.lootFilter.tier2Rules = simRuntime.state.lootFilter.tier2Rules.filter(
        (r) => r.id !== id,
      );
    },

    toggleTier3AutoEquip: () => {
      simRuntime.state.lootFilter.tier3AutoEquipEnabled =
        !simRuntime.state.lootFilter.tier3AutoEquipEnabled;
    },

    updateFilterWeight: (stat, value) => {
      simRuntime.state.lootFilter.weights[stat] = Math.max(
        0,
        Math.min(MAX_AUTO_EQUIP_WEIGHT, value),
      );
    },

    setFloorMode: (mode, farmFloor) => {
      simRuntime.world = changeFloorMode(simRuntime.state, simRuntime.world, mode, farmFloor, rng);
    },

    dismissPushFarmGuidance: (reason) => {
      if (reason !== undefined && reason !== 'first_unlock' && reason !== 'repeated_deaths') {
        return;
      }
      dismissPushFarmGuidanceState(simRuntime.state, reason);
    },

    activateRiftMod: (modId) => {
      const s = simRuntime.state;
      if (
        typeof modId !== 'string' ||
        !Object.hasOwn(RIFT_MODIFIERS, modId) ||
        s.activeRiftMods.includes(modId) ||
        s.queuedRiftMods.includes(modId)
      )
        return;
      const def = RIFT_MODIFIERS[modId];
      if (s.riftShards < def.cost) return;
      s.riftShards -= def.cost;
      s.queuedRiftMods.push(modId);
      pushLog(s, 'system', `Queued ${def.name} for the encounter after your next portal clear.`);
    },

    buyParagonNode: (nodeId) => {
      const s = simRuntime.state;
      const def = PARAGON_NODES.find((n) => n.id === nodeId);
      if (!def || getParagonNodeStatus(def, s) !== 'available') return;
      const curRank = s.paragonRanks[nodeId] ?? 0;
      s.paragonPoints -= getParagonNodeCost(nodeId, curRank);
      s.paragonRanks[nodeId] = curRank + 1;
      pushLog(
        s,
        'system',
        `Upgraded Paragon Node: ${def.name} (Rank ${curRank + 1}/${def.maxRank}).`,
      );
    },

    performPrestige: (nextClass) => {
      const s = simRuntime.state;
      const res = triggerPrestige(s, nextClass, rng);
      if (res.paragonGained <= 0) return;
      simRuntime.world = createSimWorld(s, rng);
    },

    dismissFirstRunGuidance: () => {
      simRuntime.state.firstRunGuidance.dismissed = true;
    },
  };
}

export function createPlayerActionHandler(
  runtime: ActionRuntime,
  rng = gameRng(runtime.state),
): (action: PlayerAction) => void {
  const handlers = bindPlayerActions(runtime, rng);
  return ([name, ...args]) => {
    if (!Object.hasOwn(handlers, name)) return;
    // Each action tuple couples its name with the corresponding handler's parameter list.
    (handlers[name] as (...parameters: typeof args) => void)(...args);
  };
}
