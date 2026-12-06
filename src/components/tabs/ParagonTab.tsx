import React, { useState } from 'react';
import { Crown, Lock, RotateCcw, Sparkles, Unlock } from 'lucide-react';
import {
  HERO_CLASSES,
  PARAGON_NODES,
  PRESTIGE_UNLOCK_FLOOR,
  RARITY_META,
} from '../../engine/data';
import { computeParagonYield, getParagonNodeCost } from '../../engine/stats';
import { HeroClassId } from '../../engine/types';
import { useGameStore } from '../../store/gameStore';

export const ParagonTab: React.FC = () => {
  const gameState = useGameStore((s) => s.gameState);
  const buyParagonNode = useGameStore((s) => s.buyParagonNode);
  const performPrestige = useGameStore((s) => s.performPrestige);
  const clearHeirloom = useGameStore((s) => s.clearHeirloom);

  const [selectedClass, setSelectedClass] = useState<HeroClassId>(gameState.heroClass);

  const canPrestige = gameState.maxFloorThisSeason >= PRESTIGE_UNLOCK_FLOOR;
  const paragonPreview = computeParagonYield(gameState.maxFloorThisSeason);

  return (
    <div className="h-full flex flex-col gap-4 overflow-y-auto pr-1">
      {/* Top Row: New Season Prestige + Heirloom Vault */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Prestige Panel */}
        <div className="xl:col-span-7 bg-gradient-to-br from-slate-900/90 to-indigo-950/40 border border-indigo-500/35 rounded-xl p-4 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-1">
              <h3 className="text-sm font-bold text-indigo-200 flex items-center gap-2">
                <Crown className="w-4 h-4 text-amber-400" /> New Season Prestige (Season {gameState.season})
              </h3>
              <span className="text-xs font-mono text-amber-300">
                Max Floor: {gameState.maxFloorThisSeason} / {PRESTIGE_UNLOCK_FLOOR}
              </span>
            </div>
            <p className="text-xs text-slate-400 mb-3">
              Unlocks after reaching Floor 50. Resets Hero level, floor, and inventory in exchange for
              permanent Paragon Points:{' '}
              <span className="font-mono text-indigo-300">⌊(MaxFloor − 40)^1.5⌋</span>.
            </p>

            {/* Next Season Hero Class Selector */}
            <div className="mb-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-400 mb-1.5">
                Select Hero Class for Next Season
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(Object.keys(HERO_CLASSES) as HeroClassId[]).map((cid) => {
                  const cls = HERO_CLASSES[cid];
                  const unlocked = !cls.unlockNode || (gameState.paragonRanks[cls.unlockNode] ?? 0) > 0;
                  return (
                    <button
                      key={cid}
                      disabled={!unlocked}
                      onClick={() => setSelectedClass(cid)}
                      className={`p-2 rounded-lg border text-left transition cursor-pointer ${
                        selectedClass === cid
                          ? 'border-amber-400 bg-amber-500/15'
                          : unlocked
                            ? 'border-slate-700 bg-slate-950/60 hover:border-slate-500'
                            : 'border-slate-800 bg-slate-950/30 opacity-45 cursor-not-allowed'
                      }`}
                    >
                      <div className="text-xs font-semibold text-slate-100 flex items-center justify-between">
                        {cls.name}
                        {!unlocked && <Lock className="w-3 h-3 text-slate-500" />}
                      </div>
                      <div className="text-[10px] text-slate-400 line-clamp-2 mt-0.5">
                        {cls.tagline}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <button
            onClick={() => performPrestige(selectedClass)}
            disabled={!canPrestige}
            className="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-bold text-xs flex items-center justify-center gap-2 transition cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            {canPrestige
              ? `Start Season ${gameState.season + 1} (+${paragonPreview} Paragon)`
              : `Reach Floor ${PRESTIGE_UNLOCK_FLOOR} to Unlock Prestige`}
          </button>
        </div>

        {/* Heirloom Vault */}
        <div className="xl:col-span-5 bg-slate-900/60 border border-orange-500/35 rounded-xl p-4 flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-bold text-orange-200 flex items-center gap-2 mb-1">
              <Lock className="w-4 h-4 text-orange-400" /> Heirloom Vault
            </h3>
            <p className="text-xs text-slate-400 mb-3">
              Lock 1 equipped item from the Gear tab. It carries over into the new season with its
              level requirement removed!
            </p>

            {gameState.heirloomItem ? (
              <div
                className={`rounded-lg border p-3 ${RARITY_META[gameState.heirloomItem.rarity].border} ${RARITY_META[gameState.heirloomItem.rarity].bg}`}
              >
                <div className={`text-xs font-bold ${RARITY_META[gameState.heirloomItem.rarity].color}`}>
                  ★ {gameState.heirloomItem.name}
                </div>
                <div className="text-[10px] text-slate-400 capitalize mb-1.5">
                  {gameState.heirloomItem.rarity} {gameState.heirloomItem.slot} · Req Lv 1
                </div>
                <div className="space-y-0.5 font-mono text-[11px] text-slate-200">
                  {gameState.heirloomItem.affixes.slice(0, 4).map((a, i) => (
                    <div key={i}>{a.label}</div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-slate-700 p-5 text-center text-xs text-slate-500">
                No Heirloom locked. Inspect any equipped item in the <strong>Gear & Build</strong>{' '}
                tab and click <strong>Lock as Heirloom</strong>.
              </div>
            )}
          </div>

          {gameState.heirloomItem && (
            <button
              onClick={clearHeirloom}
              className="mt-3 w-full py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs transition cursor-pointer"
            >
              Clear Heirloom Slot
            </button>
          )}
        </div>
      </div>

      {/* Permanent Paragon Passive Tree */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-400" /> Permanent Paragon Tree
          </h3>
          <div className="text-xs font-mono bg-amber-500/15 border border-amber-500/40 text-amber-300 px-3 py-1 rounded-full">
            Available Paragon: <strong>{gameState.paragonPoints}</strong>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
          {PARAGON_NODES.map((node) => {
            const rank = gameState.paragonRanks[node.id] ?? 0;
            const maxed = rank >= node.maxRank;
            const cost = getParagonNodeCost(node.id, rank);
            const canAfford = !maxed && gameState.paragonPoints >= cost;

            return (
              <div
                key={node.id}
                className={`rounded-xl border p-3 flex flex-col justify-between ${
                  maxed
                    ? 'border-emerald-500/50 bg-emerald-950/20'
                    : 'border-slate-800 bg-slate-950/70'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-xs font-semibold text-slate-100">{node.name}</span>
                    <span className="text-[10px] font-mono text-amber-300">
                      {rank}/{node.maxRank}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 mb-3 leading-snug">{node.description}</p>
                </div>

                <button
                  onClick={() => buyParagonNode(node.id)}
                  disabled={!canAfford}
                  className="w-full py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-800 disabled:text-slate-500 text-white font-semibold text-[11px] flex items-center justify-center gap-1 transition cursor-pointer"
                >
                  {maxed ? (
                    <>
                      <Unlock className="w-3 h-3 text-emerald-400" /> Maxed
                    </>
                  ) : (
                    `Upgrade (${cost} Paragon)`
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
