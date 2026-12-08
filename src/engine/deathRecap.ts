import { RIFT_MODIFIERS, TICK_MS } from './data';
import type {
  DeathDamageKind,
  DeathDamageSource,
  DeathHealWindow,
  DeathRecap,
  GameState,
  HealWindowOutcome,
  HeroEntity,
} from './types';

const DAMAGE_TICKS = 1000 / TICK_MS;
const HEAL_TICKS = 5000 / TICK_MS;
const NAME_LIMIT = 80;
const damageKinds: readonly DeathDamageKind[] = ['melee', 'projectile', 'area', 'unknown'];
const outcomes: readonly HealWindowOutcome[] = ['fired', 'cooldown', 'higher_priority'];
type DamageTick = { tick: number; sources: Map<string, DeathDamageSource> };
type HealTick = Omit<DeathHealWindow, 'ticksBeforeDeath'> & { tick: number };
type DeathTrace = { damage: DamageTick[]; heal: HealTick[] };

// A new hero starts a new encounter trace. Neither ring is serialized or sent to the UI.
const traces = new WeakMap<HeroEntity, DeathTrace>();

function traceFor(hero: HeroEntity): DeathTrace {
  let trace = traces.get(hero);
  if (!trace) {
    trace = { damage: [], heal: [] };
    traces.set(hero, trace);
  }
  return trace;
}

const sourceKey = (name: string, kind: DeathDamageKind) => `${kind}:${name}`;

export function recordIncomingDamage(
  hero: HeroEntity,
  tick: number,
  name: string,
  kind: DeathDamageKind,
  damage: number,
) {
  if (damage <= 0) return;
  const { damage: ring } = traceFor(hero);
  const index = tick % DAMAGE_TICKS;
  let bucket = ring[index];
  if (!bucket) {
    bucket = { tick, sources: new Map() };
    ring[index] = bucket;
  } else if (bucket.tick !== tick) {
    bucket.tick = tick;
    bucket.sources.clear();
  }

  const key = sourceKey(name, kind);
  const source = bucket.sources.get(key);
  if (source) source.damage += damage;
  else bucket.sources.set(key, { name, kind, damage });
}

export function recordHealWindow(
  hero: HeroEntity,
  tick: number,
  hp: number,
  outcome: HealWindowOutcome,
) {
  const ring = traceFor(hero).heal;
  const index = tick % HEAL_TICKS;
  const sample = ring[index];
  if (sample) {
    sample.tick = tick;
    sample.hp = hp;
    sample.maxHp = hero.maxHp;
    sample.outcome = outcome;
  } else {
    ring[index] = { tick, hp, maxHp: hero.maxHp, outcome };
  }
}

export function captureDeath(
  state: GameState,
  hero: HeroEntity,
  finalHit: DeathDamageSource,
): DeathRecap {
  const trace = traces.get(hero);
  const totalBySource = new Map<string, DeathDamageSource>();
  for (const bucket of trace?.damage ?? []) {
    if (!bucket || state.tick - bucket.tick >= DAMAGE_TICKS) continue;
    for (const source of bucket.sources.values()) {
      const key = sourceKey(source.name, source.kind);
      const total = totalBySource.get(key);
      if (total) total.damage += source.damage;
      else totalBySource.set(key, { ...source });
    }
  }
  let topDamage = totalBySource.get(sourceKey(finalHit.name, finalHit.kind)) ?? finalHit;
  for (const source of totalBySource.values()) {
    if (source.damage > topDamage.damage) topDamage = source;
  }

  const healWindows: DeathHealWindow[] = [];
  let healTriggerCount = 0;
  let healFireCount = 0;
  let previousOutcome: HealWindowOutcome | undefined;
  for (let tick = Math.max(0, state.tick - HEAL_TICKS + 1); tick <= state.tick; tick++) {
    const sample = trace?.heal[tick % HEAL_TICKS];
    if (sample?.tick !== tick) {
      previousOutcome = undefined;
      continue;
    }
    healTriggerCount++;
    if (sample.outcome === 'fired') healFireCount++;
    // A continuous low-HP stretch is one window unless the blocker changes.
    if (sample.outcome !== previousOutcome || sample.outcome === 'fired') {
      healWindows.push({
        ticksBeforeDeath: state.tick - tick,
        hp: sample.hp,
        maxHp: sample.maxHp,
        outcome: sample.outcome,
      });
    }
    previousOutcome = sample.outcome;
  }

  return {
    floor: state.floor,
    streak: state.streak,
    activeRiftMods: [...state.activeRiftMods],
    finalHit: { ...finalHit, name: finalHit.name.slice(0, NAME_LIMIT) },
    topDamage: { ...topDamage, name: topDamage.name.slice(0, NAME_LIMIT) },
    healRuleEnabled: state.gambits.some((slot) => slot.enabled && slot.skillId === 'health_potion'),
    healTriggerCount,
    healFireCount,
    healWindows,
  };
}

