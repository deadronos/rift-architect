import { GAMBIT_CONDITIONS } from './data';
import { dist, type SimWorld } from './simulation/world';
import type { EnemyEntity, GambitConditionId, GambitSlot } from './types';

export const MAX_GAMBIT_PREDICATES = 3;
export const NUMERIC_COMPARATORS = ['<', '<=', '==', '>=', '>'] as const;
export type NumericComparator = (typeof NUMERIC_COMPARATORS)[number];

const nearbyCount = (world: SimWorld, radius: number) => {
  const { hero } = world;
  let count = 0;
  for (const enemy of world.enemies) {
    if (enemy.hp > 0 && dist(hero.x, hero.z, enemy.x, enemy.z) <= radius + enemy.radius) count++;
  }
  return count;
};

type ConditionContext = { world: SimWorld; nearest: EnemyEntity | null };

const numericSubjects = {
  hero_hp: {
    label: 'Hero health',
    max: 1,
    percent: true,
    read: ({ world: { hero } }: ConditionContext) => hero.hp / Math.max(1, hero.maxHp),
  },
  melee_count: {
    label: 'Enemies in melee range',
    max: 999,
    percent: false,
    read: ({ world }: ConditionContext) => nearbyCount(world, 3.3),
  },
  close_melee_count: {
    label: 'Enemies in tight melee range',
    max: 999,
    percent: false,
    read: ({ world }: ConditionContext) => nearbyCount(world, 3.2),
  },
  target_hp: {
    label: 'Nearby target health',
    max: 1,
    percent: true,
    read: ({ world: { hero }, nearest }: ConditionContext) =>
      nearest && dist(hero.x, hero.z, nearest.x, nearest.z) <= 3 ? nearest.hp / nearest.maxHp : NaN,
  },
};

const booleanSubjects = {
  boss_present: {
    label: 'Boss active',
    read: ({ world }: ConditionContext) => world.enemies.some((e) => e.hp > 0 && e.kind === 'boss'),
  },
  in_combat: {
    label: 'Enemy within combat range',
    read: ({ world: { hero }, nearest }: ConditionContext) =>
      nearest !== null && dist(hero.x, hero.z, nearest.x, nearest.z) <= 8.5,
  },
  telegraph_or_idle: {
    label: 'Incoming AoE or out of combat for 2s',
    read: ({ world: { hero, telegraphs } }: ConditionContext) =>
      hero.outOfCombatTicks >= 20 ||
      telegraphs.some((t) => !t.fromHero && dist(hero.x, hero.z, t.x, t.z) <= t.radius + 0.6),
  },
};

type NumericSubject = keyof typeof numericSubjects;
type BooleanSubject = keyof typeof booleanSubjects;
export type GambitPredicate =
  | { subject: NumericSubject; comparator: NumericComparator; value: number }
  | { subject: BooleanSubject; comparator: '=='; value: boolean };

export type GambitCondition = { all: GambitPredicate[] };

export const GAMBIT_SUBJECTS = { ...numericSubjects, ...booleanSubjects };
export const GAMBIT_PRESETS: Record<GambitConditionId, GambitCondition> = {
  hp_below_40: { all: [{ subject: 'hero_hp', comparator: '<', value: 0.4 }] },
  hp_below_65: { all: [{ subject: 'hero_hp', comparator: '<', value: 0.65 }] },
  enemies_melee_3: { all: [{ subject: 'melee_count', comparator: '>=', value: 3 }] },
  enemies_melee_1: { all: [{ subject: 'close_melee_count', comparator: '>=', value: 1 }] },
  boss_telegraph_or_ooc_2s: {
    all: [{ subject: 'telegraph_or_idle', comparator: '==', value: true }],
  },
  boss_present: { all: [{ subject: 'boss_present', comparator: '==', value: true }] },
  enemy_low_hp: { all: [{ subject: 'target_hp', comparator: '<', value: 0.35 }] },
  in_combat: { all: [{ subject: 'in_combat', comparator: '==', value: true }] },
  always: { all: [] },
};

