import type { GambitCondition } from './gambitConditions';
import type { RandomState } from './random';

export type Rarity = 'common' | 'magic' | 'rare' | 'epic' | 'unique';

export type EquipmentSlot = 'weapon' | 'helm' | 'chest' | 'gloves' | 'boots' | 'ring';

export type StatKey =
  | 'weaponDamage'
  | 'attackSpeed'
  | 'critChance'
  | 'critMult'
  | 'maxHp'
  | 'armor'
  | 'resistance'
  | 'moveSpeed'
  | 'magicFind'
  | 'skillLevel';

export type UniqueEffectId =
  | 'crit_frost_nova'
  | 'whirlwind_lightning'
  | 'dash_shockwave_haste'
  | 'low_hp_barrier'
  | 'kill_heal_mf'
  | 'venom_strikes';

export interface Affix {
  stat: StatKey;
  value: number;
  label: string;
}

export interface Item {
  id: string;
  name: string;
  slot: EquipmentSlot;
  rarity: Rarity;
  itemLevel: number;
  requiredLevel: number;
  affixes: Affix[];
  uniqueEffect?: UniqueEffectId;
  uniqueDescription?: string;
  isHeirloom?: boolean;
}

export type LootDropOutcome = 'equipped' | 'kept' | 'queued_overflow' | 'salvaged' | 'lost';

export interface RecentLootDrop {
  item: Item;
  outcome: LootDropOutcome;
}

export type SkillId =
  | 'health_potion'
  | 'whirlwind'
  | 'dash'
  | 'frost_nova'
  | 'chain_lightning'
  | 'battle_cry'
  | 'execute';

export type GambitConditionId =
  | 'hp_below_40'
  | 'hp_below_65'
  | 'enemies_melee_3'
  | 'enemies_melee_1'
  | 'boss_telegraph_or_ooc_2s'
  | 'boss_present'
  | 'enemy_low_hp'
  | 'in_combat'
  | 'always';

export interface GambitSlot {
  id: string;
  enabled: boolean;
  skillId: SkillId;
  conditionId: GambitConditionId;
  condition?: GambitCondition;
  lastTriggeredTick: number;
}

export interface StatFilterRule {
  id: string;
  minRarity: 'magic' | 'rare' | 'epic';
  slot?: EquipmentSlot | null;
  operator?: 'and' | 'or';
  stat1: StatKey;
  minVal1: number;
  useSecondStat: boolean;
  stat2: StatKey;
  minVal2: number;
}

export interface AutoEquipWeights {
  weaponDamage: number;
  attackSpeed: number;
  critChance: number;
  critMult: number;
  maxHp: number;
  armor: number;
  resistance: number;
  moveSpeed: number;
  magicFind: number;
  skillLevel: number;
}

export interface LootFilterConfig {
  tier1Unlocked: boolean;
  tier2Unlocked: boolean;
  tier3Unlocked: boolean;
  autoSalvageRarities: {
    common: boolean;
    magic: boolean;
    rare: boolean;
    epic: boolean;
  };
  tier2Rules: StatFilterRule[];
  tier3AutoEquipEnabled: boolean;
  tier3AutoEquipOnUnlock?: boolean;
  weights: AutoEquipWeights;
}

export type RiftModifierId =
  | 'volatile_packs'
  | 'dense_floors'
  | 'glass_cannon'
  | 'frenzied_haste'
  | 'armored_elites'
  | 'boss_rush';

export type ParagonNodeId =
  | 'extra_skill_slot'
  | 'filter_logic_gate'
  | 'global_damage'
  | 'global_ehp'
  | 'global_mf'
  | 'clear_speed'
  | 'starting_shards'
  | 'unlock_arcanist'
  | 'unlock_shadowblade';

export type HeroClassId = 'vanguard' | 'arcanist' | 'shadowblade';

export interface HeroDerivedStats {
  maxHp: number;
  armor: number;
  armorDR: number; // 0..1
  resistance: number; // 0..75 (%)
  ehp: number;
  weaponDamage: number;
  attackSpeed: number; // attacks per second
  critChance: number; // 0..1
  critMult: number; // e.g. 1.75
  baseDps: number;
  moveSpeed: number; // units per second
  magicFind: number; // %
  skillLevelBonus: number;
}

export interface Vec2 {
  x: number;
  z: number;
}

export interface HeroEntity {
  x: number;
  z: number;
  prevX: number;
  prevZ: number;
  facing: number;
  hp: number;
  maxHp: number;
  barrier: number;
  attackCooldown: number;
  skillCooldowns: Record<SkillId, number>;
  uniqueIcds: Record<string, number>;
  buffs: {
    battleCryTicks: number;
    hasteTicks: number;
    invulnTicks: number;
  };
  outOfCombatTicks: number;
  lastHitTick: number;
  lastAttackTick: number;
  lastDashTick: number;
  isMoving: boolean;
  targetEnemyId: string | null;
}

export type EnemyKind = 'melee' | 'ranged' | 'elite' | 'boss';

export interface EnemyEntity {
  id: string;
  kind: EnemyKind;
  name: string;
  x: number;
  z: number;
  prevX: number;
  prevZ: number;
  facing: number;
  hp: number;
  maxHp: number;
  damage: number;
  moveSpeed: number;
  attackRange: number;
  attackCooldown: number;
  attackInterval: number;
  radius: number;
  lastHitTick: number;
  poisonDps: number;
  poisonTicks: number;
  chillTicks: number;
  telegraphCooldown: number;
}

