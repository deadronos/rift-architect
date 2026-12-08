import { useState } from 'react';
import { RARITY_META } from '../../engine/data';
import { planLootPickup } from '../../engine/loot';
import { RECENT_LOOT_LIMIT } from '../../engine/lootHistory';
import type { GameState, LootDropOutcome } from '../../engine/types';

const OUTCOME_LABELS: Record<LootDropOutcome, string> = {
  equipped: 'Auto-equip',
  kept: 'Keep in bag',
  queued_overflow: 'Queue in Unique Overflow',
  salvaged: 'Salvage',
  lost: 'Lose to full bag',
};

export function LootDryRun({ state }: { state: GameState }) {
  const [open, setOpen] = useState(false);
  return (
    <details
      onToggle={({ currentTarget }) => setOpen(currentTarget.open)}
      className="shrink-0 rounded-xl border border-slate-800 bg-slate-900/60 p-4"
    >
      <summary className="cursor-pointer rounded text-sm font-semibold text-slate-100">
        Loot filter dry run
        <span className="ml-2 font-normal text-xs text-amber-200">
          {state.totalItemsLost.toLocaleString()} {state.totalItemsLost === 1 ? 'item' : 'items'}{' '}
          lost to full bag
        </span>
      </summary>
      {open && (
        <div className="mt-2 space-y-3 text-xs text-slate-300">
          <p>
            Preview the last {RECENT_LOOT_LIMIT} drops, newest first. Each row tests that item by
            itself with your current filter, equipment, level, and free space. Nothing is changed.
          </p>
          <p>
            Uniques go to your bag or the Unique Overflow queue and are lost only if both are full.
            Other drops check Tier 3 auto-equip first, Tier 2 keep rules next, and Tier 1
            auto-salvage last. A replaced item is checked again and salvaged if there is no room in
            the bag, even if a keep rule matches.
          </p>
          {state.recentLootDrops.length === 0 ? (
            <p>Pick up gear or resume from offline progress to start the preview.</p>
          ) : (
            <ul className="space-y-2" aria-label="Recent loot predictions">
              {state.recentLootDrops.map(({ item, outcome }, index) => {
                const plan = planLootPickup(state, item);
                const rarity = RARITY_META[item.rarity];
                return (
                  <li
                    key={`${item.id}:${index}`}
                    className="space-y-1 break-words rounded-lg border border-slate-800 bg-slate-950/60 p-2.5"
                  >
                    <p className="font-semibold">
                      <span className={rarity.color}>{item.name}</span>
                      <span className="ml-1.5 font-normal text-slate-400">
                        {rarity.label} · {item.slot}
                      </span>
                    </p>
                    <p>
                      <strong>Now: {OUTCOME_LABELS[plan.outcome]}</strong> · {plan.decision.reason}
                      {plan.capacityReason && ` · ${plan.capacityReason}`}
                    </p>
                    <p className="text-slate-400">On pickup: {OUTCOME_LABELS[outcome]}</p>
                    {plan.decision.overridden?.length ? (
                      <p className="text-amber-200">
                        Tier conflict: overrides {plan.decision.overridden.join('; ')}.
                      </p>
                    ) : null}
                    {plan.displaced && (
                      <p>
                        Replaced {plan.displaced.item.name}: {plan.displaced.action} ·{' '}
                        {plan.displaced.reason}
                        {plan.displaced.overridden?.length ? (
                          <span className="text-amber-200">
                            {' '}
                            · overrides {plan.displaced.overridden.join('; ')}
                          </span>
                        ) : null}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </details>
  );
}