function owns<T extends object>(record: T, key: unknown): key is keyof T {
  return typeof key === 'string' && Object.hasOwn(record, key);
}

export function parseGambitCondition(value: unknown): GambitCondition | null {
  if (!value || typeof value !== 'object' || !('all' in value)) return null;
  const { all } = value;
  if (!Array.isArray(all) || all.length > MAX_GAMBIT_PREDICATES) return null;
  const predicates: GambitPredicate[] = [];
  for (const entry of all as unknown[]) {
    if (!entry || typeof entry !== 'object') return null;
    const { subject, comparator, value } = entry as Record<string, unknown>;
    if (owns(numericSubjects, subject)) {
      const def = numericSubjects[subject];
      if (
        !NUMERIC_COMPARATORS.some((candidate) => candidate === comparator) ||
        typeof value !== 'number' ||
        !Number.isFinite(value) ||
        value < 0 ||
        value > def.max ||
        (!def.percent && !Number.isInteger(value))
      )
        return null;
      predicates.push({ subject, comparator: comparator as NumericComparator, value });
    } else if (
      owns(booleanSubjects, subject) &&
      comparator === '==' &&
      typeof value === 'boolean'
    ) {
      predicates.push({ subject, comparator, value });
    } else return null;
  }
  return { all: predicates };
}

export function defaultGambitPredicate(subject: GambitPredicate['subject']): GambitPredicate {
  if (owns(numericSubjects, subject)) {
    return numericSubjects[subject].percent
      ? { subject, comparator: '<', value: 0.5 }
      : { subject, comparator: '>=', value: 1 };
  }
  return { subject, comparator: '==', value: true };
}

export function numericGambitSubject(subject: GambitPredicate['subject']) {
  return owns(numericSubjects, subject) ? numericSubjects[subject] : null;
}

function compare(actual: number, comparator: NumericComparator, threshold: number): boolean {
  switch (comparator) {
    case '<':
      return actual < threshold;
    case '<=':
      return actual <= threshold;
    case '==':
      return actual === threshold;
    case '>=':
      return actual >= threshold;
    case '>':
      return actual > threshold;
  }
}

export function evaluateGambitCondition(
  slot: Pick<GambitSlot, 'conditionId' | 'condition'>,
  world: SimWorld,
  nearest: EnemyEntity | null,
): boolean {
  const condition =
    slot.condition ??
    (owns(GAMBIT_PRESETS, slot.conditionId) ? GAMBIT_PRESETS[slot.conditionId] : null);
  if (!condition) return false;
  const context = { world, nearest };
  for (const predicate of condition.all) {
    const { subject } = predicate;
    if (typeof predicate.value === 'number' && owns(numericSubjects, subject)) {
      if (!compare(numericSubjects[subject].read(context), predicate.comparator, predicate.value))
        return false;
    } else if (
      !owns(booleanSubjects, subject) ||
      booleanSubjects[subject].read(context) !== predicate.value
    ) {
      return false;
    }
  }
  return true;
}

export function describeGambitCondition(
  slot: Pick<GambitSlot, 'conditionId' | 'condition'>,
  short = false,
): string {
  if (!slot.condition) {
    const preset = owns(GAMBIT_CONDITIONS, slot.conditionId)
      ? GAMBIT_CONDITIONS[slot.conditionId]
      : null;
    return (short ? preset?.short : preset?.label) ?? 'Unknown condition';
  }
  if (slot.condition.all.length === 0) return 'Always';
  return slot.condition.all
    .map((predicate) => {
      const label = GAMBIT_SUBJECTS[predicate.subject].label;
      if (typeof predicate.value === 'boolean') return predicate.value ? label : `Not: ${label}`;
      const value = numericGambitSubject(predicate.subject)?.percent
        ? `${Number((predicate.value * 100).toFixed(4))}%`
        : predicate.value;
      return `${label} ${predicate.comparator} ${value}`;
    })
    .join(' AND ');
}
