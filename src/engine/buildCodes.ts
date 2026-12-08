import { unzlibSync, zlibSync } from 'fflate';
import { AUTO_SALVAGE_RARITIES, isValidAutoSalvageRarities } from './autoSalvageGuidance';
import {
  EQUIPMENT_SLOTS,
  GAMBIT_CONDITIONS,
  MAX_AUTO_EQUIP_WEIGHT,
  PARAGON_NODES,
  SKILLS,
  STAT_META,
} from './data';
import { clearGambitEditGuidanceIfRemoved } from './firstRunGuidance';
import { parseGambitCondition } from './gambitConditions';
import {
  getMaxFilterRules,
  getMaxGambitSlots,
  getParagonNodeCost,
  hasParagonPrerequisite,
} from './stats';
import type {
  AutoEquipWeights,
  GambitSlot,
  GameState,
  LootFilterConfig,
  ParagonNodeId,
  StatFilterRule,
  StatKey,
} from './types';

const PREFIX = 'RA-B1.';
const MAX_JSON_BYTES = 8192;
export const MAX_BUILD_CODE_CHARS = 12288;
const INVALID = 'Invalid or unsupported Rift Architect build code.';
const STALE = 'Your Paragon ranks or points changed. Review the build again.';
const STAT_KEYS = Object.keys(STAT_META) as StatKey[];
const maxRankState = {
  paragonRanks: Object.fromEntries(PARAGON_NODES.map(({ id, maxRank }) => [id, maxRank])),
};
const MAX_GAMBIT_SLOTS = getMaxGambitSlots(maxRankState);
const MAX_FILTER_RULES = getMaxFilterRules(maxRankState);
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

type Condition = NonNullable<ReturnType<typeof parseGambitCondition>>;
type BuildGambit = Pick<GambitSlot, 'enabled' | 'skillId' | 'conditionId'> & {
  condition?: Condition;
};
type BuildFilterRule = Omit<StatFilterRule, 'id'>;

interface BuildRules {
  gambits: BuildGambit[];
  filter: Pick<LootFilterConfig, 'autoSalvageRarities' | 'tier3AutoEquipEnabled' | 'weights'> & {
    tier2Rules: BuildFilterRule[];
  };
  paragon: Partial<GameState['paragonRanks']>;
}
type BuildState = Pick<GameState, 'gambits' | 'lootFilter' | 'paragonRanks'>;

export type BuildReview =
  | {
      ok: true;
      cost: number;
      gambitCount: number;
      filterRuleCount: number;
      purchases: Array<{ name: string; rank: number }>;
    }
  | { ok: false; error: string };
export type BuildResult = { ok: true } | { ok: false; error: string };

function selectGambit(gambit: BuildGambit): BuildGambit {
  const { enabled, skillId, conditionId, condition } = gambit;
  return { enabled, skillId, conditionId, ...(condition === undefined ? {} : { condition }) };
}

function selectFilterRule(rule: BuildFilterRule): BuildFilterRule {
  const { minRarity, slot, operator, stat1, minVal1, useSecondStat, stat2, minVal2 } = rule;
  return {
    minRarity,
    slot: slot ?? null,
    operator: operator ?? 'and',
    stat1,
    minVal1,
    useSecondStat,
    stat2,
    minVal2,
  };
}

function hasMember<K extends string>(registry: Record<K, unknown>, key: unknown): key is K {
  return typeof key === 'string' && Object.hasOwn(registry, key);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}

function parseGambit(value: unknown): BuildGambit {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, ['enabled', 'skillId', 'conditionId', 'condition']) ||
    typeof value.enabled !== 'boolean' ||
    !hasMember(SKILLS, value.skillId) ||
    !hasMember(GAMBIT_CONDITIONS, value.conditionId)
  ) {
    throw new Error(INVALID);
  }
  const { enabled, skillId, conditionId, condition } = value;
  if (condition === undefined) return { enabled, skillId, conditionId };
  const parsed = parseGambitCondition(condition);
  if (!parsed) throw new Error(INVALID);
  return { enabled, skillId, conditionId, condition: parsed };
}

function parseFilterRule(value: unknown): BuildFilterRule {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, [
      'minRarity',
      'slot',
      'operator',
      'stat1',
      'minVal1',
      'useSecondStat',
      'stat2',
      'minVal2',
    ])
  )
    throw new Error(INVALID);
  const {
    minRarity,
    slot: rawSlot,
    operator,
    stat1,
    minVal1,
    useSecondStat,
    stat2,
    minVal2,
  } = value;
  const slot =
    rawSlot === null ? null : EQUIPMENT_SLOTS.find((candidate) => candidate.id === rawSlot)?.id;
  if (
    (minRarity !== 'magic' && minRarity !== 'rare' && minRarity !== 'epic') ||
    slot === undefined ||
    (operator !== 'and' && operator !== 'or') ||
    !hasMember(STAT_META, stat1) ||
    !hasMember(STAT_META, stat2) ||
    typeof minVal1 !== 'number' ||
    !Number.isFinite(minVal1) ||
    typeof minVal2 !== 'number' ||
    !Number.isFinite(minVal2) ||
    typeof useSecondStat !== 'boolean'
  )
    throw new Error(INVALID);
  return { minRarity, slot, operator, stat1, minVal1, useSecondStat, stat2, minVal2 };
}

