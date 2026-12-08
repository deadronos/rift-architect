import React from 'react';
import { ArrowDown, ArrowUp, Cpu, Plus, Trash2, Zap } from 'lucide-react';
import { GAMBIT_CONDITIONS, SKILLS } from '../../engine/data';
import { getFirstRunGuidanceSnapshot } from '../../engine/firstRunGuidance';
import { getMaxGambitSlots } from '../../engine/stats';
import { GambitConditionId, SkillId } from '../../engine/types';
import { useGameStore } from '../../store/gameStore';

export const GambitsTab: React.FC = () => {
  const gameState = useGameStore((s) => s.gameState);
  const hud = useGameStore((s) => s.hud);
  const addGambitSlot = useGameStore((s) => s.addGambitSlot);
  const updateGambit = useGameStore((s) => s.updateGambit);
  const moveGambit = useGameStore((s) => s.moveGambit);
  const removeGambit = useGameStore((s) => s.removeGambit);

  const maxSlots = getMaxGambitSlots(gameState);
  const guidance = getFirstRunGuidanceSnapshot(gameState, hud);

  return (
    <div className="h-full flex flex-col gap-4 overflow-y-auto pr-1">
      <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-4">
        <div className="flex items-center justify-between mb-1">
          <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <Cpu className="w-4 h-4 text-amber-400" /> Gambit AI Priority Queue
          </h3>
          <span className="text-xs font-mono text-amber-300 bg-amber-500/10 border border-amber-500/30 px-2.5 py-0.5 rounded-full">
            {gameState.gambits.length} / {maxSlots} Slots Unlocked
          </span>
        </div>
        <p className="text-xs text-slate-400 mb-4">
          Evaluated top-to-bottom on every 10 Hz tick. The first enabled skill whose condition is
          met and cooldown is ready executes automatically. Unlock up to 6 slots via the Paragon
          Tree.
        </p>

        <div className="space-y-2.5">
          {gameState.gambits.map((slot, index) => {
            const skill = SKILLS[slot.skillId];
            const recentlyFired = gameState.tick - slot.lastTriggeredTick <= 12;
            const isEditedRule = guidance.visible && guidance.editedGambit?.id === slot.id;
            const showSuggestedTip =
              guidance.step === 'inspect_gambit' &&
              slot.id === 'gambit_2' &&
              slot.skillId === 'whirlwind' &&
              slot.conditionId === 'enemies_melee_3';
            return (
              <div
                key={slot.id}
                className={`rounded-xl border p-3 transition ${
                  !slot.enabled
                    ? 'border-slate-800/70 bg-slate-950/40 opacity-55'
                    : recentlyFired
                      ? 'border-amber-400/80 bg-amber-950/20 shadow-md shadow-amber-500/10'
                      : 'border-slate-800 bg-slate-950/75'
                }`}
              >
                <div className="flex flex-wrap items-center gap-2.5">
                  {/* Priority index & reorder */}
                  <div className="flex items-center gap-1">
                    <span className="w-6 h-6 rounded-md bg-slate-900 border border-slate-700 text-xs font-mono font-bold text-amber-300 flex items-center justify-center">
                      {index + 1}
                    </span>
                    <div className="flex flex-col">
                      <button
                        onClick={() => moveGambit(slot.id, -1)}
                        disabled={index === 0}
                        className="text-slate-400 hover:text-slate-100 disabled:opacity-25 cursor-pointer"
                        title="Move Up"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => moveGambit(slot.id, 1)}
                        disabled={index === gameState.gambits.length - 1}
                        className="text-slate-400 hover:text-slate-100 disabled:opacity-25 cursor-pointer"
                        title="Move Down"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Enable Toggle */}
                  <input
                    type="checkbox"
                    checked={slot.enabled}
                    onChange={(e) => updateGambit(slot.id, { enabled: e.target.checked })}
                    className="w-4 h-4 accent-amber-400 cursor-pointer"
                  />

                  {/* Skill Gem Selector */}
                  <div className="flex-1 min-w-[140px]">
                    <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-0.5">
                      Skill Gem
                    </div>
                    <select
                      value={slot.skillId}
                      onChange={(e) =>
                        updateGambit(slot.id, { skillId: e.target.value as SkillId })
                      }
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 font-medium focus:outline-none focus:border-amber-400"
                    >
                      {(Object.keys(SKILLS) as SkillId[]).map((sid) => (
                        <option key={sid} value={sid}>
                          {SKILLS[sid].name} ({(SKILLS[sid].cooldownTicks / 10).toFixed(1)}s CD)
                        </option>
                      ))}
                    </select>
                  </div>

                  <span className="text-xs font-bold text-amber-400 px-1">IF</span>

                  {/* Condition Selector */}
                  <div className="flex-[1.4] min-w-[180px]">
                    <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-0.5">
                      Condition
                    </div>
                    <select
                      value={slot.conditionId}
                      onChange={(e) =>
                        updateGambit(slot.id, {
                          conditionId: e.target.value as GambitConditionId,
                        })
                      }
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-amber-400"
                    >
                      {(Object.keys(GAMBIT_CONDITIONS) as GambitConditionId[]).map((cid) => (
                        <option key={cid} value={cid}>
                          {GAMBIT_CONDITIONS[cid].label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Live status & Delete */}
                  <div className="flex items-center gap-2 ml-auto">
                    {isEditedRule && guidance.editedGambit && (
                      <span
                        className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                          guidance.editedGambit.firedSinceEdit
                            ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                            : 'border-sky-500/50 bg-sky-500/15 text-sky-300'
                        }`}
                      >
                        {guidance.editedGambit.firedSinceEdit
                          ? `Edited · Fired ${guidance.editedGambit.fireCount}×`
                          : 'Edited · Watching'}
                      </span>
                    )}
                    {recentlyFired && (
                      <span className="text-[10px] font-mono text-amber-300 flex items-center gap-0.5 animate-pulse">
                        <Zap className="w-3 h-3" /> FIRED
                      </span>
                    )}
                    <button
                      onClick={() => removeGambit(slot.id)}
                      disabled={gameState.gambits.length <= 1}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-950/40 disabled:opacity-25 transition cursor-pointer"
                      title="Remove Gambit Slot"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="mt-2 pl-9 text-[11px] text-slate-400">{skill.description}</div>
                {showSuggestedTip && (
                  <div className="mt-1 pl-9 text-[11px] text-amber-300/90">
                    Tip: Set Condition to &ldquo;≥ 1 enemy in melee range&rdquo; so Whirlwind also
                    triggers against bosses.
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {gameState.gambits.length < maxSlots && (
          <button
            onClick={addGambitSlot}
            className="mt-3 w-full py-2.5 rounded-xl border border-dashed border-amber-500/50 hover:border-amber-400 hover:bg-amber-500/10 text-amber-300 text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Add Gambit Slot ({gameState.gambits.length}/{maxSlots})
          </button>
        )}
      </div>
    </div>
  );
};
