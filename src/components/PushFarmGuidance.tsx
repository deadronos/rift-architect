import { useId } from 'react';
import { AlertTriangle, Compass, Cpu, Repeat, Shield, X } from 'lucide-react';
import { evaluatePushFarmGuidance } from '../engine/pushFarmGuidance';
import { useGameStore } from '../store/gameStore';

interface PushFarmGuidanceProps {
  onOpenTab: (tab: 'gear' | 'gambits') => void;
}

export function PushFarmGuidance({ onOpenTab }: PushFarmGuidanceProps) {
  const headingId = useId();
  const gameState = useGameStore((s) => s.gameState);
  const setFloorMode = useGameStore((s) => s.setFloorMode);
  const dismissPushFarmGuidance = useGameStore((s) => s.dismissPushFarmGuidance);

  const guidance = evaluatePushFarmGuidance(gameState);
  if (!guidance) return null;

  const isStalled = guidance.reason === 'repeated_deaths';

  return (
    <aside
      aria-labelledby={headingId}
      className={`shrink-0 max-h-[48%] lg:max-h-none overflow-y-auto rounded-xl border p-3 sm:p-3.5 text-xs space-y-2.5 ${
        isStalled
          ? 'border-rose-500/40 bg-rose-950/20 text-slate-200'
          : 'border-amber-500/40 bg-amber-950/20 text-slate-200'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {isStalled ? (
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" aria-hidden="true" />
          ) : (
            <Compass className="w-4 h-4 shrink-0 text-amber-400" aria-hidden="true" />
          )}
          <h2
            id={headingId}
            className={`font-semibold leading-snug ${
              isStalled ? 'text-rose-200' : 'text-amber-200'
            }`}
          >
            {guidance.title}
          </h2>
        </div>
        <button
          type="button"
          onClick={() => dismissPushFarmGuidance(guidance.reason)}
          aria-label="Dismiss guidance"
          className="shrink-0 rounded p-1 text-slate-400 hover:bg-slate-800/70 hover:text-slate-100 transition cursor-pointer"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      <p className="text-[11px] leading-relaxed text-slate-300">{guidance.summary}</p>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px] leading-relaxed text-slate-300">
        <div className="rounded-lg border border-slate-800/90 bg-slate-950/60 px-2.5 py-2">
          {guidance.advancementNote}
        </div>
        <div className="rounded-lg border border-slate-800/90 bg-slate-950/60 px-2.5 py-2">
          {guidance.rewardsNote}
        </div>
      </div>

      <ul className="space-y-1 text-[11px] leading-relaxed text-slate-300">
        <li className="flex items-start gap-1.5">
          <Repeat className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-400" aria-hidden="true" />
          <span>{guidance.reasonsToAct.farm}</span>
        </li>
        <li className="flex items-start gap-1.5">
          <Shield className="w-3.5 h-3.5 mt-0.5 shrink-0 text-sky-400" aria-hidden="true" />
          <span>{guidance.reasonsToAct.gear}</span>
        </li>
        <li className="flex items-start gap-1.5">
          <Cpu className="w-3.5 h-3.5 mt-0.5 shrink-0 text-emerald-400" aria-hidden="true" />
          <span>{guidance.reasonsToAct.gambits}</span>
        </li>
      </ul>

      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
        {guidance.suggestedFarmFloor !== null && (
          <button
            type="button"
            onClick={() => setFloorMode('farm', guidance.suggestedFarmFloor!)}
            className="px-2.5 py-1 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-[11px] transition cursor-pointer"
          >
            Farm Floor {guidance.suggestedFarmFloor}
          </button>
        )}
        <button
          type="button"
          onClick={() => onOpenTab('gear')}
          className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-medium text-[11px] transition cursor-pointer"
        >
          Inspect Gear
        </button>
        <button
          type="button"
          onClick={() => onOpenTab('gambits')}
          className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-medium text-[11px] transition cursor-pointer"
        >
          Edit Gambits
        </button>
        <button
          type="button"
          onClick={() => dismissPushFarmGuidance(guidance.reason)}
          className="ml-auto px-2.5 py-1 rounded-md border border-slate-700/80 text-slate-300 hover:bg-slate-800/70 text-[11px] transition cursor-pointer"
        >
          {guidance.floorMode === 'push' ? 'Keep Auto-Pushing' : 'Dismiss'}
        </button>
      </div>
    </aside>
  );
}
