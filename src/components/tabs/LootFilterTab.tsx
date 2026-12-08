import React, { useLayoutEffect, useRef } from 'react';
import { Filter, Lock, Plus, ShieldAlert, Sliders, Trash2, Unlock } from 'lucide-react';
import {
  EQUIPMENT_SLOTS,
  LOOT_FILTER_UNLOCK_COSTS,
  MAX_AUTO_EQUIP_WEIGHT,
  RARITY_META,
  STAT_META,
} from '../../engine/data';
import { getMaxFilterRules } from '../../engine/stats';
import { AutoEquipWeights, EquipmentSlot, StatKey } from '../../engine/types';
import { useGameStore } from '../../store/gameStore';
import { AutoSalvageGuidance } from './AutoSalvageGuidance';
import { LootDryRun } from './LootDryRun';

const STAT_KEYS = Object.keys(STAT_META) as StatKey[];

interface FilterNumberInputProps {
  value: number;
  onValueChange: (value: number) => void;
  className: string;
  label?: string;
  min?: number;
  max?: number;
  step?: string;
}

function FilterNumberInput({
  value,
  onValueChange,
  className,
  label,
  min,
  max,
  step,
}: FilterNumberInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    const input = inputRef.current;
    // Worker checkpoints can lag behind typing. Preserve the browser's draft while focused.
    if (input && input !== input.ownerDocument.activeElement) input.value = String(value);
  }, [value]);

  return (
    <input
      ref={inputRef}
      type="number"
      aria-label={label}
      defaultValue={value}
      min={min}
      max={max}
      step={step}
      className={className}
      onChange={({ currentTarget }) => {
        if (Number.isFinite(currentTarget.valueAsNumber))
          onValueChange(currentTarget.valueAsNumber);
      }}
      onBlur={({ currentTarget }) => {
        const draft = currentTarget.valueAsNumber;
        const normalized = Number.isFinite(draft)
          ? Math.min(max ?? Infinity, Math.max(min ?? -Infinity, draft))
          : value;
        currentTarget.value = String(normalized);
      }}
    />
  );
}

