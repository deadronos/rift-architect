import {
  EquipmentSlot,
  GambitConditionId,
  HeroClassId,
  ParagonNodeId,
  Rarity,
  RiftModifierId,
  SkillId,
  StatKey,
  UniqueEffectId,
} from './types';

export const TICK_MS = 100; // 10 Hz fixed simulation tick
export const TICK_SECONDS = TICK_MS / 1000;
export const INVENTORY_CAPACITY = 30;
export const MAX_AUTO_EQUIP_WEIGHT = 25;
export const UNIQUE_CLAIM_OVERFLOW_CAPACITY = 10;
export const MAX_STREAK_STACKS = 40; // 40 * 5% = +200% Drop Quantity
export const PRESTIGE_UNLOCK_FLOOR = 50;

export const RARITY_ORDER: Rarity[] = ['common', 'magic', 'rare', 'epic', 'unique'];

export const RARITY_META: Record<
  Rarity,
  { label: string; color: string; hex: string; border: string; bg: string; salvageValue: number }
> = {
  common: {
    label: 'Common',
    color: 'text-slate-300',
    hex: '#cbd5e1',
    border: 'border-slate-600/70',
    bg: 'bg-slate-800/60',
    salvageValue: 3,
  },
  magic: {
    label: 'Magic',
    color: 'text-sky-400',
    hex: '#38bdf8',
    border: 'border-sky-500/60',
    bg: 'bg-sky-950/50',
    salvageValue: 8,
  },
  rare: {
    label: 'Rare',
    color: 'text-yellow-300',
    hex: '#ffdf20',
    border: 'border-yellow-400/70',
    bg: 'bg-yellow-950/45',
    salvageValue: 20,
  },
  epic: {
    label: 'Epic',
    color: 'text-purple-400',
    hex: '#c084fc',
    border: 'border-purple-500/70',
    bg: 'bg-purple-950/45',
    salvageValue: 48,
  },
  unique: {
    label: 'Unique',
    color: 'text-orange-400',
    hex: '#fb923c',
    border: 'border-orange-500/80',
    bg: 'bg-orange-950/50',
    salvageValue: 120,
  },
};

export const EQUIPMENT_SLOTS: { id: EquipmentSlot; label: string }[] = [
  { id: 'weapon', label: 'Weapon' },
  { id: 'helm', label: 'Helm' },
  { id: 'chest', label: 'Chest' },
  { id: 'gloves', label: 'Gloves' },
  { id: 'boots', label: 'Boots' },
  { id: 'ring', label: 'Ring' },
];

export const STAT_META: Record<
  StatKey,
  { label: string; short: string; suffix: string; isPercent?: boolean }
> = {
  weaponDamage: { label: 'Weapon Damage', short: 'Dmg', suffix: '' },
  attackSpeed: { label: 'Attack Speed', short: 'ASpd', suffix: '%', isPercent: true },
  critChance: { label: 'Crit Chance', short: 'Crit%', suffix: '%', isPercent: true },
  critMult: { label: 'Crit Multiplier', short: 'CritX', suffix: '%', isPercent: true },
  maxHp: { label: 'Max HP', short: 'HP', suffix: '' },
  armor: { label: 'Armor', short: 'Arm', suffix: '' },
  resistance: { label: 'All Resistance', short: 'Res', suffix: '%', isPercent: true },
  moveSpeed: { label: 'Move Speed', short: 'MSpd', suffix: '%', isPercent: true },
  magicFind: { label: 'Magic Find', short: 'MF', suffix: '%', isPercent: true },
  skillLevel: { label: 'All Skill Levels', short: '+Skill', suffix: '' },
};

export interface HeroClassDef {
  id: HeroClassId;
  name: string;
  tagline: string;
  baseHp: number;
  baseArmor: number;
  baseDamage: number;
  baseAttackSpeed: number;
  baseCritChance: number;
  baseCritMult: number;
  baseMoveSpeed: number;
  colorHex: string;
  accentHex: string;
  unlockNode?: ParagonNodeId;
}

