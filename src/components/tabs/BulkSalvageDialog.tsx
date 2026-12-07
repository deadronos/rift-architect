import { useId, useRef } from 'react';
import { X } from 'lucide-react';
import { Dialog } from '../Dialog';

interface BulkSalvageDialogProps {
  preview: { count: number; totalShards: number };
  confirming: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function BulkSalvageDialog({
  preview,
  confirming,
  onCancel,
  onConfirm,
}: BulkSalvageDialogProps) {
  const titleId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);

  return (
    <Dialog
      onClose={onCancel}
      labelledBy={titleId}
      initialFocusRef={cancelRef}
      panelClassName="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id={titleId} className="text-base font-bold text-slate-100">
          Confirm Bulk Salvage
        </h2>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Close bulk salvage dialog"
          className="text-slate-400 hover:text-slate-100 cursor-pointer p-1 rounded"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-3 space-y-1.5 text-xs">
        <div className="flex items-center justify-between">
          <span className="text-slate-400">Eligible items</span>
          <strong className="font-mono text-slate-100">{preview.count}</strong>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-slate-400">Salvage Shards gained</span>
          <strong className="font-mono text-emerald-300">
            +{preview.totalShards.toLocaleString()}
          </strong>
        </div>
      </div>

      <p className="text-xs text-slate-400 leading-relaxed">
        Unique and Heirloom items are never salvaged. Only the {preview.count} item
        {preview.count === 1 ? '' : 's'} shown in this preview will be salvaged; any new drops added
        while this dialog is open will be kept.
      </p>

      <div className="flex items-center justify-end gap-2 pt-1">
        <button
          ref={cancelRef}
          type="button"
          onClick={onCancel}
          className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 transition cursor-pointer"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={confirming}
          onClick={onConfirm}
          className="px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-xs font-semibold text-white transition cursor-pointer"
        >
          Salvage {preview.count} Item{preview.count === 1 ? '' : 's'} (+
          {preview.totalShards.toLocaleString()} Shards)
        </button>
      </div>
    </Dialog>
  );
}
