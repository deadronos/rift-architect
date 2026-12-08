import React, { useEffect, useId, useRef, useState } from 'react';
import { Check, Clock, Copy, Download, Trash2, Upload, X } from 'lucide-react';
import { useGameStore } from '../store/gameStore';
import { BuildCodeSection } from './BuildCodeSection';
import { Dialog } from './Dialog';

export const SaveModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const getExportString = useGameStore((s) => s.getExportString);
  const importSave = useGameStore((s) => s.importSave);
  const hardReset = useGameStore((s) => s.hardReset);
  const saveOwnership = useGameStore((s) => s.saveOwnership);
  const saveStatus = useGameStore((s) => s.saveStatus);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const saveStatusText = !saveOwnership.canWrite
    ? 'Autosave disabled in this tab.'
    : !saveStatus
      ? 'Waiting for first autosave…'
      : saveStatus.ok
        ? `Saved ${Math.max(0, Math.floor((now - saveStatus.savedAt) / 1000))}s ago`
        : {
            quota: 'Autosave failed: browser storage is full. Export your run to keep a copy.',
            unavailable: 'Autosave unavailable. Export your run to keep a copy.',
            serialization: 'Autosave failed: the run could not be encoded.',
            recovery:
              'Autosave blocked to protect existing data. Export your run before reloading.',
          }[saveStatus.reason];

  const titleId = useId();
  const exportId = useId();
  const importId = useId();
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  const [exportText, setExportText] = useState('');
  const [importText, setImportText] = useState('');
  const [copied, setCopied] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const canModifySave = saveOwnership.canWrite;

  useEffect(() => {
    let active = true;
    getExportString().then(
      (encoded) => {
        if (active) setExportText(encoded);
      },
      (error: Error) => {
        if (active) setStatus(error.message);
      },
    );
    return () => {
      active = false;
    };
  }, [getExportString]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(exportText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setStatus('Select and copy the Base64 string manually.');
    }
  };

  const handleImport = async () => {
    setSaving(true);
    const res = await importSave(importText);
    if (res.ok) {
      setStatus('Save imported successfully!');
      setTimeout(onClose, 700);
    } else {
      setSaving(false);
      setStatus(`Import failed: ${res.error}`);
    }
  };

  return (
    <Dialog
      onClose={onClose}
      labelledBy={titleId}
      initialFocusRef={closeButtonRef}
      closeOnEscape={!saving}
      closeOnBackdrop={!saving}
      panelClassName="bg-slate-900 border border-slate-700 rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-5 shadow-2xl space-y-4"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id={titleId} className="text-base font-bold text-slate-100">
          Save Data — Base64 Export / Import
        </h2>
        <button
          ref={closeButtonRef}
          type="button"
          disabled={saving}
          onClick={onClose}
          aria-label="Close Save Data dialog"
          className="text-slate-400 hover:text-slate-100 disabled:opacity-40 cursor-pointer p-1 rounded focus-visible:outline-2 focus-visible:outline-amber-400"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {!canModifySave && (
        <div
          role="status"
          className="rounded-lg border border-amber-500/40 bg-amber-950/40 px-3 py-2 text-xs text-amber-200"
        >
          {saveOwnership.reason ??
            'Read-only mode: this tab does not hold the active save lock, so import and reset are disabled.'}
        </div>
      )}

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs text-slate-400">
          <label htmlFor={exportId} className="flex items-center gap-1">
            <Download className="w-3.5 h-3.5" /> Current Save String
          </label>
          <button
            type="button"
            onClick={handleCopy}
            disabled={!exportText || saving}
            className="text-amber-300 hover:text-amber-200 disabled:opacity-40 flex items-center gap-1 cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied!' : 'Copy'}
          </button>
        </div>
        <textarea
          id={exportId}
          readOnly
          value={exportText}
          rows={3}
          className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-[11px] font-mono text-slate-300 resize-none"
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor={importId} className="text-xs text-slate-400 flex items-center gap-1">
          <Upload className="w-3.5 h-3.5" /> Paste Save String to Import
        </label>
        <textarea
          id={importId}
          value={importText}
          onChange={(e) => setImportText(e.target.value)}
          disabled={!canModifySave || saving}
          rows={3}
          placeholder="Paste Base64 save string here..."
          className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-[11px] font-mono text-slate-100 resize-none focus:outline-none focus:border-amber-400 disabled:opacity-50"
        />
        <button
          type="button"
          onClick={handleImport}
          disabled={!canModifySave || !importText.trim() || saving}
          className="w-full py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-xs transition cursor-pointer"
        >
          Import Save
        </button>
      </div>

      <BuildCodeSection disabled={saving} onApplyingChange={setSaving} />

      {status && (
        <div role="status" aria-live="polite" className="text-xs text-amber-300 font-medium">
          {status}
        </div>
      )}

      <div className="pt-3 border-t border-slate-800 flex items-center justify-between gap-2">
        <span
          className={`text-[11px] ${saveStatus?.ok === false ? 'text-amber-200' : 'text-slate-400'}`}
        >
          {saveStatusText}
        </span>
        <button
          type="button"
          disabled={!canModifySave || saving}
          onClick={async () => {
            if (!window.confirm('Wipe all Rift Architect progress and start fresh?')) return;
            setSaving(true);
            const result = await hardReset();
            if (result.ok) {
              onClose();
            } else {
              setSaving(false);
              setStatus(result.error);
            }
          }}
          className="text-xs text-rose-400 hover:text-rose-300 disabled:opacity-40 flex items-center gap-1 cursor-pointer"
        >
          <Trash2 className="w-3.5 h-3.5" /> Hard Reset
        </button>
      </div>
    </Dialog>
  );
};

