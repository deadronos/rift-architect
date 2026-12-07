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

  const quotaPct = Math.min(100, Math.round((hud.kills / Math.max(1, hud.killQuota)) * 100));
  const hpPct = Math.max(
    0,
    Math.min(100, Math.round((hud.heroHp / Math.max(1, hud.heroMaxHp)) * 100)),
  );
  const bossPct =
    hud.bossMaxHp > 0 ? Math.max(0, Math.round((hud.bossHp / hud.bossMaxHp) * 100)) : 0;

  return (
    <div className="relative w-full h-full lg:h-[54%] lg:min-h-[290px] bg-[#090b10] border-b border-slate-800/80 overflow-hidden select-none">
      {children}
      {/* Top HUD: Floor Progress & Viewport Controls */}
      <div className="absolute top-2 left-2 right-2 lg:top-3 lg:left-3 lg:right-3 flex flex-wrap sm:flex-nowrap items-start justify-between gap-1.5 sm:gap-2 z-20 pointer-events-none">
        <div className="bg-slate-950/85 border border-slate-800/90 rounded-lg px-2.5 py-1.5 sm:px-3 sm:py-2 backdrop-blur-md min-w-[130px] flex-1 sm:flex-none sm:min-w-[205px] shadow-lg">
          <div className="flex items-center justify-between gap-2 text-[11px] sm:text-xs mb-1">
            <span className="font-semibold text-amber-300 tracking-wide shrink-0">
              FLOOR {hud.floorNumber}
            </span>
            <span className="font-mono text-slate-300 truncate">
              {hud.bossDefeated
                ? 'PORTAL OPEN'
                : hud.bossSpawned
                  ? 'BOSS ACTIVE'
                  : `${quotaPct}% (${hud.kills}/${hud.killQuota})`}
            </span>
          </div>
          <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-200 ${
                hud.bossDefeated ? 'bg-sky-400' : hud.bossSpawned ? 'bg-rose-500' : 'bg-amber-400'
              }`}
              style={{ width: `${hud.bossSpawned ? 100 : quotaPct}%` }}
            />
          </div>
          {hud.bossSpawned && !hud.bossDefeated && hud.bossName && (
            <div className="mt-1.5 pt-1 border-t border-slate-800">
              <div className="flex items-center justify-between text-[11px] text-rose-300 mb-0.5">
                <span className="flex items-center gap-1 font-medium truncate max-w-[140px]">
                  <Skull className="w-3 h-3 shrink-0" /> {hud.bossName}
                </span>
                <span className="font-mono">{bossPct}%</span>
              </div>
              <div className="h-1.5 w-full bg-rose-950 rounded-full overflow-hidden">
                <div
                  className="h-full bg-rose-500 transition-all duration-150"
                  style={{ width: `${bossPct}%` }}
                />
              </div>
            </div>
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
          <div className="bg-slate-950/85 border border-slate-800/90 rounded-lg px-2.5 py-1.5 sm:px-3 sm:py-2 backdrop-blur-md min-w-[160px] flex-1 sm:flex-none sm:min-w-[205px] shadow-lg">
            <div className="flex items-center justify-between text-[11px] sm:text-xs mb-1">
              <span className="text-slate-300 font-medium flex items-center gap-1.5">
                Hero HP
                {hud.heroBarrier > 0 && (
                  <span className="text-[10px] text-sky-300 bg-sky-500/20 px-1.5 py-0.5 rounded flex items-center gap-0.5">
                    <Shield className="w-2.5 h-2.5" /> +{hud.heroBarrier}
                  </span>
                )}
              </span>
              <span className="font-mono text-slate-200">
                {hud.heroHp} / {hud.heroMaxHp}
              </span>
            </div>
            <div className="h-2 w-full bg-slate-800 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-150 ${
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
                  className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-rose-950/90 border border-rose-500/60 text-rose-200 flex items-center gap-1"
                >
                  <Sparkles className="w-2.5 h-2.5 text-rose-400" />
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
