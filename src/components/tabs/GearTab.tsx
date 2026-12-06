import React, { useState } from 'react';
import {
  ArrowUpCircle,
  Hammer,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  CRAFTING_COSTS,
  EQUIPMENT_SLOTS,
  INVENTORY_CAPACITY,
  RARITY_META,
} from '../../engine/data';
import { getSalvageValue } from '../../engine/loot';
import { computeItemScore } from '../../engine/stats';
import { EquipmentSlot, Item } from '../../engine/types';
import { useGameStore } from '../../store/gameStore';

export const GearTab: React.FC = () => {
  const gameState = useGameStore((s) => s.gameState);
  const equipItem = useGameStore((s) => s.equipItem);
  const unequipSlot = useGameStore((s) => s.unequipSlot);
  const salvageItem = useGameStore((s) => s.salvageItem);
  const salvageAllNonUnique = useGameStore((s) => s.salvageAllNonUnique);
  const craftReforge = useGameStore((s) => s.craftReforge);
  const craftUpgrade = useGameStore((s) => s.craftUpgrade);
  const lockHeirloom = useGameStore((s) => s.lockHeirloom);

  const [selected, setSelected] = useState<{ itemId: string; isEquipped: boolean; slot?: EquipmentSlot } | null>(
    null
  );

  // Resolve currently selected item cleanly
  let selectedItem: Item | null = null;
  let selectedIsEquipped = false;
  let selectedSlot: EquipmentSlot | undefined;

  if (selected) {
    if (selected.isEquipped && selected.slot) {
      selectedItem = gameState.equipment[selected.slot];
      selectedIsEquipped = true;
      selectedSlot = selected.slot;
    } else {
      selectedItem = gameState.inventory.find((i) => i.id === selected.itemId) ?? null;
      selectedIsEquipped = false;
    }
  }

  const equippedComparison =
    selectedItem && !selectedIsEquipped ? gameState.equipment[selectedItem.slot] : null;

  return (
    <div className="h-full flex flex-col gap-4 overflow-y-auto pr-1">
      {/* Top Row: Equipped Gear + Inspector / Crafting Bench */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* 6 Equipment Slots */}
        <div className="xl:col-span-6 bg-slate-900/60 border border-slate-800 rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-amber-400" /> Equipped Gear
            </h3>
            <span className="text-[11px] text-slate-400">
              Click any item to inspect or craft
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
                  onClick={() =>
                    item
                      ? setSelected({ itemId: item.id, isEquipped: true, slot: id })
                      : setSelected(null)
                  }
                  className={`text-left rounded-lg border p-2.5 transition cursor-pointer ${
                    isSel
                      ? 'ring-2 ring-amber-400/80 border-amber-400 bg-slate-800/90'
                      : item && meta
                        ? `${meta.border} ${meta.bg} hover:brightness-110`
                        : 'border-slate-800 bg-slate-950/50 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-slate-400 mb-1">
                    <span>{label}</span>
                    {item && (
                      <span className="font-mono text-slate-500">
                        iLvl {item.itemLevel}
                      </span>
                    )}
                  </div>
                  {item && meta ? (
                    <>
                      <div className={`text-xs font-semibold truncate ${meta.color}`}>
                        {item.isHeirloom && '★ '}
                        {item.name}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5 truncate">
                        {item.affixes[0]?.label ?? '—'}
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

        {/* Item Inspector & Crafting Bench */}
        <div className="xl:col-span-6 bg-slate-900/60 border border-slate-800 rounded-xl p-3.5 flex flex-col justify-between">
          {selectedItem ? (
            <>
              <div>
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div>
                    <div className={`text-sm font-bold ${RARITY_META[selectedItem.rarity].color}`}>
                      {selectedItem.isHeirloom && '★ '}
                      {selectedItem.name}
                    </div>
                    <div className="text-[11px] text-slate-400 capitalize flex items-center gap-2 mt-0.5">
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
                  <div className="text-right font-mono text-[11px] text-amber-300/90 bg-slate-950/70 px-2 py-1 rounded border border-slate-800">
                    Score {computeItemScore(selectedItem, gameState.lootFilter.weights)}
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
                      {equippedComparison.name}
                    </span>{' '}
                    (Score {computeItemScore(equippedComparison, gameState.lootFilter.weights)})
                  </div>
                )}
              </div>

              {/* Action Buttons + Crafting Bench */}
              <div className="space-y-2 pt-2 border-t border-slate-800/80">
                <div className="flex flex-wrap gap-2">
                  {!selectedIsEquipped ? (
                    <>
                      <button
                        onClick={() => equipItem(selectedItem!.id)}
                        disabled={
                          gameState.level < selectedItem.requiredLevel && !selectedItem.isHeirloom
                        }
                        className="flex-1 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-xs transition cursor-pointer"
                      >
                        Equip Item
                      </button>
                      <button
                        onClick={() => {
                          salvageItem(selectedItem!.id);
                          setSelected(null);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-rose-950 hover:text-rose-300 border border-slate-700 text-slate-200 text-xs flex items-center gap-1 transition cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Salvage (+{getSalvageValue(selectedItem)})
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        onClick={() => selectedSlot && lockHeirloom(selectedSlot)}
                        className="flex-1 px-3 py-1.5 rounded-lg bg-orange-500/20 hover:bg-orange-500/30 border border-orange-500/60 text-orange-200 font-medium text-xs flex items-center justify-center gap-1.5 transition cursor-pointer"
                      >
                        <Lock className="w-3.5 h-3.5" /> Lock as Heirloom
                      </button>
                      <button
                        onClick={() => {
                          if (selectedSlot) unequipSlot(selectedSlot);
                          setSelected(null);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs transition cursor-pointer"
                      >
                        Unequip
                      </button>
                    </>
                  )}
                </div>

                {/* Crafting Bench Controls */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="text-[10px] uppercase tracking-wider text-slate-500 flex items-center gap-1">
                    <Hammer className="w-3 h-3" /> Craft:
                  </span>
                  {(selectedItem.rarity === 'rare' || selectedItem.rarity === 'epic') && (
                    <button
                      onClick={() => craftReforge(selectedItem!.id, selectedIsEquipped)}
                      disabled={gameState.salvageShards < CRAFTING_COSTS.reforgeRare}
                      className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-[11px] text-amber-300 flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" /> Reforge ({CRAFTING_COSTS.reforgeRare} Shards)
                    </button>
                  )}
                  {(selectedItem.rarity === 'magic' || selectedItem.rarity === 'rare') && (
                    <button
                      onClick={() => craftUpgrade(selectedItem!.id, selectedIsEquipped)}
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
              </div>
            </>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-center py-8 text-slate-500">
              <Hammer className="w-7 h-7 mb-2 opacity-40" />
              <div className="text-xs font-medium text-slate-400">
                Select an equipped or inventory item
              </div>
              <div className="text-[11px] mt-1 max-w-[240px]">
                Compare stats, reforge Rares/Epics at the Crafting Bench, or lock a Season Heirloom.
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 30-Slot Inventory Grid */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-3.5 flex-1">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Inventory
            </h3>
            <span
              className={`text-[11px] font-mono px-2 py-0.5 rounded-full border ${
                gameState.inventory.length >= INVENTORY_CAPACITY
                  ? 'bg-rose-950/80 border-rose-500/60 text-rose-300'
                  : 'bg-slate-950 border-slate-800 text-slate-400'
              }`}
            >
              {gameState.inventory.length} / {INVENTORY_CAPACITY}
            </span>
          </div>
          <button
            onClick={salvageAllNonUnique}
            className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-rose-950/80 hover:text-rose-200 border border-slate-700 text-[11px] text-slate-300 flex items-center gap-1 transition cursor-pointer"
          >
            <Trash2 className="w-3 h-3" /> Salvage All Non-Unique
          </button>
        </div>

        <div className="grid grid-cols-5 sm:grid-cols-6 gap-2">
          {Array.from({ length: INVENTORY_CAPACITY }).map((_, idx) => {
            const item = gameState.inventory[idx];
            if (!item) {
              return (
                <div
                  key={`empty_${idx}`}
                  className="h-14 rounded-lg border border-slate-800/70 bg-slate-950/40"
                />
              );
            }
            const meta = RARITY_META[item.rarity];
            const isSel = !selectedIsEquipped && selected?.itemId === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setSelected({ itemId: item.id, isEquipped: false })}
                onDoubleClick={() => equipItem(item.id)}
                title={`${item.name} (Double-click to equip)`}
                className={`h-14 rounded-lg border p-1.5 text-left flex flex-col justify-between transition cursor-pointer ${
                  isSel
                    ? 'ring-2 ring-amber-400 border-amber-400 bg-slate-800'
                    : `${meta.border} ${meta.bg} hover:brightness-115`
                }`}
              >
                <div className="flex items-center justify-between text-[9px] uppercase text-slate-400">
                  <span>{item.slot}</span>
                  <span className="font-mono">i{item.itemLevel}</span>
                </div>
                <div className={`text-[11px] font-semibold truncate ${meta.color}`}>
                  {item.name}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