function parseRules(value: unknown): BuildRules {
  if (!isRecord(value) || !hasOnlyKeys(value, ['gambits', 'filter', 'paragon'])) {
    throw new Error(INVALID);
  }
  const { gambits, filter, paragon } = value;
  if (
    !Array.isArray(gambits) ||
    gambits.length === 0 ||
    gambits.length > MAX_GAMBIT_SLOTS ||
    !isRecord(filter) ||
    !hasOnlyKeys(filter, [
      'autoSalvageRarities',
      'tier2Rules',
      'tier3AutoEquipEnabled',
      'weights',
    ]) ||
    !isRecord(filter.autoSalvageRarities) ||
    !hasOnlyKeys(filter.autoSalvageRarities, AUTO_SALVAGE_RARITIES) ||
    !isValidAutoSalvageRarities(filter.autoSalvageRarities) ||
    !Array.isArray(filter.tier2Rules) ||
    filter.tier2Rules.length > MAX_FILTER_RULES ||
    typeof filter.tier3AutoEquipEnabled !== 'boolean' ||
    !isRecord(filter.weights) ||
    !hasOnlyKeys(filter.weights, STAT_KEYS) ||
    !isRecord(paragon) ||
    !hasOnlyKeys(
      paragon,
      PARAGON_NODES.map((node) => node.id),
    )
  )
    throw new Error(INVALID);
  const weights = {} as AutoEquipWeights;
  for (const key of STAT_KEYS) {
    const weight = filter.weights[key];
    if (
      typeof weight !== 'number' ||
      !Number.isFinite(weight) ||
      weight < 0 ||
      weight > MAX_AUTO_EQUIP_WEIGHT
    ) {
      throw new Error(INVALID);
    }
    weights[key] = weight;
  }
  const ranks: BuildRules['paragon'] = {};
  for (const { id, maxRank } of PARAGON_NODES) {
    if (!Object.hasOwn(paragon, id)) continue;
    const rank = paragon[id];
    if (typeof rank !== 'number' || !Number.isSafeInteger(rank) || rank < 0 || rank > maxRank) {
      throw new Error(INVALID);
    }
    if (rank > 0) ranks[id] = rank;
  }
  return {
    gambits: gambits.map(parseGambit),
    filter: {
      autoSalvageRarities: filter.autoSalvageRarities,
      tier2Rules: filter.tier2Rules.map(parseFilterRule),
      tier3AutoEquipEnabled: filter.tier3AutoEquipEnabled,
      weights,
    },
    paragon: ranks,
  };
}

