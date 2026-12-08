import React from 'react';
import { MAX_STREAK_STACKS } from '../engine/data';
import { getCertifiedClearRate, getOfflineClearHistory } from '../engine/simulation';
import { useGameStore } from '../store/gameStore';
import { LastDeathCard } from './LastDeathCard';

export const TelemetryAndLog: React.FC = () => {
  const stats = useGameStore((s) => s.stats);
  const gameState = useGameStore((s) => s.gameState);
  const streakPct = Math.min(MAX_STREAK_STACKS, gameState.streak) * 5;

  const clearHistory = getOfflineClearHistory(gameState);
  const certified = getCertifiedClearRate(clearHistory);

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-[#0d1018]">
      {/* Telemetry Strip */}
      <div className="grid grid-cols-3 gap-y-1 divide-x divide-slate-800 border-b border-slate-800/80 px-2 py-2">
        <div className="min-w-0 px-2">
          <div className="text-[10px] font-medium text-slate-400">Base DPS</div>
          <div className="text-xs font-semibold tabular-nums text-slate-300">
            {Math.round(stats.baseDps).toLocaleString()}
          </div>
          <div className="text-[10px] text-slate-500 font-mono">
            {stats.attackSpeed.toFixed(2)}/s · {Math.round(stats.critChance * 100)}% Crit
          </div>
        </div>

        <div className="min-w-0 px-2">
          <div className="text-[10px] font-medium text-slate-400">Effective HP</div>
          <div className="text-xs font-semibold tabular-nums text-slate-300">
            {stats.ehp.toLocaleString()}
          </div>
          <div className="text-[10px] text-slate-500 font-mono">
            DR {Math.round(stats.armorDR * 100)}% · Res {stats.resistance}%
          </div>
        </div>

        <div className="min-w-0 px-2">
          <div className="text-[10px] font-medium text-slate-400">Streak</div>
          <div className="text-xs font-semibold tabular-nums text-slate-300">+{streakPct}% Qty</div>
          <div className="text-[10px] text-slate-500 font-mono">
            {gameState.streak} clears (max +200%)
          </div>
        </div>

        <div className="col-span-3 flex flex-wrap items-center gap-x-3 gap-y-0.5 border-x-0 px-2 pt-1 text-[11px]">
          <span className="text-slate-400 flex items-center gap-1">
            Move{' '}
            <strong className="text-slate-300 tabular-nums">{stats.moveSpeed.toFixed(1)}u/s</strong>
          </span>
          <span className="text-slate-400 flex items-center gap-1">
            MF <strong className="text-slate-300 tabular-nums">+{stats.magicFind}%</strong>
          </span>
          <span className="text-slate-400">
            Certified:{' '}
            <strong className="text-slate-300 tabular-nums">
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
        {gameState.totalItemsLost > 0 && (
          <p className="text-amber-200">
            {gameState.totalItemsLost.toLocaleString()}{' '}
            {gameState.totalItemsLost === 1 ? 'item' : 'items'} lost to full bag
          </p>
        )}
        {gameState.lastDeath && <LastDeathCard recap={gameState.lastDeath} />}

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
