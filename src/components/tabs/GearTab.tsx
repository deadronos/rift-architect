import React, { useEffect, useId, useRef, useState } from 'react';
import {
  ArrowUpCircle,
  Hammer,
  Lock,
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
  STAT_META,
} from '../../engine/data';
import { evaluateLootFilter, getSalvageValue } from '../../engine/loot';
import { computeItemScore, getItemStatValue } from '../../engine/stats';
import { Affix, AutoEquipWeights, EquipmentSlot, Item } from '../../engine/types';
import { useGameStore } from '../../store/gameStore';
import { Dialog } from '../Dialog';
import { AutoSalvageGuidance } from './AutoSalvageGuidance';
import { BulkSalvageDialog } from './BulkSalvageDialog';
import { UniqueClaimOverflow } from './UniqueClaimOverflow';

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

function EquippedComparison({
  item,
  equipped,
  weights,
}: {
  item: Item;
  equipped: Item;
  weights: AutoEquipWeights;
}) {
  const statKeys = new Set([...item.affixes, ...equipped.affixes].map(({ stat }) => stat));
  const equippedRarity = RARITY_META[equipped.rarity];
  const selectedScore = computeItemScore(item, weights);
  const equippedScore = computeItemScore(equipped, weights);

  return (
    <div className="space-y-2 border-t border-slate-700/80 pt-2">
      <p className="text-xs text-slate-300">
        Equipped <span className={`font-semibold ${equippedRarity.color}`}>{equipped.name}</span>
        {' · '}
        {equippedRarity.label}
      </p>
      <table className="w-full text-left text-xs" aria-label="Compare item with equipped gear">
        <thead className="text-slate-400">
          <tr>
            <th scope="col" className="py-1 font-medium">
              Stat
            </th>
            <th scope="col" className="py-1 pl-2 text-right font-medium">
              Selected
            </th>
            <th scope="col" className="py-1 pl-2 text-right font-medium">
              Equipped
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-800">
          {Array.from(statKeys, (stat) => {
            const meta = Object.hasOwn(STAT_META, stat) ? STAT_META[stat] : undefined;
            const selectedValue = getItemStatValue(item, stat);
            const equippedValue = getItemStatValue(equipped, stat);
            const valueClass =
              selectedValue > equippedValue
                ? 'text-emerald-300'
                : selectedValue < equippedValue
                  ? 'text-rose-300'
                  : 'text-slate-200';

            return (
              <tr key={stat}>
                <th scope="row" className="py-1 font-medium text-slate-300">
                  {meta?.label ?? String(stat)}
                </th>
                <td className={`py-1 pl-2 text-right font-semibold tabular-nums ${valueClass}`}>
                  {selectedValue}
                  {meta?.suffix}
                </td>
                <td className="py-1 pl-2 text-right tabular-nums text-slate-400">
                  {equippedValue}
                  {meta?.suffix}
                </td>
              </tr>
            );
          })}
          {Number.isFinite(selectedScore) && Number.isFinite(equippedScore) && (
            <tr className="text-slate-400">
              <th scope="row" className="py-1 font-medium">
                Loot filter score
              </th>
              <td className="py-1 pl-2 text-right tabular-nums">{selectedScore}</td>
              <td className="py-1 pl-2 text-right tabular-nums">{equippedScore}</td>
            </tr>
          )}
        </tbody>
      </table>
      {equipped.uniqueDescription && (
        <p className="text-xs leading-relaxed text-orange-200">
          Equipped effect · {equipped.uniqueDescription}
        </p>
      )}
    </div>
  );
}