function isCount(value: number, min: number, max = Number.MAX_SAFE_INTEGER): boolean {
  return Number.isSafeInteger(value) && value >= min && value <= max;
}

function isValidDamage(source: DeathDamageSource | null | undefined): boolean {
  return Boolean(
    source &&
    typeof source.name === 'string' &&
    source.name.length > 0 &&
    source.name.length <= NAME_LIMIT &&
    damageKinds.includes(source.kind) &&
    Number.isFinite(source.damage) &&
    source.damage > 0,
  );
}

// Older saves did not carry a recap. Malformed diagnostic data must not prevent recovery.
export function hydrateLastDeath(recap: DeathRecap | null | undefined): DeathRecap | null {
  if (
    !recap ||
    !isCount(recap.floor, 1) ||
    !isCount(recap.streak, 0) ||
    !isValidDamage(recap.finalHit) ||
    !isValidDamage(recap.topDamage) ||
    typeof recap.healRuleEnabled !== 'boolean' ||
    !isCount(recap.healTriggerCount, 0, HEAL_TICKS) ||
    !isCount(recap.healFireCount, 0, recap.healTriggerCount) ||
    !Array.isArray(recap.activeRiftMods) ||
    recap.activeRiftMods.length > Object.keys(RIFT_MODIFIERS).length ||
    !recap.activeRiftMods.every(
      (id) => typeof id === 'string' && Object.hasOwn(RIFT_MODIFIERS, id),
    ) ||
    !Array.isArray(recap.healWindows) ||
    recap.healWindows.length > recap.healTriggerCount ||
    !recap.healWindows.every(
      (sample) =>
        sample &&
        isCount(sample.ticksBeforeDeath, 0, HEAL_TICKS - 1) &&
        Number.isFinite(sample.hp) &&
        Number.isFinite(sample.maxHp) &&
        sample.hp >= 0 &&
        sample.hp <= sample.maxHp &&
        sample.maxHp > 0 &&
        outcomes.includes(sample.outcome),
    )
  ) {
    return null;
  }
  // Keep the validated shape bounded even if an imported save contains extra properties.
  return {
    floor: recap.floor,
    streak: recap.streak,
    activeRiftMods: [...new Set(recap.activeRiftMods)],
    finalHit: {
      name: recap.finalHit.name,
      kind: recap.finalHit.kind,
      damage: recap.finalHit.damage,
    },
    topDamage: {
      name: recap.topDamage.name,
      kind: recap.topDamage.kind,
      damage: recap.topDamage.damage,
    },
    healRuleEnabled: recap.healRuleEnabled,
    healTriggerCount: recap.healTriggerCount,
    healFireCount: recap.healFireCount,
    healWindows: recap.healWindows.map(({ ticksBeforeDeath, hp, maxHp, outcome }) => ({
      ticksBeforeDeath,
      hp,
      maxHp,
      outcome,
    })),
  };
}
