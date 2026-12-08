import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, ChevronDown, ChevronUp, Eye, Filter, Lock, ShieldCheck, X } from 'lucide-react';
import {
  AUTO_SALVAGE_RARITIES,
  getAutoSalvageGuidanceContext,
  previewAutoSalvageRules,
  type AutoSalvageRarities,
  type AutoSalvageRarity,
} from '../../engine/autoSalvageGuidance';
import { RARITY_META } from '../../engine/data';
import { useGameStore } from '../../store/gameStore';

interface AutoSalvageGuidanceProps {
  variant: 'prompt' | 'panel';
  onOpenLootFilter?: () => void;
}

function raritiesMatch(a: AutoSalvageRarities, b: AutoSalvageRarities): boolean {
  return AUTO_SALVAGE_RARITIES.every((rarity) => a[rarity] === b[rarity]);
}

function getKeepBadgeLabel(reason?: 'unique' | 'heirloom' | 'tier2_rule' | 'tier3_equip'): string {
  switch (reason) {
    case 'unique':
      return 'Unique Protected';
    case 'heirloom':
      return 'Heirloom Protected';
    case 'tier2_rule':
      return 'Tier 2 Rule';
    case 'tier3_equip':
      return 'Auto-Equip';
    default:
      return 'Keep';
  }
}