export const GearTab: React.FC<{ onOpenLootFilter?: () => void }> = ({ onOpenLootFilter }) => {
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
          <div className="mb-3 flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3
                id={inSheet ? sheetTitleId : undefined}
                className={`break-words text-base leading-tight font-bold ${RARITY_META[selectedItem.rarity].color}`}
              >
                {selectedItem.isHeirloom && '★ '}
                {selectedItem.name}
              </h3>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400">
                <span className="font-semibold capitalize text-slate-200">
                  {RARITY_META[selectedItem.rarity].label} {selectedItem.slot}
                </span>
                <span>iLvl {selectedItem.itemLevel}</span>
                <span
                  className={
                    gameState.level < selectedItem.requiredLevel && !selectedItem.isHeirloom
                      ? 'font-semibold text-rose-300'
                      : undefined
                  }
                >
                  Req Lv {selectedItem.isHeirloom ? '1 (Heirloom)' : selectedItem.requiredLevel}
                </span>
              </p>
            </div>
            {inSheet && (
              <button
                type="button"
                onClick={() => selectItem(null)}
                aria-label="Close item details"
                className="shrink-0 rounded p-2 text-slate-300 hover:bg-slate-800 hover:text-slate-100 cursor-pointer"
              >
                <X className="size-5" />
              </button>
            )}
          </div>

          {equippedComparison ? (
            <EquippedComparison
              item={selectedItem}
              equipped={equippedComparison}
              weights={gameState.lootFilter.weights}
            />
          ) : (
            <div className="space-y-1 border-t border-slate-700/80 pt-2">
              {selectedItem.affixes.map((aff, i) => (
                <div key={i} className="text-xs text-slate-200">
                  {aff.label}
                </div>
              ))}
              <p className="text-xs text-slate-400">
                Loot filter score {computeItemScore(selectedItem, gameState.lootFilter.weights)}
              </p>
            </div>
          )}

          {selectedItem.uniqueDescription && (
            <p className="mt-2 flex items-start gap-1.5 text-xs leading-relaxed text-orange-200">
              <Sparkles className="mt-0.5 size-3.5 shrink-0 text-orange-400" aria-hidden="true" />
              <span>
                {equippedComparison && 'Selected effect · '}
                {selectedItem.uniqueDescription}
              </span>
            </p>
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
                className="min-h-9 flex-1 px-3 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-xs transition cursor-pointer"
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
                  className="min-h-9 flex-1 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-xs transition cursor-pointer"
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
                  className="min-h-9 flex-1 px-3 py-1.5 rounded-lg bg-orange-500/20 hover:bg-orange-500/30 border border-orange-500/60 text-orange-200 font-medium text-xs flex items-center justify-center gap-1.5 transition cursor-pointer"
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
      <AutoSalvageGuidance variant="prompt" onOpenLootFilter={onOpenLootFilter} />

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
                  title={item?.name}
                  aria-pressed={item ? isSel : undefined}
                  className={`min-w-0 text-left rounded-lg border p-2 transition cursor-pointer ${
                    item && meta
                      ? `${meta.border} ${meta.bg} ${isSel ? 'ring-2 ring-slate-200/80' : 'hover:brightness-110'}`
                      : 'border-slate-800 bg-slate-950/50 hover:border-slate-700'
                  }`}
                >
                  {item && meta ? (
                    <>
                      <div
                        className={`line-clamp-2 break-words text-xs font-semibold ${meta.color}`}
                      >
                        {item.isHeirloom && '★ '}
                        {item.name}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-300">
                        {meta.label} · {label}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="text-xs font-medium text-slate-400">{label}</div>
                      <div className="text-[11px] text-slate-500">Empty slot</div>
                    </>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Desktop Item Inspector & Crafting Bench (mobile uses bottom sheet dialog) */}
        <div className="hidden lg:flex xl:col-span-6 bg-slate-900/60 border border-slate-800 rounded-xl p-3.5 gap-3 flex-col justify-between">
          {renderInspectorBody(false)}
        </div>
      </div>

      {gameState.uniqueClaimOverflow.length > 0 && (
        <UniqueClaimOverflow
          items={gameState.uniqueClaimOverflow}
          bagIsFull={bagIsFull}
          selectedId={selectedIsOverflow ? selected?.itemId : undefined}
          onInspect={(itemId) => selectItem({ source: 'overflow', itemId })}
          onClaim={claimOverflowItem}
          onClaimAll={claimAllOverflow}
        />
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

        {gameState.inventory.length === 0 && (
          <p className="rounded-lg border border-dashed border-slate-800 px-3 py-4 text-xs text-slate-400">
            Inventory is empty
          </p>
        )}
        <div className="grid grid-cols-2 min-[370px]:grid-cols-3 sm:grid-cols-5 2xl:grid-cols-6 gap-2">
          {gameState.inventory.map((item) => {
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
                aria-pressed={isSel}
                className={`min-h-16 min-w-0 rounded-lg border p-2 text-left flex flex-col justify-center leading-tight transition cursor-pointer ${meta.border} ${meta.bg} ${
                  isSel ? 'ring-2 ring-slate-200/80' : 'hover:brightness-115'
                }`}
              >
                <div className={`line-clamp-2 break-words text-xs font-semibold ${meta.color}`}>
                  {item.isHeirloom && '★ '}
                  {item.name}
                </div>
                <span className="mt-0.5 text-[11px] capitalize text-slate-300">
                  {meta.label} · {item.slot}
                </span>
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
          panelClassName="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-md max-h-[85dvh] overflow-y-auto p-4 shadow-2xl space-y-3"
        >
          {renderInspectorBody(true)}
        </Dialog>
      )}

      {bulkPreview && (
        <BulkSalvageDialog
          preview={bulkPreview}
          confirming={confirmingBulk}
          onCancel={() => setBulkPreview(null)}
          onConfirm={handleConfirmBulkSalvage}
        />
      )}
    </div>
  );
};
