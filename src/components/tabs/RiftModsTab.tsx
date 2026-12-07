import React from 'react';
import { AlertTriangle, Flame, Skull, Sparkles } from 'lucide-react';
import { MAX_STREAK_STACKS, RIFT_MODIFIERS } from '../../engine/data';
import { getRiftModMultipliers } from '../../engine/stats';
import { RiftModifierId } from '../../engine/types';
import { useGameStore } from '../../store/gameStore';
import { FloorModeControls } from '../FloorModeControls';

export const RiftModsTab: React.FC = () => {
  const gameState = useGameStore((s) => s.gameState);
  const activateRiftMod = useGameStore((s) => s.activateRiftMod);

  const streakPct = Math.min(MAX_STREAK_STACKS, gameState.streak) * 5;
  const agg = getRiftModMultipliers(gameState.activeRiftMods);

  return (
    <div className="h-full flex flex-col gap-4 overflow-y-auto pr-1">
      <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-3.5">
        <FloorModeControls />
        <p className="mt-2 text-[11px] text-slate-400">
          Changing floors starts a new encounter. Queued mods start after you clear a floor and
          enter its portal, including when you repeat a Farm floor.
        </p>
      </div>
      {/* Streak & Risk Summary */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-semibold uppercase tracking-wider text-orange-300 flex items-center gap-1.5">
              <Flame className="w-4 h-4 text-orange-400" /> Streak Multiplier
            </span>
            <span className="text-sm font-mono font-bold text-orange-300">
              +{streakPct}% Drop Qty
            </span>
          </div>
          <div className="h-2 w-full bg-slate-800 rounded-full overflow-hidden mb-2">
            <div
              className="h-full bg-gradient-to-r from-amber-500 to-orange-500 transition-all"
              style={{ width: `${(streakPct / 200) * 100}%` }}
            />
          </div>
          <p className="text-[11px] text-slate-400">
            Every consecutive deathless floor clear adds <strong>+5% Drop Quantity</strong> (capped
            at +200%).
          </p>
        </div>

        <div className="bg-rose-950/25 border border-rose-500/35 rounded-xl p-4 flex flex-col justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold text-rose-300 mb-1">
            <AlertTriangle className="w-4 h-4 text-rose-400" /> Death Penalty Warning
          </div>
          <p className="text-[11px] text-rose-200/80 leading-relaxed">
            If the Hero dies, they respawn at the start of the current floor, your{' '}
            <strong>Streak resets to 0%</strong>, and{' '}
            <strong>active and queued Rift Mods are lost without a shard refund</strong>.
          </p>
        </div>
      </div>

      {/* Combined Active Loop Multipliers */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
        <span className="text-slate-400 font-semibold uppercase tracking-wider text-[11px]">
          Active Modifier Effects
        </span>
        <div className="flex flex-wrap gap-3 font-mono text-[11px]">
          <span className="text-rose-300">Enemy Dmg ×{agg.enemyDamageMult.toFixed(2)}</span>
          <span className="text-rose-300">Enemy HP ×{agg.enemyHpMult.toFixed(2)}</span>
          <span className="text-rose-300">Enemy Speed ×{agg.enemySpeedMult.toFixed(2)}</span>
          <span className="text-rose-300">Pack Size and Quota ×{agg.packSizeMult.toFixed(2)}</span>
          <span className="text-rose-300">Hero Max HP ×{agg.heroMaxHpMult.toFixed(2)}</span>
          <span className="text-emerald-300">Shards ×{agg.shardDropMult.toFixed(2)}</span>
          <span className="text-sky-300">XP ×{agg.xpMult.toFixed(2)}</span>
          <span className="text-orange-300">Unique Wt ×{agg.uniqueWeightMult.toFixed(2)}</span>
          <span className="text-orange-300">
            Item Quantity +{Math.round(agg.dropQtyBonus * 100)}%
          </span>
          <span className="text-orange-300">Magic Find +{agg.magicFindBonus}</span>
        </div>
      </div>

      {/* Stackable Modifiers Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {(Object.keys(RIFT_MODIFIERS) as RiftModifierId[]).map((id) => {
          const mod = RIFT_MODIFIERS[id];
          const active = gameState.activeRiftMods.includes(id);
          const queued = gameState.queuedRiftMods.includes(id);
          const canAfford = gameState.riftShards >= mod.cost;
          return (
            <div
              key={id}
              className={`rounded-xl border p-4 flex flex-col justify-between transition ${
                active
                  ? 'border-amber-400/80 bg-amber-950/20 shadow-lg shadow-amber-500/5'
                  : 'border-slate-800 bg-slate-900/60'
              }`}
            >
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h4 className="text-sm font-semibold text-slate-100 flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-purple-400" /> {mod.name}
                  </h4>
                  {active ? (
                    <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40">
                      ACTIVE
                    </span>
                  ) : queued ? (
                    <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-300 border border-purple-500/40">
                      QUEUED
                    </span>
                  ) : (
                    <span className="text-xs font-mono text-purple-300">
                      {mod.cost} Rift Shards
                    </span>
                  )}
                </div>
                <div className="space-y-1 text-xs mb-3">
                  <div className="text-rose-300 flex items-center gap-1.5">
                    <Skull className="w-3.5 h-3.5 shrink-0" /> Risk: {mod.riskText}
                  </div>
                  <div className="text-emerald-300 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 shrink-0" /> Reward: {mod.rewardText}
                  </div>
                </div>
              </div>

              <button
                onClick={() => activateRiftMod(id)}
                disabled={active || queued || !canAfford}
                className="w-full py-2 rounded-lg bg-purple-600 hover:bg-purple-500 disabled:bg-slate-800 disabled:text-slate-500 text-white font-semibold text-xs transition cursor-pointer"
              >
                {active
                  ? 'Active'
                  : queued
                    ? 'Queued Until Next Portal Clear'
                    : `Queue Modifier (${mod.cost} Shards)`}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};