export const HERO_CLASSES: Record<HeroClassId, HeroClassDef> = {
  vanguard: {
    id: 'vanguard',
    name: 'Vanguard',
    tagline: 'Balanced ironclad bruiser with high EHP and cleave.',
    baseHp: 180,
    baseArmor: 35,
    baseDamage: 18,
    baseAttackSpeed: 1.15,
    baseCritChance: 0.1,
    baseCritMult: 1.6,
    baseMoveSpeed: 5.2,
    colorHex: '#3b82f6',
    accentHex: '#fbbf24',
  },
  arcanist: {
    id: 'arcanist',
    name: 'Arcanist',
    tagline: 'High burst spell-weaver with bonus skill scaling & Magic Find.',
    baseHp: 145,
    baseArmor: 20,
    baseDamage: 24,
    baseAttackSpeed: 1.25,
    baseCritChance: 0.14,
    baseCritMult: 1.8,
    baseMoveSpeed: 5.5,
    colorHex: '#a855f7',
    accentHex: '#38bdf8',
    unlockNode: 'unlock_arcanist',
  },
  shadowblade: {
    id: 'shadowblade',
    name: 'Shadowblade',
    tagline: 'Blistering clear speed and lethal critical strikes.',
    baseHp: 155,
    baseArmor: 24,
    baseDamage: 20,
    baseAttackSpeed: 1.45,
    baseCritChance: 0.2,
    baseCritMult: 1.9,
    baseMoveSpeed: 6.3,
    colorHex: '#10b981',
    accentHex: '#f43f5e',
    unlockNode: 'unlock_shadowblade',
  },
};

export interface SkillDef {
  id: SkillId;
  name: string;
  description: string;
  cooldownTicks: number; // 10 ticks = 1s
  color: string;
}

export const SKILLS: Record<SkillId, SkillDef> = {
  health_potion: {
    id: 'health_potion',
    name: 'Health Potion',
    description: 'Restores 45% Max HP immediately.',
    cooldownTicks: 70, // 7s
    color: '#ef4444',
  },
  whirlwind: {
    id: 'whirlwind',
    name: 'Whirlwind',
    description: 'Spinning cleave hitting all enemies in 3.2u for 185% Weapon Damage.',
    cooldownTicks: 24, // 2.4s
    color: '#f59e0b',
  },
  dash: {
    id: 'dash',
    name: 'Dash',
    description: 'Blink 4.5u toward safety or next pack; grants 0.6s invulnerability.',
    cooldownTicks: 32, // 3.2s
    color: '#38bdf8',
  },
  frost_nova: {
    id: 'frost_nova',
    name: 'Frost Nova',
    description: 'Shattering 4.2u nova dealing 150% damage and chilling enemies (-40% speed).',
    cooldownTicks: 42, // 4.2s
    color: '#67e8f9',
  },
  chain_lightning: {
    id: 'chain_lightning',
    name: 'Chain Lightning',
    description: 'Arcs across up to 5 enemies within 8u for 165% damage each.',
    cooldownTicks: 28, // 2.8s
    color: '#818cf8',
  },
  battle_cry: {
    id: 'battle_cry',
    name: 'Battle Cry',
    description: 'Grants +30% Damage & +30% Armor for 6s.',
    cooldownTicks: 90, // 9s
    color: '#fb923c',
  },
  execute: {
    id: 'execute',
    name: 'Execute',
    description: 'Devastating strike for 320% damage (500% vs enemies below 35% HP).',
    cooldownTicks: 35, // 3.5s
    color: '#f43f5e',
  },
};

export interface GambitConditionDef {
  id: GambitConditionId;
  label: string;
  short: string;
}

export const GAMBIT_CONDITIONS: Record<GambitConditionId, GambitConditionDef> = {
  hp_below_40: { id: 'hp_below_40', label: 'Hero HP < 40%', short: 'HP < 40%' },
  hp_below_65: { id: 'hp_below_65', label: 'Hero HP < 65%', short: 'HP < 65%' },
  enemies_melee_3: {
    id: 'enemies_melee_3',
    label: '≥ 3 enemies in melee range',
    short: '≥ 3 Melee',
  },
  enemies_melee_1: { id: 'enemies_melee_1', label: '≥ 1 enemy in melee range', short: '≥ 1 Melee' },
  boss_telegraph_or_ooc_2s: {
    id: 'boss_telegraph_or_ooc_2s',
    label: 'AoE telegraph imminent OR out of combat ≥ 2s',
    short: 'Telegraph / OOC 2s',
  },
  boss_present: { id: 'boss_present', label: 'Floor Boss is active', short: 'Boss Active' },
  enemy_low_hp: { id: 'enemy_low_hp', label: 'Target enemy HP < 35%', short: 'Target < 35%' },
  in_combat: { id: 'in_combat', label: 'In combat (enemies within 8u)', short: 'In Combat' },
  always: { id: 'always', label: 'Always (on cooldown)', short: 'Always' },
};

export interface UniqueTemplate {
  name: string;
  slot: EquipmentSlot;
  effect: UniqueEffectId;
  description: string;
  fixedStats: StatKey[];
}