function toBase64Url(binary: string): string {
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (const byte of bytes) {
    a = (a + byte) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

export function exportBuildCode(state: BuildState): string {
  if (state.gambits.length === 0)
    throw new Error('Add at least one Gambit slot before sharing your build.');
  const {
    autoSalvageRarities,
    tier2Rules,
    tier3Unlocked,
    tier3AutoEquipEnabled,
    tier3AutoEquipOnUnlock,
    weights,
  } = state.lootFilter;
  const paragon: BuildRules['paragon'] = {};
  for (const { id } of PARAGON_NODES) {
    if (state.paragonRanks[id] > 0) paragon[id] = state.paragonRanks[id];
  }
  const rules = parseRules({
    gambits: state.gambits.map(selectGambit),
    filter: {
      autoSalvageRarities: {
        common: autoSalvageRarities.common,
        magic: autoSalvageRarities.magic,
        rare: autoSalvageRarities.rare,
        epic: autoSalvageRarities.epic,
      },
      tier2Rules: tier2Rules.map(selectFilterRule),
      tier3AutoEquipEnabled: tier3Unlocked
        ? tier3AutoEquipEnabled
        : (tier3AutoEquipOnUnlock ?? true),
      weights: Object.fromEntries(STAT_KEYS.map((key) => [key, weights[key]])),
    },
    paragon,
  });
  const json = encoder.encode(JSON.stringify(rules));
  if (json.length > MAX_JSON_BYTES) throw new Error('This build is too large to share.');
  const binary = String.fromCharCode(...zlibSync(json));
  return PREFIX + toBase64Url(binary);
}

export function decodeBuildCode(encoded: string): BuildRules {
  if (typeof encoded !== 'string' || encoded.length > MAX_BUILD_CODE_CHARS)
    throw new Error(INVALID);
  const trimmed = encoded.trim();
  if (!trimmed.startsWith(PREFIX)) throw new Error(INVALID);
  const body = trimmed.slice(PREFIX.length);
  if (!/^[\w-]+$/.test(body)) throw new Error(INVALID);
  try {
    const binary = atob(body.replace(/-/g, '+').replace(/_/g, '/'));
    if (toBase64Url(binary) !== body || binary.length <= 6) throw new Error(INVALID);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    // Bound both the pasted input and the decompressed bytes, independent of the save codec.
    const json = unzlibSync(bytes, { out: new Uint8Array(MAX_JSON_BYTES + 1) });
    const check = new DataView(bytes.buffer).getUint32(bytes.length - 4);
    if (json.length > MAX_JSON_BYTES || adler32(json) !== check) throw new Error(INVALID);
    return parseRules(JSON.parse(decoder.decode(json)));
  } catch {
    throw new Error(INVALID);
  }
}

function planBuild(state: Pick<GameState, 'paragonRanks' | 'paragonPoints'>, encoded: string) {
  const rules = decodeBuildCode(encoded);
  const ranks = { ...state.paragonRanks };
  const purchases = [];
  let cost = 0;
  for (const node of PARAGON_NODES) {
    const currentRank = state.paragonRanks[node.id] ?? 0;
    const targetRank = rules.paragon[node.id] ?? 0;
    if (targetRank < currentRank) {
      throw new Error(
        `The build would remove an existing Paragon pick (${node.name}). Purchased ranks cannot be reset.`,
      );
    }
    if (targetRank === currentRank) continue;
    ranks[node.id] = targetRank;
    purchases.push({ nodeId: node.id, name: node.name, rank: targetRank });
    for (let rank = currentRank; rank < targetRank; rank++)
      cost += getParagonNodeCost(node.id, rank);
  }

  const purchased = new Set<ParagonNodeId>(purchases.map(({ nodeId }) => nodeId));
  for (const node of PARAGON_NODES) {
    if (purchased.has(node.id) && !hasParagonPrerequisite(node, ranks)) {
      throw new Error(`Missing a prerequisite for ${node.name}; no changes applied.`);
    }
  }
  if (cost > state.paragonPoints) {
    throw new Error(
      `This build needs ${cost} unspent Paragon points; you have ${state.paragonPoints}.`,
    );
  }
  const planned = { paragonRanks: ranks };
  if (
    rules.gambits.length > getMaxGambitSlots(planned) ||
    rules.filter.tier2Rules.length > getMaxFilterRules(planned)
  )
    throw new Error('This build has more rules than the selected Paragon ranks allow.');

  return { rules, ranks, cost, purchases };
}

export function reviewBuildCode(
  state: Pick<GameState, 'paragonRanks' | 'paragonPoints'>,
  encoded: string,
): BuildReview {
  try {
    const { rules, cost, purchases } = planBuild(state, encoded);
    return {
      ok: true,
      cost,
      gambitCount: rules.gambits.length,
      filterRuleCount: rules.filter.tier2Rules.length,
      purchases: purchases.map(({ name, rank }) => ({ name, rank })),
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : INVALID };
  }
}

export function applyBuildCode(
  state: GameState,
  encoded: string,
  expectedCost: number,
): BuildResult {
  try {
    const plan = planBuild(state, encoded);
    if (plan.cost !== expectedCost) return { ok: false, error: STALE };
    // Do not alter battle cooldowns or import IDs / telemetry from someone else's save.
    const previousIds = new Set(state.gambits.map(({ id }) => id));
    const retainedIds = new Set<string>();
    const gambits = plan.rules.gambits.map((gambit, index) => {
      const current = state.gambits[index];
      const sameRule = current && JSON.stringify(selectGambit(current)) === JSON.stringify(gambit);
      if (sameRule) {
        retainedIds.add(current.id);
        return current;
      }
      const baseId = `build_gambit_${index + 1}`;
      let id = baseId;
      for (let suffix = 1; previousIds.has(id); suffix++) id = `${baseId}_${suffix}`;
      previousIds.add(id);
      return { ...gambit, id, lastTriggeredTick: -999 };
    });
    const editedId = state.firstRunGuidance.editedGambitId;
    if (editedId && !retainedIds.has(editedId)) clearGambitEditGuidanceIfRemoved(state, editedId);
    state.gambits = gambits;
    const lootFilter = {
      ...state.lootFilter,
      ...plan.rules.filter,
      tier2Rules: plan.rules.filter.tier2Rules.map((rule, index) => ({
        ...rule,
        id: `build_rule_${index + 1}`,
      })),
    };
    if (lootFilter.tier3Unlocked) delete lootFilter.tier3AutoEquipOnUnlock;
    else {
      lootFilter.tier3AutoEquipOnUnlock = plan.rules.filter.tier3AutoEquipEnabled;
      lootFilter.tier3AutoEquipEnabled = false;
    }
    state.lootFilter = lootFilter;
    state.paragonRanks = plan.ranks;
    state.paragonPoints -= plan.cost;
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : INVALID };
  }
}
