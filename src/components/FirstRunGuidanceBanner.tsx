import React from 'react';
import { ArrowRight, CheckCircle2, Compass, X, Zap } from 'lucide-react';
import { getFirstRunGuidanceSnapshot } from '../engine/firstRunGuidance';
import { useGameStore } from '../store/gameStore';

interface FirstRunGuidanceBannerProps {
  activeTab: string;
  onOpenGambits: () => void;
}

export const FirstRunGuidanceBanner: React.FC<FirstRunGuidanceBannerProps> = ({
  activeTab,
  onOpenGambits,
}) => {
  const gameState = useGameStore((s) => s.gameState);
  const hud = useGameStore((s) => s.hud);
  const dismissFirstRunGuidance = useGameStore((s) => s.dismissFirstRunGuidance);

  const snapshot = getFirstRunGuidanceSnapshot(gameState, hud);
  if (!snapshot.visible) return null;

  const steps = [
    {
      id: 'kill_quota',
      label: '1. Kill quota',
      done: snapshot.step !== 'kill_quota',
      active: snapshot.step === 'kill_quota',
    },
    {
      id: 'defeat_boss',
      label: '2. Defeat boss',
      done: snapshot.firstBossDefeated,
      active: snapshot.step === 'defeat_boss',
    },
    {
      id: 'inspect_gambit',
      label: '3. Edit Gambit',
      done: snapshot.step === 'watch_edited_fire' || snapshot.step === 'edited_rule_fired',
      active: snapshot.step === 'inspect_gambit',
    },
    {
      id: 'edited_rule_fired',
      label: '4. Rule fires',
      done: snapshot.step === 'edited_rule_fired',
      active: snapshot.step === 'watch_edited_fire',
    },
  ];

  const quotaPct = Math.min(
    100,
    Math.round((snapshot.kills / Math.max(1, snapshot.killQuota)) * 100),
  );
  const edited = snapshot.editedGambit;

  return (
    <section
      aria-label="First-run objective"
      className="shrink-0 rounded-xl border border-amber-500/35 bg-slate-900/75 px-3 py-2.5 sm:px-3.5 sm:py-3 shadow-md"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-amber-300 mr-1">
            <Compass className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
            First Run
          </span>
          {steps.map((item) => (
            <span
              key={item.id}
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                item.done
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : item.active
                    ? 'border-amber-400/60 bg-amber-500/15 text-amber-200'
                    : 'border-slate-800 bg-slate-950/60 text-slate-500'
              }`}
            >
              {item.done && (
                <CheckCircle2 className="w-3 h-3 text-emerald-400" aria-hidden="true" />
              )}
              {item.label}
            </span>
          ))}
        </div>

        <div className="flex items-center gap-1.5 ml-auto shrink-0">
          {(snapshot.step === 'inspect_gambit' || snapshot.step === 'watch_edited_fire') &&
            activeTab !== 'gambits' && (
              <button
                type="button"
                onClick={onOpenGambits}
                className="px-2.5 py-1 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs inline-flex items-center gap-1 transition cursor-pointer"
              >
                Open Gambits <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          {snapshot.step === 'edited_rule_fired' ? (
            <button
              type="button"
              onClick={dismissFirstRunGuidance}
              className="px-2.5 py-1 rounded-md bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition cursor-pointer"
            >
              Done
            </button>
          ) : (
            <button
              type="button"
              onClick={dismissFirstRunGuidance}
              aria-label="Skip first-run guidance"
              className="px-2 py-1 rounded-md border border-slate-700 bg-slate-950/70 hover:bg-slate-800 text-slate-300 text-xs inline-flex items-center gap-1 transition cursor-pointer"
            >
              <X className="w-3 h-3" aria-hidden="true" /> Skip
            </button>
          )}
        </div>
      </div>

      <div
        className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs"
        aria-live="polite"
      >
        {snapshot.step === 'kill_quota' && (
          <>
            <p className="text-slate-200 leading-snug">
              Clear Floor 1 packs to hit the kill quota and summon the Floor Boss.
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <span className="font-mono text-[11px] font-semibold text-amber-300 tabular-nums">
                {snapshot.kills} / {snapshot.killQuota} kills
              </span>
              <div
                role="progressbar"
                aria-label="Floor 1 kill quota"
                aria-valuemin={0}
                aria-valuenow={snapshot.kills}
                aria-valuemax={snapshot.killQuota}
                className="w-24 h-1.5 rounded-full bg-slate-800 overflow-hidden"
              >
                <div
                  className="h-full bg-amber-400 transition-[width] duration-150"
                  style={{ width: `${quotaPct}%` }}
                />
              </div>
            </div>
          </>
        )}

        {snapshot.step === 'defeat_boss' && (
          <>
            <p className="text-slate-200 leading-snug">
              <strong className="text-rose-200">{snapshot.bossName ?? 'Floor 1 Boss'}</strong> has
              appeared—defeat it, then inspect one useful Gambit.
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <span className="font-mono text-[11px] font-semibold text-rose-300 tabular-nums">
                Boss {snapshot.bossHpPct}% HP
              </span>
              <div
                role="progressbar"
                aria-label={`${snapshot.bossName ?? 'Floor 1 Boss'} health`}
                aria-valuemin={0}
                aria-valuenow={snapshot.bossHp}
                aria-valuemax={Math.max(1, snapshot.bossMaxHp)}
                className="w-24 h-1.5 rounded-full bg-slate-800 overflow-hidden"
              >
                <div
                  className="h-full bg-rose-500 transition-[width] duration-150"
                  style={{ width: `${snapshot.bossHpPct}%` }}
                />
              </div>
            </div>
          </>
        )}

        {snapshot.step === 'inspect_gambit' && (
          <p className="text-slate-200 leading-snug">
            Boss defeated!{' '}
            {activeTab === 'gambits'
              ? 'Edit any enabled rule below—for example, change Slot 2 (Whirlwind) to "≥ 1 enemy in melee range" so it triggers on bosses too.'
              : 'Open Gambits and edit one useful rule (such as setting Slot 2 Whirlwind to "≥ 1 enemy in melee range").'}
          </p>
        )}

        {snapshot.step === 'watch_edited_fire' && edited && (
          <>
            <p className="text-slate-200 leading-snug">
              Watching your edited rule:{' '}
              <strong className="text-amber-200">
                {edited.skillName} IF {edited.conditionLabel}
              </strong>
              . Keep fighting to see it trigger.
            </p>
            <span className="font-mono text-[11px] px-2 py-0.5 rounded-full border border-sky-500/40 bg-sky-500/15 text-sky-300 shrink-0">
              Waiting to fire
            </span>
          </>
        )}

        {snapshot.step === 'edited_rule_fired' && edited && (
          <>
            <p className="text-emerald-100 leading-snug">
              Edited rule fired:{' '}
              <strong className="text-emerald-300">
                {edited.skillName} ({edited.conditionShort})
              </strong>{' '}
              triggered {edited.fireCount}×{edited.recentlyFired ? ' — firing now!' : '.'}
            </p>
            <span
              className={`font-mono text-[11px] px-2 py-0.5 rounded-full border border-emerald-500/50 bg-emerald-500/15 text-emerald-300 inline-flex items-center gap-1 shrink-0 ${
                edited.recentlyFired ? 'animate-pulse' : ''
              }`}
            >
              <Zap className="w-3 h-3" aria-hidden="true" />
              {edited.recentlyFired ? 'FIRED' : `Fired ${edited.fireCount}×`}
            </span>
          </>
        )}
      </div>
    </section>
  );
};