export const AutoSalvageGuidance: React.FC<AutoSalvageGuidanceProps> = ({
  variant,
  onOpenLootFilter,
}) => {
  const gameState = useGameStore((s) => s.gameState);
  const saveOwnership = useGameStore((s) => s.saveOwnership);
  const dismissAutoSalvageGuidance = useGameStore((s) => s.dismissAutoSalvageGuidance);
  const applyAutoSalvageRules = useGameStore((s) => s.applyAutoSalvageRules);

  const context = getAutoSalvageGuidanceContext(gameState);
  const activeRarities = gameState.lootFilter.autoSalvageRarities;

  const [draftRarities, setDraftRarities] = useState<AutoSalvageRarities>(() => ({
    ...activeRarities,
  }));
  const [expanded, setExpanded] = useState(variant === 'panel' && !context.tier1Unlocked);
  const [localDismissed, setLocalDismissed] = useState(false);
  const prevTickRef = useRef(gameState.tick);
  const prevDismissedRef = useRef(gameState.autoSalvageGuidanceDismissed);

  useEffect(() => {
    const resetOrOlderSave =
      gameState.tick < prevTickRef.current ||
      (gameState.tick === 0 && !gameState.autoSalvageGuidanceDismissed) ||
      (prevDismissedRef.current && !gameState.autoSalvageGuidanceDismissed);
    prevTickRef.current = gameState.tick;
    prevDismissedRef.current = gameState.autoSalvageGuidanceDismissed;
    if (resetOrOlderSave) {
      setLocalDismissed(false);
      setDraftRarities({ ...activeRarities });
    }
  }, [gameState.tick, gameState.autoSalvageGuidanceDismissed, activeRarities]);

  useEffect(() => {
    if (context.tier1Unlocked) {
      setDraftRarities({ ...activeRarities });
    }
  }, [
    context.tier1Unlocked,
    activeRarities.common,
    activeRarities.magic,
    activeRarities.rare,
    activeRarities.epic,
  ]);

  const isDismissed = localDismissed || context.dismissed;

  if (variant === 'prompt' && (!context.shouldPrompt || isDismissed)) {
    return null;
  }

  const canWrite = saveOwnership.canWrite;
  const preview = previewAutoSalvageRules(gameState, draftRarities);
  const draftChanged = !raritiesMatch(draftRarities, activeRarities);

  function toggleDraftRarity(rarity: AutoSalvageRarity) {
    setDraftRarities((prev) => ({
      ...prev,
      [rarity]: !prev[rarity],
    }));
  }

  function handleDismiss() {
    setLocalDismissed(true);
    dismissAutoSalvageGuidance();
  }

  function handleApply() {
    if (!canWrite) return;
    if (!context.tier1Unlocked) {
      if (!context.canAffordUnlock) return;
      applyAutoSalvageRules(draftRarities, true);
      setLocalDismissed(true);
    } else {
      applyAutoSalvageRules(draftRarities, false);
    }
  }

  const promptTitle =
    context.reason === 'both'
      ? `Bag Pressure (${context.bagCount}/${context.bagCapacity}) & Auto-Salvage Ready`
      : context.reason === 'bag_pressure'
        ? context.overflowCount > 0
          ? `Bag Full & Unique Overflow Active (${context.overflowCount}/${context.overflowCapacity})`
          : `Bag Filling Up (${context.bagCount}/${context.bagCapacity} slots)`
        : `Tier 1 Auto-Salvage Ready (${context.tier1Cost} Shards)`;

  const promptSummary =
    context.reason === 'bag_pressure' && !context.canAffordUnlock
      ? `Unlock Tier 1 Auto-Salvage for ${context.tier1Cost} Salvage Shards so low-rarity drops convert into Shards instead of filling your bag (need ${context.shardsNeeded} more${context.potentialBagSalvageShards > 0 ? `; ${context.potentialBagSalvageShards} available from non-Unique bag gear` : ''}).`
      : `Preview which rarities and items Tier 1 Auto-Salvage will salvage into Shards vs keep before enabling it.`;

  if (variant === 'panel' && !expanded) {
    return (
      <div className="mt-3 pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
        <div className="text-[11px] text-orange-300/90 flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-orange-400 shrink-0" />
          <span>
            Uniques are never auto-salvaged; up to {context.overflowCapacity} queue in Unique Claim
            Overflow if your bag is full.
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            setDraftRarities({ ...activeRarities });
            setExpanded(true);
          }}
          className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-medium text-sky-300 flex items-center gap-1.5 transition cursor-pointer"
        >
          <Eye className="w-3.5 h-3.5" /> Preview Rule Impact
        </button>
      </div>
    );
  }

  const renderPreviewBody = () => (
    <div className="space-y-3 pt-2 border-t border-slate-800/80">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
          <span className="text-[11px] font-semibold text-slate-200">
            Preview Rule Selection (toggle rarities before enabling)
          </span>
          <span className="text-[10px] text-slate-400">
            Applies to future drops; current bag gear is not auto-salvaged on unlock.
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {preview.rarityRows.map((row) => {
            const meta = RARITY_META[row.rarity];
            const isUnique = row.rarity === 'unique';
            const isSalvage = row.action === 'salvage';
            if (isUnique) {
              return (
                <div
                  key={row.rarity}
                  className="rounded-lg border border-orange-500/50 bg-orange-950/30 p-2 text-left"
                >
                  <div className={`text-xs font-semibold ${meta.color}`}>{row.label}</div>
                  <div className="text-[10px] mt-0.5 font-mono text-orange-300">
                    ALWAYS KEPT
                  </div>
                  <div className="text-[10px] mt-1 text-slate-400">
                    {row.bagCount} in bag
                    {context.overflowCount > 0 ? ` · ${context.overflowCount} overflow` : ''}
                  </div>
                </div>
              );
            }

            return (
              <button
                key={row.rarity}
                type="button"
                aria-pressed={isSalvage}
                aria-label={`${row.label} preview rule: ${isSalvage ? 'Auto-Salvage' : 'Keep'}`}
                onClick={() => toggleDraftRarity(row.rarity as AutoSalvageRarity)}
                className={`rounded-lg border p-2 text-left transition cursor-pointer ${
                  isSalvage
                    ? 'border-rose-500/70 bg-rose-950/35'
                    : 'border-slate-800 bg-slate-950/70 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className={`text-xs font-semibold ${meta.color}`}>{row.label}</span>
                  <span className="text-[10px] font-mono text-slate-400">
                    {row.baseSalvageValue}+
                  </span>
                </div>
                <div
                  className={`text-[10px] mt-0.5 font-mono ${
                    isSalvage ? 'text-rose-300' : 'text-emerald-300'
                  }`}
                >
                  {isSalvage ? 'AUTO-SALVAGE' : 'KEEP'}
                </div>
                <div className="text-[10px] mt-1 text-slate-400">
                  {row.bagCount} in bag
                  {row.bagCount > 0 && isSalvage
                    ? ` (${row.bagSalvageCount} salv · +${row.bagSalvageShards})`
                    : ''}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Bag Simulation Breakdown */}
      <div className="rounded-lg border border-slate-800 bg-slate-950/75 p-2.5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          {preview.totalBagItems === 0 ? (
            <span className="text-slate-400">
              Your bag is empty — toggle rarities above to preview what future drops will do.
            </span>
          ) : (
            <span className="text-slate-300">
              On your{' '}
              <strong className="text-slate-100">{preview.totalBagItems} bag items</strong>:{' '}
              <strong className="text-rose-300">{preview.salvageCount} would auto-salvage</strong>{' '}
              (<strong className="text-emerald-300">+{preview.estimatedShards} Shards</strong>) ·{' '}
              <strong className="text-sky-300">{preview.keptCount} would be kept</strong>
              {preview.protectedUniqueCount > 0 && (
                <>
                  {' '}
                  ·{' '}
                  <strong className="text-orange-300">
                    {preview.protectedUniqueCount} Unique protected
                  </strong>
                </>
              )}
              .
            </span>
          )}
        </div>

        {preview.totalBagItems > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
            <div className="rounded border border-slate-800/80 bg-slate-900/60 p-2">
              <div className="font-semibold text-rose-300 mb-1">
                Would Auto-Salvage ({preview.salvageCount})
              </div>
              {preview.salvagedItems.length === 0 ? (
                <div className="text-slate-500">No current bag items match auto-salvage.</div>
              ) : (
                <ul className="space-y-1 max-h-28 overflow-y-auto pr-1">
                  {preview.salvagedItems.map(({ item, salvageValue }) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-2 text-slate-300"
                    >
                      <span className={`truncate ${RARITY_META[item.rarity].color}`}>
                        {item.name}
                      </span>
                      <span className="shrink-0 font-mono text-emerald-300">
                        +{salvageValue}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded border border-slate-800/80 bg-slate-900/60 p-2">
              <div className="font-semibold text-emerald-300 mb-1">
                Would Keep ({preview.keptCount})
              </div>
              {preview.keptItems.length === 0 ? (
                <div className="text-slate-500">No current bag items would be kept.</div>
              ) : (
                <ul className="space-y-1 max-h-28 overflow-y-auto pr-1">
                  {preview.keptItems.map(({ item, protectedReason }) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-2 text-slate-300"
                    >
                      <span className={`truncate ${RARITY_META[item.rarity].color}`}>
                        {item.isHeirloom && '★ '}
                        {item.name}
                      </span>
                      <span
                        className={`shrink-0 text-[10px] font-mono ${
                          protectedReason === 'unique'
                            ? 'text-orange-300'
                            : protectedReason === 'tier2_rule'
                              ? 'text-amber-300'
                              : 'text-slate-400'
                        }`}
                      >
                        {getKeepBadgeLabel(protectedReason)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Unique Protection (#26) Explainer */}
      <div className="text-[11px] text-orange-200/90 bg-orange-950/30 border border-orange-500/35 rounded-lg px-3 py-2 flex items-start gap-2">
        <ShieldCheck className="w-4 h-4 text-orange-400 shrink-0 mt-0.5" />
        <span>
          <strong>Unique Protection:</strong> Unique drops are <strong>never</strong> auto-salvaged
          or auto-replaced. Even when your 30-slot bag is full, up to{' '}
          <strong>{context.overflowCapacity} Uniques</strong> queue safely in{' '}
          <strong>Unique Claim Overflow</strong> until you free space
          {context.overflowCount > 0
            ? ` (${context.overflowCount}/${context.overflowCapacity} currently queued)`
            : ''}
          .
        </span>
      </div>

      {/* Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {!context.tier1Unlocked ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!canWrite || !context.canAffordUnlock}
              onClick={handleApply}
              className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-xs flex items-center gap-1.5 transition cursor-pointer disabled:cursor-not-allowed"
            >
              <Lock className="w-3.5 h-3.5" /> Unlock Tier 1 &amp; Apply ({context.tier1Cost}{' '}
              Shards)
            </button>
            {!context.canAffordUnlock && (
              <span className="text-[11px] text-slate-400">
                Need {context.shardsNeeded} more Salvage Shards
                {context.potentialBagSalvageShards > 0
                  ? ` (${context.potentialBagSalvageShards} available in bag)`
                  : ''}
                .
              </span>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!canWrite || !draftChanged}
              onClick={handleApply}
              className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-xs transition cursor-pointer disabled:cursor-not-allowed"
            >
              Apply Previewed Rules
            </button>
            {draftChanged && (
              <button
                type="button"
                onClick={() => setDraftRarities({ ...activeRarities })}
                className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs transition cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
        )}

        {variant === 'panel' && (
          <button
            type="button"
            onClick={() => {
              setExpanded(false);
              if (!context.tier1Unlocked && !isDismissed) handleDismiss();
            }}
            className="text-xs text-slate-400 hover:text-slate-200 px-2 py-1 cursor-pointer"
          >
            {!context.tier1Unlocked ? 'Dismiss Guidance' : 'Hide Preview'}
          </button>
        )}
      </div>
    </div>
  );

  if (variant === 'panel') {
    return (
      <section
        aria-label="Auto-Salvage Rule Preview"
        className="mt-3 rounded-xl border border-sky-500/35 bg-slate-950/60 p-3 space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-sky-200">
            <Eye className="w-4 h-4 text-sky-400 shrink-0" />
            <span>
              {context.tier1Unlocked
                ? 'Rule Impact Preview'
                : 'First-Time Guide: Preview Auto-Salvage Before Unlocking'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setExpanded(false)}
            aria-label="Collapse rule preview"
            className="text-slate-400 hover:text-slate-200 p-1 rounded cursor-pointer"
          >
            <ChevronUp className="w-4 h-4" />
          </button>
        </div>
        {renderPreviewBody()}
      </section>
    );
  }

  return (
    <section
      aria-label="Auto-Salvage Guidance"
      className="bg-sky-950/25 border border-sky-500/45 rounded-xl p-3.5 space-y-2.5"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          <Filter className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <h3 className="text-xs font-semibold text-sky-100">{promptTitle}</h3>
            <p className="text-[11px] text-slate-300 mt-0.5 leading-relaxed">{promptSummary}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss auto-salvage guidance"
          className="text-slate-400 hover:text-slate-100 p-1 rounded shrink-0 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {!expanded && (
        <div className="text-[11px] text-orange-200/90 flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-orange-400 shrink-0" />
          <span>
            Uniques are always protected (never auto-salvaged; up to {context.overflowCapacity}{' '}
            queue in Unique Claim Overflow if bag is full).
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
          className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-medium text-sky-200 flex items-center gap-1 transition cursor-pointer"
        >
          <Eye className="w-3.5 h-3.5" />
          {expanded ? 'Hide Preview' : 'Preview Rules'}
          {expanded ? (
            <ChevronUp className="w-3.5 h-3.5" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5" />
          )}
        </button>

        {!expanded && context.canAffordUnlock && (
          <button
            type="button"
            disabled={!canWrite}
            onClick={handleApply}
            className="px-2.5 py-1 rounded-md bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-[11px] flex items-center gap-1 transition cursor-pointer"
          >
            <Lock className="w-3 h-3" /> Unlock Tier 1 ({context.tier1Cost} Shards)
          </button>
        )}

        {onOpenLootFilter && (
          <button
            type="button"
            onClick={onOpenLootFilter}
            className="px-2.5 py-1 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] text-slate-300 flex items-center gap-1 transition cursor-pointer"
          >
            Open Loot Filter <ArrowRight className="w-3 h-3" />
          </button>
        )}

        <button
          type="button"
          onClick={handleDismiss}
          className="ml-auto text-[11px] text-slate-400 hover:text-slate-200 px-2 py-1 cursor-pointer"
        >
          Skip
        </button>
      </div>

      {expanded && renderPreviewBody()}
    </section>
  );
};