export const LootFilterTab: React.FC = () => {
  const gameState = useGameStore((s) => s.gameState);
  const unlockFilterTier = useGameStore((s) => s.unlockFilterTier);
  const toggleAutoSalvageRarity = useGameStore((s) => s.toggleAutoSalvageRarity);
  const addTier2Rule = useGameStore((s) => s.addTier2Rule);
  const updateTier2Rule = useGameStore((s) => s.updateTier2Rule);
  const removeTier2Rule = useGameStore((s) => s.removeTier2Rule);
  const toggleTier3AutoEquip = useGameStore((s) => s.toggleTier3AutoEquip);
  const updateFilterWeight = useGameStore((s) => s.updateFilterWeight);

  const lf = gameState.lootFilter;
  const maxRules = getMaxFilterRules(gameState);

  return (
    <div className="h-full flex flex-col gap-4 overflow-y-auto pr-1">
      <LootDryRun state={gameState} />
      {/* Tier 1: Auto-Salvage by Rarity */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-4">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <Filter className="w-4 h-4 text-sky-400" /> Tier 1 — Auto-Salvage by Rarity
          </h3>
          {lf.tier1Unlocked ? (
            <span className="text-[11px] text-emerald-400 font-medium flex items-center gap-1">
              <Unlock className="w-3.5 h-3.5" /> Unlocked
            </span>
          ) : (
            <button
              onClick={() => unlockFilterTier(1)}
              disabled={gameState.salvageShards < LOOT_FILTER_UNLOCK_COSTS.tier1}
              className="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-xs flex items-center gap-1.5 transition cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" /> Unlock ({LOOT_FILTER_UNLOCK_COSTS.tier1} Salvage
              Shards)
            </button>
          )}
        </div>
        <p className="text-xs text-slate-400 mb-3">
          Automatically salvage dropped gear of selected rarities into Salvage Shards before it
          clogs your 30-slot inventory. Unique items are never auto-salvaged.
        </p>

        <div
          className={`grid grid-cols-2 sm:grid-cols-4 gap-2 ${!lf.tier1Unlocked ? 'opacity-40 pointer-events-none' : ''}`}
        >
          {(['common', 'magic', 'rare', 'epic'] as const).map((rarity) => {
            const active = lf.autoSalvageRarities[rarity];
            const meta = RARITY_META[rarity];
            return (
              <button
                key={rarity}
                onClick={() => toggleAutoSalvageRarity(rarity)}
                className={`rounded-lg border p-2.5 text-left transition cursor-pointer ${
                  active
                    ? 'border-rose-500/70 bg-rose-950/35'
                    : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                }`}
              >
                <div className={`text-xs font-semibold ${meta.color}`}>{meta.label}</div>
                <div className="text-[10px] mt-1 font-mono text-slate-400">
                  {active ? 'AUTO-SALVAGE' : 'KEEP'}
                </div>
              </button>
            );
          })}
        </div>

        <AutoSalvageGuidance variant="panel" />
      </div>

      {/* Tier 2: Stat-Based Exceptions */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-4">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <Sliders className="w-4 h-4 text-amber-400" /> Tier 2 — Stat-Based Keep Exceptions
          </h3>
          {lf.tier2Unlocked ? (
            <span className="text-[11px] font-mono text-amber-300">
              {lf.tier2Rules.length} / {maxRules} Rules
            </span>
          ) : (
            <button
              onClick={() => unlockFilterTier(2)}
              disabled={
                !lf.tier1Unlocked || gameState.salvageShards < LOOT_FILTER_UNLOCK_COSTS.tier2
              }
              className="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-xs flex items-center gap-1.5 transition cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" /> Unlock ({LOOT_FILTER_UNLOCK_COSTS.tier2} Salvage
              Shards)
            </button>
          )}
        </div>
        <p className="text-xs text-slate-400 mb-3">
          Override Tier 1 auto-salvage when an item rolls desirable stats, unless Tier 3 already
          equips it (e.g.,{' '}
          <span className="text-slate-200">
            Keep Rare+ IF Attack Speed ≥ 12% AND Crit Chance ≥ 5%
          </span>
          ).
        </p>

        <div className={`space-y-2.5 ${!lf.tier2Unlocked ? 'opacity-40 pointer-events-none' : ''}`}>
          {lf.tier2Rules.map((rule, index) => (
            <div
              key={rule.id}
              className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 flex flex-wrap items-center gap-2 text-xs"
            >
              <span className="text-emerald-400 font-semibold">Rule {index + 1} · KEEP</span>
              <select
                aria-label={`Rule ${index + 1} minimum rarity`}
                value={rule.minRarity}
                onChange={(e) =>
                  updateTier2Rule(rule.id, {
                    minRarity: e.target.value as 'magic' | 'rare' | 'epic',
                  })
                }
                className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-200"
              >
                <option value="magic">Magic+</option>
                <option value="rare">Rare+</option>
                <option value="epic">Epic+</option>
              </select>
              <select
                aria-label={`Rule ${index + 1} equipment slot`}
                value={rule.slot ?? ''}
                onChange={(e) =>
                  updateTier2Rule(rule.id, {
                    slot: (e.target.value || null) as EquipmentSlot | null,
                  })
                }
                className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-200"
              >
                <option value="">Any Slot</option>
                {EQUIPMENT_SLOTS.map(({ id, label }) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
              <span className="text-amber-400 font-semibold">IF</span>
              <select
                aria-label={`Rule ${index + 1} first stat`}
                value={rule.stat1}
                onChange={(e) => updateTier2Rule(rule.id, { stat1: e.target.value as StatKey })}
                className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-200"
              >
                {STAT_KEYS.map((sk) => (
                  <option key={sk} value={sk}>
                    {STAT_META[sk].label}
                  </option>
                ))}
              </select>
              <span className="text-slate-400">≥</span>
              <FilterNumberInput
                label={`Rule ${index + 1} first threshold`}
                value={rule.minVal1}
                onValueChange={(minVal1) => updateTier2Rule(rule.id, { minVal1 })}
                className="w-16 bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-slate-100"
              />

              <label className="flex items-center gap-1 text-slate-400 cursor-pointer ml-1">
                <input
                  type="checkbox"
                  checked={rule.useSecondStat}
                  onChange={(e) => updateTier2Rule(rule.id, { useSecondStat: e.target.checked })}
                  className="accent-amber-400"
                />
                Second stat
              </label>

              {rule.useSecondStat && (
                <>
                  <select
                    aria-label={`Rule ${index + 1} stat operator`}
                    value={rule.operator ?? 'and'}
                    onChange={(e) =>
                      updateTier2Rule(rule.id, { operator: e.target.value === 'or' ? 'or' : 'and' })
                    }
                    className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-200"
                  >
                    <option value="and">AND</option>
                    <option value="or">OR</option>
                  </select>
                  <select
                    aria-label={`Rule ${index + 1} second stat`}
                    value={rule.stat2}
                    onChange={(e) => updateTier2Rule(rule.id, { stat2: e.target.value as StatKey })}
                    className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-200"
                  >
                    {STAT_KEYS.map((sk) => (
                      <option key={sk} value={sk}>
                        {STAT_META[sk].label}
                      </option>
                    ))}
                  </select>
                  <span className="text-slate-400">≥</span>
                  <FilterNumberInput
                    label={`Rule ${index + 1} second threshold`}
                    value={rule.minVal2}
                    onValueChange={(minVal2) => updateTier2Rule(rule.id, { minVal2 })}
                    className="w-16 bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-slate-100"
                  />
                </>
              )}

              <button
                onClick={() => removeTier2Rule(rule.id)}
                className="ml-auto p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                title="Delete Rule"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}

          {lf.tier2Rules.length < maxRules && (
            <button
              onClick={addTier2Rule}
              className="w-full py-2 rounded-lg border border-dashed border-slate-700 hover:border-amber-400 text-xs text-slate-300 hover:text-amber-300 flex items-center justify-center gap-1 transition cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Keep Exception Rule
            </button>
          )}
        </div>
      </div>

      {/* Tier 3: Weighted Auto-Equip Scoring */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-4">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-sm font-semibold text-slate-100">
            Tier 3 — Weighted Auto-Equip Scoring
          </h3>
          {lf.tier3Unlocked ? (
            <label className="flex items-center gap-2 text-xs font-medium text-emerald-300 cursor-pointer">
              <input
                type="checkbox"
                checked={lf.tier3AutoEquipEnabled}
                onChange={toggleTier3AutoEquip}
                className="w-4 h-4 accent-emerald-400"
              />
              Auto-Equip Enabled
            </label>
          ) : (
            <button
              onClick={() => unlockFilterTier(3)}
              disabled={
                !lf.tier2Unlocked || gameState.salvageShards < LOOT_FILTER_UNLOCK_COSTS.tier3
              }
              className="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-xs flex items-center gap-1.5 transition cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" /> Unlock ({LOOT_FILTER_UNLOCK_COSTS.tier3} Salvage
              Shards)
            </button>
          )}
        </div>

        <div className="text-[11px] text-orange-300/90 bg-orange-950/30 border border-orange-500/30 rounded-lg px-3 py-2 mb-3 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-orange-400 shrink-0" />
          <span>
            Unique items and locked Heirlooms are <strong>never</strong> auto-equipped or
            auto-replaced, preserving manual build-crafting decisions.
          </span>
        </div>

        <div
          className={`grid grid-cols-2 sm:grid-cols-5 gap-2.5 ${!lf.tier3Unlocked ? 'opacity-40 pointer-events-none' : ''}`}
        >
          {(Object.keys(lf.weights) as (keyof AutoEquipWeights)[]).map((stat) => (
            <div
              key={stat}
              className="bg-slate-950/70 border border-slate-800 rounded-lg p-2 flex flex-col gap-1"
            >
              <span className="text-[10px] uppercase tracking-wider text-slate-400">
                {STAT_META[stat].short} Weight
              </span>
              <FilterNumberInput
                step="0.25"
                min={0}
                max={MAX_AUTO_EQUIP_WEIGHT}
                value={lf.weights[stat]}
                onValueChange={(value) => updateFilterWeight(stat, value)}
                className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs font-mono text-amber-300"
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
