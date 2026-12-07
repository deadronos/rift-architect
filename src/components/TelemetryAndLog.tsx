import React from 'react';
import { Flame, Shield, Sparkles, Swords, Wind } from 'lucide-react';
import { MAX_STREAK_STACKS } from '../engine/data';
import { getCertifiedClearRate, getOfflineClearHistory } from '../engine/simulation';
import { useGameStore } from '../store/gameStore';

export const TelemetryAndLog: React.FC = () => {
  const stats = useGameStore((s) => s.stats);
  const gameState = useGameStore((s) => s.gameState);
  const streakPct = Math.min(MAX_STREAK_STACKS, gameState.streak) * 5;

  const clearHistory = getOfflineClearHistory(gameState);
  const certified = getCertifiedClearRate(clearHistory);

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-[#0d1018]">
      {/* Telemetry Strip */}
      <div className="grid grid-cols-3 gap-2 p-3 border-b border-slate-800/80">
        <div className="bg-slate-900/75 border border-slate-800/90 rounded-lg px-2.5 py-2">
          <div className="text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1">
            <Swords className="w-3 h-3 text-amber-400" /> Base DPS
          </div>
          <div className="text-sm font-mono font-semibold text-amber-300 mt-0.5">
            {Math.round(stats.baseDps).toLocaleString()}
          </div>
          <div className="text-[10px] text-slate-500 font-mono">
            {stats.attackSpeed.toFixed(2)}/s · {Math.round(stats.critChance * 100)}% Crit
          </div>
        </div>

        <div className="bg-slate-900/75 border border-slate-800/90 rounded-lg px-2.5 py-2">
          <div className="text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1">
            <Shield className="w-3 h-3 text-sky-400" /> Effective HP
          </div>
          <div className="text-sm font-mono font-semibold text-sky-300 mt-0.5">
            {stats.ehp.toLocaleString()}
          </div>
          <div className="text-[10px] text-slate-500 font-mono">
            DR {Math.round(stats.armorDR * 100)}% · Res {stats.resistance}%
          </div>
        </div>

        <div className="bg-slate-900/75 border border-slate-800/90 rounded-lg px-2.5 py-2">
          <div className="text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1">
            <Flame className="w-3 h-3 text-orange-400" /> Streak
          </div>
          <div className="text-sm font-mono font-semibold text-orange-300 mt-0.5">
            +{streakPct}% Qty
          </div>
          <div className="text-[10px] text-slate-500 font-mono">
            {gameState.streak} clears (max +200%)
          </div>
        </div>

        <div className="bg-slate-900/60 border border-slate-800/80 rounded-md px-2.5 py-1.5 flex flex-wrap gap-x-2 items-center justify-between col-span-3 text-[11px]">
          <span className="text-slate-400 flex items-center gap-1">
            <Wind className="w-3 h-3 text-emerald-400" /> Move{' '}
            <strong className="text-slate-200 font-mono">{stats.moveSpeed.toFixed(1)}u/s</strong>
          </span>
          <span className="text-slate-400 flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-purple-400" /> MF{' '}
            <strong className="text-purple-300 font-mono">+{stats.magicFind}%</strong>
          </span>
          <span className="text-slate-400">
            Certified:{' '}
            <strong className="text-slate-200 font-mono">
              {certified
                ? `${certified.floorsPerMin.toFixed(1)} floors/min · ${Math.round(certified.survivalRate * 100)}% survival`
                : `${clearHistory.length}/3 clears`}
            </strong>
          </span>
        </div>
      </div>

      {/* Death / Clear / Loot Log */}
      <div className="flex items-center justify-between px-3 py-1.5 bg-slate-950/60 border-b border-slate-800/70">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          Rift Telemetry Log
        </span>
        <span className="text-[10px] font-mono text-slate-500">
          Kills: {gameState.totalKills} · Deaths: {gameState.totalDeaths}
        </span>
      </div>
      <div className="flex-1 overflow-y-auto px-3 py-2 space-y-1 font-mono text-[11px]">
        {gameState.log.map((entry) => {
          const color =
            entry.kind === 'death'
              ? 'text-rose-400'
              : entry.kind === 'clear'
                ? 'text-emerald-400'
                : entry.kind === 'loot'
                  ? 'text-orange-300'
                  : entry.kind === 'boss'
                    ? 'text-amber-300'
                    : entry.kind === 'level'
                      ? 'text-sky-300'
                      : 'text-slate-400';
          return (
            <div key={entry.id} className={`${color} leading-snug`}>
              <span className="text-slate-600 mr-1.5">[{Math.floor(entry.tick / 10)}s]</span>
              {entry.message}
            </div>
          );
        })}
      </div>
    </div>
  );
};
