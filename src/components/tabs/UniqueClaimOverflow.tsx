import { PackageOpen } from 'lucide-react';
import { RARITY_META, UNIQUE_CLAIM_OVERFLOW_CAPACITY } from '../../engine/data';
import type { Item } from '../../engine/types';

interface UniqueClaimOverflowProps {
  items: Item[];
  bagIsFull: boolean;
  selectedId?: string;
  onInspect: (id: string) => void;
  onClaim: (id: string) => void;
  onClaimAll: () => void;
}

export function UniqueClaimOverflow({
  items,
  bagIsFull,
  selectedId,
  onInspect,
  onClaim,
  onClaimAll,
}: UniqueClaimOverflowProps) {
  return (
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
            {items.length} / {UNIQUE_CLAIM_OVERFLOW_CAPACITY}
          </span>
        </div>
        <button
          type="button"
          disabled={bagIsFull}
          onClick={onClaimAll}
          className="px-2.5 py-1 rounded-md bg-orange-500 hover:bg-orange-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-[11px] transition cursor-pointer"
        >
          Claim All
        </button>
      </div>
      <p className="text-[11px] text-orange-200/80">
        Inventory was full when these Uniques dropped. Free bag space to claim them without losing
        other gear.
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {items.map((item) => {
          const meta = RARITY_META[item.rarity];
          const isSel = selectedId === item.id;
          return (
            <div
              key={item.id}
              className={`rounded-lg border px-2.5 py-2 flex items-center justify-between gap-2 ${meta.border} ${meta.bg} ${
                isSel ? 'ring-2 ring-orange-200/80' : ''
              }`}
            >
              <button
                type="button"
                onClick={() => onInspect(item.id)}
                className="min-w-0 text-left flex-1 cursor-pointer"
              >
                <div className={`text-xs font-semibold truncate ${meta.color}`}>{item.name}</div>
                <div className="text-[10px] text-slate-400 uppercase font-mono">
                  {item.slot} · iLvl {item.itemLevel}
                </div>
              </button>
              <button
                type="button"
                disabled={bagIsFull}
                onClick={() => onClaim(item.id)}
                className="shrink-0 px-2.5 py-1 rounded bg-orange-500/90 hover:bg-orange-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-[11px] transition cursor-pointer"
              >
                Claim
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