export const UNIQUE_TEMPLATES: UniqueTemplate[] = [
  {
    name: 'Glacierheart Band',
    slot: 'ring',
    effect: 'crit_frost_nova',
    description: 'Crits trigger Frost Nova around the target (2s ICD).',
    fixedStats: ['critChance', 'critMult', 'magicFind'],
  },
  {
    name: 'Tempest Cleaver',
    slot: 'weapon',
    effect: 'whirlwind_lightning',
    description: 'Whirlwind automatically unleashes Chain Lightning at nearby foes.',
    fixedStats: ['weaponDamage', 'attackSpeed', 'critChance'],
  },
  {
    name: 'Chrono-Step Greaves',
    slot: 'boots',
    effect: 'dash_shockwave_haste',
    description: 'Dash emits a shockwave and grants +40% Attack Speed for 3s.',
    fixedStats: ['moveSpeed', 'attackSpeed', 'armor'],
  },
  {
    name: 'Aegis of the Architect',
    slot: 'chest',
    effect: 'low_hp_barrier',
    description: 'Taking damage below 50% HP grants a 30% Max HP barrier (10s ICD).',
    fixedStats: ['maxHp', 'armor', 'resistance'],
  },
  {
    name: 'Crown of Endless Rifts',
    slot: 'helm',
    effect: 'kill_heal_mf',
    description: '+50% bonus Magic Find; every kill restores 3% Max HP.',
    fixedStats: ['magicFind', 'maxHp', 'skillLevel'],
  },
  {
    name: 'Viperfang Grips',
    slot: 'gloves',
    effect: 'venom_strikes',
    description: 'Hits apply Venom dealing 35% Base DPS per second for 3s.',
    fixedStats: ['attackSpeed', 'critMult', 'weaponDamage'],
  },
];

export interface RiftModifierDef {
  id: RiftModifierId;
  name: string;
  cost: number;
  riskText: string;
  rewardText: string;
  enemyDamageMult: number;
  enemyHpMult: number;
  enemySpeedMult: number;
  packSizeMult: number;
  heroMaxHpMult: number;
  shardDropMult: number;
  xpMult: number;
  uniqueWeightMult: number;
  dropQtyBonus: number;
  magicFindBonus: number;
}

export const RIFT_MODIFIERS: Record<RiftModifierId, RiftModifierDef> = {
  volatile_packs: {
    id: 'volatile_packs',
    name: 'Volatile Packs',
    cost: 25,
    riskText: '+60% Enemy Damage',
    rewardText: '+80% Rift Shards per drop',
    enemyDamageMult: 1.6,
    enemyHpMult: 1,
    enemySpeedMult: 1,
    packSizeMult: 1,
    heroMaxHpMult: 1,
    shardDropMult: 1.8,
    xpMult: 1,
    uniqueWeightMult: 1,
    dropQtyBonus: 0,
    magicFindBonus: 0,
  },
  dense_floors: {
    id: 'dense_floors',
    name: 'Dense Floors',
    cost: 20,
    riskText: '+50% pack size and kill quota',
    rewardText: '+40% XP and +25% item quantity',
    enemyDamageMult: 1,
    enemyHpMult: 1,
    enemySpeedMult: 1,
    packSizeMult: 1.5,
    heroMaxHpMult: 1,
    shardDropMult: 1,
    xpMult: 1.4,
    uniqueWeightMult: 1,
    dropQtyBonus: 0.25,
    magicFindBonus: 0,
  },
  glass_cannon: {
    id: 'glass_cannon',
    name: 'Glass Cannon',
    cost: 40,
    riskText: '-50% Hero Max HP',
    rewardText: '+150% Unique Drop Weight',
    enemyDamageMult: 1,
    enemyHpMult: 1,
    enemySpeedMult: 1,
    packSizeMult: 1,
    heroMaxHpMult: 0.5,
    shardDropMult: 1,
    xpMult: 1,
    uniqueWeightMult: 2.5,
    dropQtyBonus: 0,
    magicFindBonus: 0,
  },
  frenzied_haste: {
    id: 'frenzied_haste',
    name: 'Frenzied Haste',
    cost: 30,
    riskText: '+15% enemy damage and +35% movement and attack speed',
    rewardText: '+75% item quantity, +20% shards and +15% XP',
    enemyDamageMult: 1.15,
    enemyHpMult: 1,
    enemySpeedMult: 1.35,
    packSizeMult: 1,
    heroMaxHpMult: 1,
    shardDropMult: 1.2,
    xpMult: 1.15,
    uniqueWeightMult: 1,
    dropQtyBonus: 0.75,
    magicFindBonus: 0,
  },
  armored_elites: {
    id: 'armored_elites',
    name: 'Armored Elites',
    cost: 35,
    riskText: '+80% Enemy HP',
    rewardText: '+100 Magic Find, +25% unique weight, +25% shards and +20% XP',
    enemyDamageMult: 1,
    enemyHpMult: 1.8,
    enemySpeedMult: 1,
    packSizeMult: 1,
    heroMaxHpMult: 1,
    shardDropMult: 1.25,
    xpMult: 1.2,
    uniqueWeightMult: 1.25,
    dropQtyBonus: 0,
    magicFindBonus: 100,
  },
  boss_rush: {
    id: 'boss_rush',
    name: 'Boss Rush',
    cost: 45,
    riskText: '+50% enemy damage, +40% enemy HP and +10% movement and attack speed',
    rewardText: '+120% shards, +30% XP, +50% unique weight, +35% item quantity and +35 Magic Find',
    enemyDamageMult: 1.5,
    enemyHpMult: 1.4,
    enemySpeedMult: 1.1,
    packSizeMult: 1,
    heroMaxHpMult: 1,
    shardDropMult: 2.2,
    xpMult: 1.3,
    uniqueWeightMult: 1.5,
    dropQtyBonus: 0.35,
    magicFindBonus: 35,
  },
};

