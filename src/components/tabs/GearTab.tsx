import React, { useEffect, useId, useRef, useState } from 'react';
import {
  ArrowUpCircle,
  Hammer,
  Lock,
  PackageOpen,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  CRAFTING_COSTS,
  EQUIPMENT_SLOTS,
  INVENTORY_CAPACITY,
  RARITY_META,
  UNIQUE_CLAIM_OVERFLOW_CAPACITY,
} from '../../engine/data';
import { evaluateLootFilter, getSalvageValue } from '../../engine/loot';
import { computeItemScore } from '../../engine/stats';
import { Affix, EquipmentSlot, Item } from '../../engine/types';
import { useGameStore } from '../../store/gameStore';
import { Dialog } from '../Dialog';

function useIsMobileViewport(): boolean {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 1023px)').matches : false,
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const media = window.matchMedia('(max-width: 1023px)');
    const onChange = (event: MediaQueryListEvent) => setIsMobile(event.matches);
    setIsMobile(media.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  return isMobile;
}

type SelectedItemRef =
  | { source: 'equipped'; itemId: string; slot: EquipmentSlot }
  | { source: 'inventory'; itemId: string }
  | { source: 'overflow'; itemId: string };

interface BulkSalvagePreview {
  itemIds: string[];
  count: number;
  totalShards: number;
}