export const OfflineProgressModal: React.FC = () => {
  const report = useGameStore((s) => s.offlineReport);
  const dismiss = useGameStore((s) => s.dismissOfflineReport);

  const titleId = useId();
  const descId = useId();
  const confirmRef = useRef<HTMLButtonElement>(null);

  if (!report) return null;

  const mins = Math.round(report.elapsedSeconds / 60);

  return (
    <Dialog
      onClose={dismiss}
      labelledBy={titleId}
      describedBy={descId}
      initialFocusRef={confirmRef}
      panelClassName="bg-slate-900 border border-amber-500/50 rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto p-5 shadow-2xl space-y-4"
    >
      <div className="flex items-center gap-2.5">
        <Clock className="w-6 h-6 text-amber-400 shrink-0" />
        <div>
          <h2 id={titleId} className="text-base font-bold text-slate-100">
            Welcome Back, Architect
          </h2>
          <p id={descId} className="text-xs text-slate-400">
            Away for {mins} min · {report.certifiedFloorsPerMin.toFixed(1)} certified floors/min
            {' · '}
            {Math.round(report.certifiedSurvivalRate * 100)}% survival
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5 font-mono text-xs">
        <div className="bg-slate-950/80 border border-slate-800 rounded-lg p-2.5">
          <div className="text-slate-400 text-[10px]">XP-EQUIVALENT CLEARS</div>
          <div className="text-amber-300 text-sm font-bold">
            {report.rewardEquivalentClears.toLocaleString(undefined, { maximumFractionDigits: 2 })}
          </div>
        </div>
        <div className="bg-slate-950/80 border border-slate-800 rounded-lg p-2.5">
          <div className="text-slate-400 text-[10px]">XP GAINED</div>
          <div className="text-sky-300 text-sm font-bold">+{report.xpGained.toLocaleString()}</div>
        </div>
        <div className="bg-slate-950/80 border border-slate-800 rounded-lg p-2.5">
          <div className="text-slate-400 text-[10px]">SALVAGE SHARDS</div>
          <div className="text-emerald-300 text-sm font-bold">
            +{report.salvageShardsGained.toLocaleString()}
          </div>
        </div>
        <div className="bg-slate-950/80 border border-slate-800 rounded-lg p-2.5">
          <div className="text-slate-400 text-[10px]">RIFT SHARDS</div>
          <div className="text-purple-300 text-sm font-bold">
            +{report.riftShardsGained.toLocaleString()}
          </div>
        </div>
      </div>

      <div className="text-xs text-slate-400">
        Floors advanced: <strong className="text-slate-200">{report.floorsAdvanced}</strong>
      </div>
      <div className="text-xs text-slate-400 space-y-1">
        <div>
          Loot Filter processed {report.itemRolls} drops:{' '}
          <strong className="text-slate-200">{report.itemsKept} kept</strong>,{' '}
          <strong className="text-slate-200">{report.itemsSalvaged} auto-salvaged</strong>
          {report.uniquesQueued > 0 && (
            <>
              ,{' '}
              <strong className="text-orange-300">
                {report.uniquesQueued} Unique{report.uniquesQueued === 1 ? '' : 's'} queued in
                overflow
              </strong>
            </>
          )}
          {report.itemsLost > 0 && (
            <>
              , <strong className="text-rose-300">{report.itemsLost} lost (bag full)</strong>
            </>
          )}
          .
        </div>
      </div>

      <button
        ref={confirmRef}
        type="button"
        onClick={dismiss}
        className="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs transition cursor-pointer"
      >
        Collect &amp; Resume Rift
      </button>
    </Dialog>
  );
};