export type DeathDamageKind = 'melee' | 'projectile' | 'area' | 'unknown';

export interface ProjectileEntity {
  id: string;
  sourceName?: string;
  fromHero: boolean;
  x: number;
  z: number;
  prevX: number;
  prevZ: number;
  vx: number;
  vz: number;
  damage: number;
  radius: number;
  ttlTicks: number;
  color: string;
}

export interface AoETelegraph {
  id: string;
  sourceName?: string;
  fromHero: boolean;
  x: number;
  z: number;
  radius: number;
  damage: number;
  elapsedTicks: number;
  durationTicks: number;
  color: string;
}

export interface GroundLoot {
  id: string;
  x: number;
  z: number;
  rarity: Rarity;
  item: Item;
  spawnTick: number;
  collected: boolean;
}

export interface SkillVfx {
  id: string;
  kind: 'whirlwind' | 'frost_nova' | 'chain_lightning' | 'dash' | 'battle_cry' | 'execute';
  x: number;
  z: number;
  radius: number;
  ttlTicks: number;
  maxTicks: number;
}

export interface DungeonProp {
  x: number;
  z: number;
  kind: 'pillar' | 'wall';
}

export interface DungeonFloor {
  floorNumber: number;
  width: number;
  height: number;
  portalPos: Vec2;
  props: DungeonProp[];
  killQuota: number;
  kills: number;
  bossSpawned: boolean;
  bossDefeated: boolean;
}

export interface FloorClearRecord {
  floor: number;
  mode?: FloorMode; // Legacy records came from Push mode.
  durationSeconds: number;
  deaths?: number; // Legacy certified clears were deathless.
  xpGained: number;
  salvageGained: number;
  riftShardsGained: number;
  itemsDropped: number;
}

export interface CombatLogEntry {
  id: string;
  tick: number;
  kind: 'clear' | 'death' | 'loot' | 'level' | 'boss' | 'system';
  message: string;
}

export interface OfflineReport {
  elapsedSeconds: number;
  certifiedFloorsPerMin: number;
  certifiedSurvivalRate: number;
  rewardEquivalentClears: number;
  floorsAdvanced: number;
  xpGained: number;
  salvageShardsGained: number;
  riftShardsGained: number;
  itemRolls: number;
  itemsKept: number;
  itemsSalvaged: number;
  uniquesQueued: number;
  itemsLost: number;
}

export type FloorMode = 'push' | 'farm';
export type ClearedFloorRange = [first: number, last: number];
export type PushFarmGuidanceReason = 'first_unlock' | 'repeated_deaths';

export interface PushFarmGuidanceState {
  dismissedFirstUnlock: boolean;
  dismissedRepeatedDeaths: boolean;
  hasChosenFarmMode: boolean;
}

export interface FirstRunGuidanceState {
  dismissed: boolean;
  firstBossDefeated: boolean;
  editedGambitId: string | null;
  editedAtTick: number | null;
  editedRuleFiredAtTick: number | null;
  editedRuleFireCount: number;
}

export interface DeathDamageSource {
  name: string;
  kind: DeathDamageKind;
  damage: number;
}

export type HealWindowOutcome = 'fired' | 'cooldown' | 'higher_priority';

export interface DeathHealWindow {
  ticksBeforeDeath: number;
  hp: number;
  maxHp: number;
  outcome: HealWindowOutcome;
}

export interface DeathRecap {
  floor: number;
  streak: number;
  activeRiftMods: RiftModifierId[];
  finalHit: DeathDamageSource;
  topDamage: DeathDamageSource;
  healRuleEnabled: boolean;
  healTriggerCount: number;
  healFireCount: number;
  healWindows: DeathHealWindow[];
}

export interface GameState extends RandomState {
  tick: number;
  season: number;
  heroClass: HeroClassId;
  level: number;
  xp: number;
  xpToNext: number;
  floor: number;
  floorMode: FloorMode;
  clearedFloorRanges: ClearedFloorRange[];
  maxFloorThisSeason: number;
  highestFloorEver: number;
  streak: number; // consecutive floor clears without dying (each +5%, max 40 => +200%)
  salvageShards: number;
  riftShards: number;
  paragonPoints: number;
  totalParagonEarned: number;
  paragonRanks: Record<ParagonNodeId, number>;
  equipment: Record<EquipmentSlot, Item | null>;
  inventory: Item[];
  uniqueClaimOverflow: Item[];
  heirloomItem: Item | null;
  gambits: GambitSlot[];
  lootFilter: LootFilterConfig;
  autoSalvageGuidanceDismissed: boolean;
  activeRiftMods: RiftModifierId[];
  queuedRiftMods: RiftModifierId[];
  certifiedClears: FloorClearRecord[];
  floorStartedAtTick: number | null;
  floorDeaths: number;
  pushFarmGuidance: PushFarmGuidanceState;
  log: CombatLogEntry[];
  ecoMode: boolean;
  paused: boolean;
  simSpeed: 1 | 2 | 4;
  lastSavedAt: number;
  totalKills: number;
  totalDeaths: number;
  lastDeath: DeathRecap | null;
  totalItemsSalvaged: number;
  totalItemsLost: number;
  recentLootDrops: RecentLootDrop[];
  firstRunGuidance: FirstRunGuidanceState;
}