export const GearTab: React.FC = () => {
  const gameState = useGameStore((s) => s.gameState);
  const equipItem = useGameStore((s) => s.equipItem);
  const unequipSlot = useGameStore((s) => s.unequipSlot);
  const salvageItem = useGameStore((s) => s.salvageItem);
  const salvageAllNonUnique = useGameStore((s) => s.salvageAllNonUnique);
  const claimOverflowItem = useGameStore((s) => s.claimOverflowItem);
  const claimAllOverflow = useGameStore((s) => s.claimAllOverflow);
  const craftReforge = useGameStore((s) => s.craftReforge);
  const craftUpgrade = useGameStore((s) => s.craftUpgrade);
  const lockHeirloom = useGameStore((s) => s.lockHeirloom);

  const isMobile = useIsMobileViewport();
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const sheetTitleId = useId();
  const bulkTitleId = useId();
  const bulkCancelRef = useRef<HTMLButtonElement>(null);

  const [selected, setSelected] = useState<SelectedItemRef | null>(null);
  const [affixLock, setAffixLock] = useState<{
    itemId: string;
    stat: Affix['stat'];
    value: number;
  } | null>(null);
  const [bulkPreview, setBulkPreview] = useState<BulkSalvagePreview | null>(null);
  const [confirmingBulk, setConfirmingBulk] = useState(false);

  function selectItem(next: SelectedItemRef | null) {
    if (next?.itemId !== selected?.itemId) setAffixLock(null);
    setSelected(next);
  }

  // Resolve currently selected item cleanly
  let selectedItem: Item | null = null;
  let selectedIsEquipped = false;
  let selectedIsOverflow = false;
  let selectedSlot: EquipmentSlot | undefined;

  if (selected) {
    if (selected.source === 'equipped') {
      selectedItem = gameState.equipment[selected.slot];
      selectedIsEquipped = true;
      selectedSlot = selected.slot;
    } else if (selected.source === 'overflow') {
      selectedItem = gameState.uniqueClaimOverflow.find((i) => i.id === selected.itemId) ?? null;
      selectedIsOverflow = true;
    } else {
      selectedItem = gameState.inventory.find((i) => i.id === selected.itemId) ?? null;
    }
  }

  const canReforge =
    !selectedIsOverflow && (selectedItem?.rarity === 'rare' || selectedItem?.rarity === 'epic');
  const lockedAffix =
    canReforge && affixLock && selectedItem?.id === affixLock.itemId
      ? selectedItem.affixes.find(
          (affix) => affix.stat === affixLock.stat && affix.value === affixLock.value,
        )
      : undefined;
  const reforgeCost = lockedAffix ? CRAFTING_COSTS.reforgeWithLock : CRAFTING_COSTS.reforgeRare;

  const equippedComparison =
    selectedItem && !selectedIsEquipped ? gameState.equipment[selectedItem.slot] : null;

  const eligibleForBulkSalvage = gameState.inventory.filter(
    (item) => item.rarity !== 'unique' && !item.isHeirloom,
  );
  const bagIsFull = gameState.inventory.length >= INVENTORY_CAPACITY;

  function openBulkSalvagePreview() {
    if (eligibleForBulkSalvage.length === 0) return;
    setConfirmingBulk(false);
    setBulkPreview({
      itemIds: eligibleForBulkSalvage.map((item) => item.id),
      count: eligibleForBulkSalvage.length,
      totalShards: eligibleForBulkSalvage.reduce((sum, item) => sum + getSalvageValue(item), 0),
    });
  }

  function handleConfirmBulkSalvage() {
    if (!bulkPreview || confirmingBulk) return;
    setConfirmingBulk(true);
    const idsToSalvage = bulkPreview.itemIds;
    setBulkPreview(null);
    salvageAllNonUnique(idsToSalvage);
    if (selected && selected.source === 'inventory' && idsToSalvage.includes(selected.itemId)) {
      selectItem(null);
    }
    setConfirmingBulk(false);
  }

  const renderInspectorBody = (inSheet: boolean) => {
    if (!selectedItem) {
      return (
        <div className="h-full flex flex-col items-center justify-center text-center py-8 text-slate-500">
          <Hammer className="w-7 h-7 mb-2 opacity-40" />
          <div className="text-xs font-medium text-slate-400">
            Select an equipped or inventory item
          </div>
          <div className="text-[11px] mt-1 max-w-[240px]">
            Compare stats, reforge Rares/Epics at the Crafting Bench, or lock a Season Heirloom.
          </div>
        </div>
      );
    }

    return (
      <>
        <div>
          <div className="flex items-start justify-between gap-2 mb-2">
            <div>
              <div
                id={inSheet ? sheetTitleId : undefined}
                className={`text-sm font-bold ${RARITY_META[selectedItem.rarity].color}`}
              >
                {selectedItem.isHeirloom && '★ '}
                {selectedItem.name}
              </div>
              <div className="text-[11px] text-slate-400 capitalize flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                <span>
                  {RARITY_META[selectedItem.rarity].label} {selectedItem.slot}
                </span>
                <span>·</span>
                <span className="font-mono">iLvl {selectedItem.itemLevel}</span>
                <span>·</span>
                <span
                  className={
                    gameState.level < selectedItem.requiredLevel && !selectedItem.isHeirloom
                      ? 'text-rose-400 font-semibold'
                      : 'text-slate-400'
                  }
                >
                  Req Lv {selectedItem.isHeirloom ? '1 (Heirloom)' : selectedItem.requiredLevel}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <div className="text-right font-mono text-[11px] text-amber-300/90 bg-slate-950/70 px-2 py-1 rounded border border-slate-800">
                Score {computeItemScore(selectedItem, gameState.lootFilter.weights)}
              </div>
              {inSheet && (
                <button
                  type="button"
                  onClick={() => selectItem(null)}
                  aria-label="Close item details"
                  className="p-1 rounded text-slate-400 hover:text-slate-100 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              )}
            </div>
          </div>

          {/* Affixes */}
          <div className="space-y-1 my-2.5 bg-slate-950/60 border border-slate-800/80 rounded-lg p-2.5">
            {selectedItem.affixes.map((aff, i) => (
              <div key={i} className="text-xs text-slate-200 font-mono">
                {aff.label}
              </div>
            ))}
            {selectedItem.uniqueDescription && (
              <div className="mt-2 pt-2 border-t border-orange-500/30 text-xs text-orange-300 flex items-start gap-1.5">
                <Sparkles className="w-3.5 h-3.5 shrink-0 mt-0.5 text-orange-400" />
                <span>{selectedItem.uniqueDescription}</span>
              </div>
            )}
          </div>

          {equippedComparison && (
            <div className="text-[11px] text-slate-400 mb-2">
              vs Equipped:{' '}
              <span className={RARITY_META[equippedComparison.rarity].color}>
                {equippedComparison.name} ({RARITY_META[equippedComparison.rarity].label})
              </span>{' '}
              (Score {computeItemScore(equippedComparison, gameState.lootFilter.weights)})
            </div>
          )}
        </div>

        {/* Action Buttons + Crafting Bench */}
        <div className="space-y-2 pt-2 border-t border-slate-800/80">
          <div className="flex flex-wrap gap-2">
            {selectedIsOverflow ? (
              <button
                type="button"
                disabled={bagIsFull}
                onClick={() => {
                  claimOverflowItem(selectedItem.id);
                  selectItem({ source: 'inventory', itemId: selectedItem.id });
                  if (inSheet) selectItem(null);
                }}
                className="flex-1 px-3 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-xs transition cursor-pointer"
              >
                {bagIsFull ? 'Free Bag Space to Claim' : 'Claim to Inventory'}
              </button>
            ) : !selectedIsEquipped ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    equipItem(selectedItem.id);
                    if (inSheet) selectItem(null);
                  }}
                  disabled={
                    gameState.level < selectedItem.requiredLevel && !selectedItem.isHeirloom
                  }
                  className="flex-1 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-xs transition cursor-pointer"
                >
                  Equip Item
                </button>
                <button
                  type="button"
                  onClick={() => {
                    salvageItem(selectedItem.id);
                    selectItem(null);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-rose-950 hover:text-rose-300 border border-slate-700 text-slate-200 text-xs flex items-center gap-1 transition cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Salvage (+{getSalvageValue(selectedItem)})
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => selectedSlot && lockHeirloom(selectedSlot)}
                  className="flex-1 px-3 py-1.5 rounded-lg bg-orange-500/20 hover:bg-orange-500/30 border border-orange-500/60 text-orange-200 font-medium text-xs flex items-center justify-center gap-1.5 transition cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" /> Lock as Heirloom
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (selectedSlot) unequipSlot(selectedSlot);
                    selectItem(null);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs transition cursor-pointer"
                >
                  Unequip
                </button>
              </>
            )}
          </div>

          {/* Crafting Bench Controls */}
          {!selectedIsOverflow && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-[10px] uppercase tracking-wider text-slate-500 flex items-center gap-1">
                <Hammer className="w-3 h-3" /> Craft:
              </span>
              {canReforge && (
                <>
                  <label className="flex items-center gap-1.5 text-[11px] text-slate-300">
                    Lock 1 Affix
                    <select
                      value={lockedAffix?.stat ?? ''}
                      onChange={(e) => {
                        const affix = selectedItem.affixes.find(
                          ({ stat }) => stat === e.target.value,
                        );
                        setAffixLock(
                          affix
                            ? { itemId: selectedItem.id, stat: affix.stat, value: affix.value }
                            : null,
                        );
                      }}
                      className="max-w-48 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-200"
                    >
                      <option value="">None</option>
                      {selectedItem.affixes.map((affix) => (
                        <option key={affix.stat} value={affix.stat}>
                          {affix.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={() => craftReforge(selectedItem.id, selectedIsEquipped, lockedAffix)}
                    disabled={gameState.salvageShards < reforgeCost}
                    className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-[11px] text-amber-300 flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" /> Reforge ({reforgeCost} Shards)
                  </button>
                </>
              )}
              {(selectedItem.rarity === 'magic' || selectedItem.rarity === 'rare') && (
                <button
                  type="button"
                  onClick={() => craftUpgrade(selectedItem.id, selectedIsEquipped)}
                  disabled={
                    gameState.salvageShards <
                    (selectedItem.rarity === 'magic'
                      ? CRAFTING_COSTS.upgradeMagic
                      : CRAFTING_COSTS.empowerEpic)
                  }
                  className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-[11px] text-purple-300 flex items-center gap-1 cursor-pointer"
                >
                  <ArrowUpCircle className="w-3 h-3" /> Upgrade to{' '}
                  {selectedItem.rarity === 'magic' ? 'Rare' : 'Epic'} (
                  {selectedItem.rarity === 'magic'
                    ? CRAFTING_COSTS.upgradeMagic
                    : CRAFTING_COSTS.empowerEpic}
                  )
                </button>
              )}
            </div>
          )}
        </div>
      </>
    );
  };

  return (
    <div ref={scrollContainerRef} className="h-full flex flex-col gap-4 overflow-y-auto pr-1">
      {/* Top Row: Equipped Gear + Desktop Inspector / Crafting Bench */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* 6 Equipment Slots */}
        <div className="xl:col-span-6 bg-slate-900/60 border border-slate-800 rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-3 gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-amber-400" /> Equipped Gear
            </h3>
            <span className="text-[11px] text-slate-400">
              {isMobile ? 'Tap any item to inspect' : 'Click any item to inspect or craft'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {EQUIPMENT_SLOTS.map(({ id, label }) => {
              const item = gameState.equipment[id];
              const isSel = selectedIsEquipped && selectedSlot === id;
              const meta = item ? RARITY_META[item.rarity] : null;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() =>
                    item
                      ? selectItem({ source: 'equipped', itemId: item.id, slot: id })
                      : selectItem(null)
                  }
                  className={`text-left rounded-lg border p-2.5 transition cursor-pointer ${
                    item && meta
                      ? `${meta.border} ${meta.bg} ${isSel ? 'ring-2 ring-slate-200/80' : 'hover:brightness-110'}`
                      : 'border-slate-800 bg-slate-950/50 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-slate-400 mb-1">
                    <span>{label}</span>
                    {item && (
                      <span className="font-mono text-slate-500">iLvl {item.itemLevel}</span>
                    )}
                  </div>
                  {item && meta ? (
                    <>
                      <div className={`text-xs font-semibold truncate ${meta.color}`}>
                        {item.isHeirloom && '★ '}
                        {item.name}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5 truncate">
                        {meta.label}
                        {item.affixes[0] && ` · ${item.affixes[0].label}`}
                      </div>
                    </>
                  ) : (
                    <div className="text-xs text-slate-600 italic py-1">Empty Slot</div>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Desktop Item Inspector & Crafting Bench (mobile uses bottom sheet dialog) */}
        <div className="hidden lg:flex xl:col-span-6 bg-slate-900/60 border border-slate-800 rounded-xl p-3.5 flex-col justify-between">
          {renderInspectorBody(false)}
        </div>
      </div>

      {/* Unique Claim Overflow (#26) */}
      {gameState.uniqueClaimOverflow.length > 0 && (
        <section
          aria-label="Unique Claim Overflow"
          className="bg-orange-950/25 border border-orange-500/50 rounded-xl p-3.5 space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <PackageOpen className="w-4 h-4 text-orange-400 shrink-0" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-orange-200">
                Unique Claim Overflow
              </h3>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-orange-950/80 border border-orange-500/50 text-orange-300">
                {gameState.uniqueClaimOverflow.length} / {UNIQUE_CLAIM_OVERFLOW_CAPACITY}
              </span>
            </div>
            <button
              type="button"
              disabled={bagIsFull}
              onClick={claimAllOverflow}
              className="px-2.5 py-1 rounded-md bg-orange-500 hover:bg-orange-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-[11px] transition cursor-pointer"
            >
              Claim All
            </button>
          </div>
          <p className="text-[11px] text-orange-200/80">
            Inventory was full when these Uniques dropped. Free bag space to claim them without
            losing other gear.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {gameState.uniqueClaimOverflow.map((item) => {
              const meta = RARITY_META[item.rarity];
              const isSel = selectedIsOverflow && selected?.itemId === item.id;
              return (
                <div
                  key={item.id}
                  className={`rounded-lg border px-2.5 py-2 flex items-center justify-between gap-2 ${meta.border} ${meta.bg} ${
                    isSel ? 'ring-2 ring-orange-200/80' : ''
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => selectItem({ source: 'overflow', itemId: item.id })}
                    className="min-w-0 text-left flex-1 cursor-pointer"
                  >
                    <div className={`text-xs font-semibold truncate ${meta.color}`}>
                      {item.name}
                    </div>
                    <div className="text-[10px] text-slate-400 uppercase font-mono">
                      {item.slot} · iLvl {item.itemLevel}
                    </div>
                  </button>
                  <button
                    type="button"
                    disabled={bagIsFull}
                    onClick={() => claimOverflowItem(item.id)}
                    className="shrink-0 px-2.5 py-1 rounded bg-orange-500/90 hover:bg-orange-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-[11px] transition cursor-pointer"
                  >
                    Claim
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 30-Slot Inventory Grid */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-3.5 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Inventory
            </h3>
            <span
              className={`text-[11px] font-mono px-2 py-0.5 rounded-full border ${
                bagIsFull
                  ? 'bg-rose-950/80 border-rose-500/60 text-rose-300'
                  : 'bg-slate-950 border-slate-800 text-slate-400'
              }`}
            >
              {gameState.inventory.length} / {INVENTORY_CAPACITY}
            </span>
          </div>
          <button
            type="button"
            disabled={eligibleForBulkSalvage.length === 0}
            onClick={openBulkSalvagePreview}
            className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-rose-950/80 hover:text-rose-200 disabled:opacity-40 disabled:hover:bg-slate-800 disabled:hover:text-slate-300 border border-slate-700 text-[11px] text-slate-300 flex items-center gap-1 transition cursor-pointer disabled:cursor-not-allowed"
          >
            <Trash2 className="w-3 h-3" /> Salvage All Non-Unique
          </button>
        </div>

        <div className="grid grid-cols-4 min-[400px]:grid-cols-5 sm:grid-cols-6 gap-2">
          {Array.from({ length: INVENTORY_CAPACITY }).map((_, idx) => {
            const item = gameState.inventory[idx];
            if (!item) {
              return (
                <div
                  key={`empty_${idx}`}
                  className="h-16 rounded-lg border border-slate-800/70 bg-slate-950/40"
                />
              );
            }
            const meta = RARITY_META[item.rarity];
            const isSel =
              !selectedIsEquipped && !selectedIsOverflow && selected?.itemId === item.id;
            const preview = gameState.lootFilter.tier2Unlocked
              ? evaluateLootFilter(item, gameState.lootFilter, gameState.equipment, gameState.level)
              : null;
            const matchedRule = preview?.action === 'keep' ? preview.matchedRule : undefined;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectItem({ source: 'inventory', itemId: item.id })}
                onDoubleClick={() => {
                  if (!isMobile) equipItem(item.id);
                }}
                title={`${item.name} · ${meta.label}${isMobile ? '' : ' (Double-click to equip)'}${preview ? `\nFilter Test Preview · ${preview.reason}` : ''}`}
                className={`h-16 rounded-lg border px-1 py-1.5 sm:px-1.5 text-left flex flex-col leading-tight transition cursor-pointer ${meta.border} ${meta.bg} ${
                  isSel ? 'ring-2 ring-slate-200/80' : 'hover:brightness-115'
                }`}
              >
                <div className="flex items-center justify-between gap-0.5 text-[9px] uppercase text-slate-400">
                  <span className="truncate">{item.slot}</span>
                  <span className="shrink-0 font-mono">i{item.itemLevel}</span>
                </div>
                <div className={`text-[11px] font-semibold truncate ${meta.color}`}>
                  {item.name}
                </div>
                <span className="text-[10px] text-slate-300">{meta.label}</span>
                {matchedRule && preview && (
                  <span
                    title={`Filter Test Preview · ${preview.reason}`}
                    className="self-start rounded bg-emerald-950 px-1 text-[9px] leading-3 font-medium text-emerald-300"
                  >
                    Rule {matchedRule.number}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Mobile Item Detail Sheet (#28 + #30) */}
      {isMobile && selectedItem && (
        <Dialog
          onClose={() => selectItem(null)}
          labelledBy={sheetTitleId}
          backdropClassName="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end justify-center p-2 sm:p-4"
          panelClassName="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-md max-h-[85vh] overflow-y-auto p-4 shadow-2xl space-y-3"
        >
          {renderInspectorBody(true)}
        </Dialog>
      )}

      {/* Bulk Salvage Preview & Confirmation Dialog (#29 + #30) */}
      {bulkPreview && (
        <Dialog
          onClose={() => setBulkPreview(null)}
          labelledBy={bulkTitleId}
          initialFocusRef={bulkCancelRef}
          panelClassName="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 id={bulkTitleId} className="text-base font-bold text-slate-100">
              Confirm Bulk Salvage
            </h2>
            <button
              type="button"
              onClick={() => setBulkPreview(null)}
              aria-label="Close bulk salvage dialog"
              className="text-slate-400 hover:text-slate-100 cursor-pointer p-1 rounded"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-3 space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Eligible items</span>
              <strong className="font-mono text-slate-100">{bulkPreview.count}</strong>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Salvage Shards gained</span>
              <strong className="font-mono text-emerald-300">
                +{bulkPreview.totalShards.toLocaleString()}
              </strong>
            </div>
          </div>

          <p className="text-xs text-slate-400 leading-relaxed">
            Unique and Heirloom items are never salvaged. Only the {bulkPreview.count} item
            {bulkPreview.count === 1 ? '' : 's'} shown in this preview will be salvaged; any new
            drops added while this dialog is open will be kept.
          </p>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              ref={bulkCancelRef}
              type="button"
              onClick={() => setBulkPreview(null)}
              className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={confirmingBulk}
              onClick={handleConfirmBulkSalvage}
              className="px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-xs font-semibold text-white transition cursor-pointer"
            >
              Salvage {bulkPreview.count} Item{bulkPreview.count === 1 ? '' : 's'} (+
              {bulkPreview.totalShards.toLocaleString()} Shards)
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
};
