import { RIFT_MODIFIERS, TICK_MS } from '../engine/data';
import type { DeathDamageSource, DeathRecap, HealWindowOutcome } from '../engine/types';

const damageLabels: Record<DeathDamageSource['kind'], string> = {
  melee: 'melee',
  projectile: 'projectile',
  area: 'area attack',
  unknown: 'unclassified',
};

const healLabels: Record<HealWindowOutcome, string> = {
  fired: 'Potion fired',
  cooldown: 'Potion on cooldown',
  higher_priority: 'Higher-priority Gambit fired',
};

function damageText(source: DeathDamageSource) {
  return `${source.name} (${damageLabels[source.kind]}) · ${source.damage.toLocaleString(undefined, { maximumFractionDigits: 1 })} damage`;
}

export function LastDeathCard({ recap }: { recap: DeathRecap }) {
  const healSummary =
    recap.healTriggerCount > 0
      ? `Potion condition met on ${recap.healTriggerCount} ticks · fired ${recap.healFireCount}×`
      : recap.healRuleEnabled
        ? 'Potion condition did not match'
        : 'No enabled potion Gambit';

  return (
    <section
      aria-label="Last death"
      className="mb-2 rounded border border-rose-900/70 bg-rose-950/25 p-2 font-sans text-xs text-slate-300"
    >
      <h3 className="font-semibold text-rose-300">
        Last death · Floor {recap.floor} · Streak {recap.streak}
      </h3>
      <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-2 gap-y-1">
        <dt className="text-slate-400">Fatal hit</dt>
        <dd className="min-w-0 wrap-anywhere">{damageText(recap.finalHit)}</dd>
        <dt className="text-slate-400">Top source (last 1s)</dt>
        <dd className="min-w-0 wrap-anywhere">{damageText(recap.topDamage)}</dd>
        <dt className="text-slate-400">Rift mods</dt>
        <dd>{recap.activeRiftMods.map((id) => RIFT_MODIFIERS[id].name).join(', ') || 'None'}</dd>
        <dt className="text-slate-400">Heal Gambit (last 5s)</dt>
        <dd>{healSummary}</dd>
      </dl>
      {recap.healWindows.length > 0 && (
        <details className="mt-1.5">
          <summary className="cursor-pointer rounded text-slate-300 focus-visible:outline focus-visible:outline-sky-400">
            HP at each heal window
          </summary>
          <ul className="mt-1 space-y-0.5 text-slate-400">
            {recap.healWindows.map((sample) => (
              <li key={sample.ticksBeforeDeath}>
                {sample.ticksBeforeDeath === 0
                  ? 'Fatal tick'
                  : `${((sample.ticksBeforeDeath * TICK_MS) / 1000).toFixed(1)}s before death`}
                {': '}
                {Math.round(sample.hp)} / {Math.round(sample.maxHp)} HP ·{' '}
                {healLabels[sample.outcome]}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