export interface ParagonNodeDef {
  id: ParagonNodeId;
  name: string;
  description: string;
  maxRank: number;
  baseCost: number;
  costStep: number;
  category: 'automation' | 'power' | 'class';
  prerequisite?: { nodeId: ParagonNodeId; rank: number };
}

export const PARAGON_NODES: ParagonNodeDef[] = [
  {
    id: 'extra_skill_slot',
    name: 'Neural Gambit Matrix',
    description: '+1 Gambit Skill Slot (base 3, up to 6 slots).',
    maxRank: 3,
    baseCost: 8,
    costStep: 12,
    category: 'automation',
    prerequisite: { nodeId: 'filter_logic_gate', rank: 1 },
  },
  {
    id: 'filter_logic_gate',
    name: 'Filter Logic Gates',
    description: '+2 maximum Tier 2 stat exception rules per rank.',
    maxRank: 3,
    baseCost: 6,
    costStep: 8,
    category: 'automation',
  },
  {
    id: 'global_damage',
    name: 'Architect’s Wrath',
    description: '+18% global Hero Damage per rank.',
    maxRank: 15,
    baseCost: 5,
    costStep: 5,
    category: 'power',
  },
  {
    id: 'global_ehp',
    name: 'Obsidian Bulwark',
    description: '+18% global Max HP & Armor per rank.',
    maxRank: 15,
    baseCost: 5,
    costStep: 5,
    category: 'power',
    prerequisite: { nodeId: 'global_damage', rank: 1 },
  },
  {
    id: 'clear_speed',
    name: 'Temporal Cadence',
    description: '+8% Move Speed & +6% Attack Speed per rank.',
    maxRank: 10,
    baseCost: 7,
    costStep: 6,
    category: 'power',
    prerequisite: { nodeId: 'global_damage', rank: 2 },
  },
  {
    id: 'global_mf',
    name: 'Vault Resonance',
    description: '+25% Magic Find & +15% Shard Drops per rank.',
    maxRank: 10,
    baseCost: 6,
    costStep: 6,
    category: 'power',
    prerequisite: { nodeId: 'global_ehp', rank: 2 },
  },
  {
    id: 'starting_shards',
    name: 'Seed Capital',
    description: 'Start each season with +60 Rift Shards & +80 Salvage Shards per rank.',
    maxRank: 5,
    baseCost: 5,
    costStep: 6,
    category: 'class',
  },
  {
    id: 'unlock_arcanist',
    name: 'Class: Arcanist',
    description: 'Unlocks the Arcanist hero class for new seasons.',
    maxRank: 1,
    baseCost: 18,
    costStep: 0,
    category: 'class',
    prerequisite: { nodeId: 'starting_shards', rank: 1 },
  },
  {
    id: 'unlock_shadowblade',
    name: 'Class: Shadowblade',
    description: 'Unlocks the Shadowblade hero class for new seasons.',
    maxRank: 1,
    baseCost: 22,
    costStep: 0,
    category: 'class',
    prerequisite: { nodeId: 'starting_shards', rank: 1 },
  },
];

export const LOOT_FILTER_UNLOCK_COSTS = {
  tier1: 35,
  tier2: 140,
  tier3: 380,
};

export const CRAFTING_COSTS = {
  reforgeRare: 25,
  reforgeWithLock: 50,
  upgradeMagic: 35,
  empowerEpic: 90,
};
