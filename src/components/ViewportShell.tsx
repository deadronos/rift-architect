import { Leaf, Pause, Play, Shield, Skull, Sparkles } from 'lucide-react';
import type { ReactNode } from 'react';
import { RIFT_MODIFIERS } from '../engine/data';
import { useGameStore } from '../store/gameStore';
import { FloorModeControls } from './FloorModeControls';

export function ViewportShell({ children }: { children: ReactNode }) {
  const ecoMode = useGameStore((s) => s.gameState.ecoMode);
  const paused = useGameStore((s) => s.gameState.paused);
  const simSpeed = useGameStore((s) => s.gameState.simSpeed);
  const activeRiftMods = useGameStore((s) => s.gameState.activeRiftMods);
  const hud = useGameStore((s) => s.hud);
  const toggleEcoMode = useGameStore((s) => s.toggleEcoMode);
  const togglePaused = useGameStore((s) => s.togglePaused);
  const setSimSpeed = useGameStore((s) => s.setSimSpeed);

  const bossActive = hud.bossSpawned && !hud.bossDefeated;
  const encounterLabel = bossActive ? hud.bossName || 'Boss' : 'Kill quota';
  const encounterMaximum = Math.max(1, bossActive ? hud.bossMaxHp : hud.killQuota);
  const encounterValue = Math.max(
    0,
    Math.min(encounterMaximum, bossActive ? hud.bossHp : hud.kills),
  );
  const encounterPct = Math.round((encounterValue / encounterMaximum) * 100);
  const hpMaximum = Math.max(1, hud.heroMaxHp);
  const hpValue = Math.max(0, Math.min(hpMaximum, hud.heroHp));
  const hpPct = Math.round((hpValue / hpMaximum) * 100);

  return (
    <div className="relative w-full h-full lg:h-[54%] lg:min-h-[290px] bg-[#090b10] border-b border-slate-800/80 overflow-hidden select-none">
      {children}
      {/* Top HUD: Floor Progress & Viewport Controls */}
      <div className="absolute top-2 left-2 right-2 lg:top-3 lg:left-3 lg:right-3 flex flex-wrap sm:flex-nowrap items-start justify-between gap-1.5 sm:gap-2 z-20 pointer-events-none">
        <div className="min-w-[136px] flex-1 rounded-lg border border-slate-700/80 bg-slate-950/90 px-2.5 py-1.5 shadow-lg backdrop-blur-md sm:max-w-64 sm:px-3">
          <div className="flex items-center justify-between gap-2">
            <span className="shrink-0 text-sm font-bold text-amber-200">
              Floor {hud.floorNumber}
            </span>
            {hud.bossDefeated && (
              <span className="text-xs font-semibold text-sky-300">Portal open</span>
            )}
          </div>
          {!hud.bossDefeated && (
            <>
              <div className="mb-1 flex items-start justify-between gap-1.5 text-xs leading-tight">
                <span
                  className={`flex min-w-0 items-start gap-1 ${bossActive ? 'text-rose-200' : 'text-slate-300'}`}
                >
                  {bossActive && <Skull className="mt-0.5 size-3 shrink-0" aria-hidden="true" />}
                  <span className="min-w-0 break-words">{encounterLabel}</span>
                </span>
                <span className="shrink-0 font-semibold tabular-nums text-slate-100">
                  {bossActive ? `${encounterPct}%` : `${hud.kills} / ${hud.killQuota}`}
                </span>
              </div>
              <div
                key={bossActive ? 'boss' : 'quota'}
                role="progressbar"
                aria-label={bossActive ? `${encounterLabel} health` : encounterLabel}
                aria-valuenow={encounterValue}
                aria-valuemax={encounterMaximum}
                className="h-1.5 overflow-hidden rounded-full bg-slate-800"
              >
                <div
                  className={`h-full transition-[width] duration-150 ${bossActive ? 'bg-rose-500' : 'bg-amber-400'}`}
                  style={{ width: `${encounterPct}%` }}
                />
              </div>
            </>
          )}
        </div>

        {/* Viewport Controls */}
        <div className="flex items-center gap-1 sm:gap-1.5 pointer-events-auto shrink-0 ml-auto">
          <button
            type="button"
            onClick={togglePaused}
            aria-label={paused ? 'Resume Simulation' : 'Pause Simulation'}
            aria-pressed={paused}
            title={paused ? 'Resume Simulation' : 'Pause Simulation'}
            className="px-2 py-1.5 rounded-md bg-slate-950/85 hover:bg-slate-800 border border-slate-700/80 text-slate-200 text-xs flex items-center gap-1 transition cursor-pointer"
          >
            {paused ? (
              <Play className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Pause className="w-3.5 h-3.5" />
            )}
          </button>
          <div className="flex bg-slate-950/85 border border-slate-700/80 rounded-md overflow-hidden text-[11px] font-mono">
            {([1, 2, 4] as const).map((spd) => (
              <button
                key={spd}
                type="button"
                aria-pressed={simSpeed === spd}
                onClick={() => setSimSpeed(spd)}
                className={`px-1.5 sm:px-2 py-1.5 transition cursor-pointer ${
                  simSpeed === spd
                    ? 'bg-amber-500/25 text-amber-300 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {spd}x
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={toggleEcoMode}
            aria-pressed={ecoMode}
            title="Eco Mode pauses 3D GPU rendering while keeping the 10 Hz simulation running"
            className={`px-2 sm:px-2.5 py-1.5 rounded-md border text-xs font-medium flex items-center gap-1 sm:gap-1.5 transition cursor-pointer ${
              ecoMode
                ? 'bg-emerald-500/20 border-emerald-500/70 text-emerald-300'
                : 'bg-slate-950/85 border-slate-700/80 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Leaf className="w-3.5 h-3.5" />
            Eco
          </button>
        </div>
      </div>

      {/* Bottom HUD Stack: Floor Mode + Hero HP / Barrier & Active Rift Mods */}
      <div className="absolute bottom-2 left-2 right-2 lg:bottom-3 lg:left-3 lg:right-3 flex flex-col gap-1.5 z-20 pointer-events-none">
        <div className="self-start pointer-events-auto rounded-lg border border-slate-800/90 bg-slate-950/85 px-2 py-1.5 sm:px-2.5 sm:py-2 shadow-lg backdrop-blur-md">
          <FloorModeControls />
        </div>

        <div className="flex items-end justify-between gap-2">
          <div className="bg-slate-950/85 border border-slate-800/90 rounded-lg px-2.5 py-1.5 sm:px-3 sm:py-2 backdrop-blur-md min-w-[142px] flex-1 sm:flex-none sm:min-w-[205px] shadow-lg">
            <div className="flex items-center justify-between text-[11px] sm:text-xs mb-1">
              <span className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
                Hero HP
                {hud.heroBarrier > 0 && (
                  <span className="text-[10px] text-sky-300 bg-sky-500/20 px-1.5 py-0.5 rounded flex items-center gap-0.5">
                    <Shield className="w-2.5 h-2.5" /> +{hud.heroBarrier}
                  </span>
                )}
              </span>
              <span className="text-sm leading-4 font-bold tabular-nums text-slate-100">
                {hud.heroHp} / {hud.heroMaxHp}
              </span>
            </div>
            <div
              role="meter"
              aria-label="Hero health"
              aria-valuenow={hpValue}
              aria-valuemax={hpMaximum}
              className="h-2 w-full overflow-hidden rounded-full bg-slate-800"
            >
              <div
                className={`h-full transition-[width] duration-150 ${
                  hpPct < 35 ? 'bg-rose-500' : hpPct < 65 ? 'bg-amber-400' : 'bg-emerald-500'
                }`}
                style={{ width: `${hpPct}%` }}
              />
            </div>
          </div>

          {/* Active Rift Mods pills */}
          {activeRiftMods.length > 0 && (
            <div className="flex flex-wrap justify-end gap-1 max-w-[50%]">
              {activeRiftMods.map((m) => (
                <span
                  key={m}
                  className="text-[10px] font-medium px-2 py-0.5 rounded bg-slate-950/85 text-slate-300 flex items-center gap-1"
                >
                  <Sparkles className="w-2.5 h-2.5 text-slate-400" aria-hidden="true" />
                  {RIFT_MODIFIERS[m].name}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
