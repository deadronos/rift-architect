import React, { useEffect, useState } from 'react';
import { Check, Clock, Copy, Download, Trash2, Upload, X } from 'lucide-react';
import { useGameStore } from '../store/gameStore';

export const SaveModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const getExportString = useGameStore((s) => s.getExportString);
  const importSave = useGameStore((s) => s.importSave);
  const hardReset = useGameStore((s) => s.hardReset);

  const [exportText, setExportText] = useState('');
  const [importText, setImportText] = useState('');
  const [copied, setCopied] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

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
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-lg w-full p-5 shadow-2xl space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-100">Save Data — Base64 Export / Import</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-100 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="flex items-center gap-1">
              <Download className="w-3.5 h-3.5" /> Current Save String
            </span>
            <button
              onClick={handleCopy}
              disabled={!exportText || saving}
              className="text-amber-300 hover:text-amber-200 flex items-center gap-1 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied!' : 'Copy'}
            </button>
          </div>
          <textarea
            readOnly
            value={exportText}
            rows={3}
            className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-[11px] font-mono text-slate-300 resize-none"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs text-slate-400 flex items-center gap-1">
            <Upload className="w-3.5 h-3.5" /> Paste Save String to Import
          </label>
          <textarea
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            rows={3}
            placeholder="Paste Base64 save string here..."
            className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-[11px] font-mono text-slate-100 resize-none focus:outline-none focus:border-amber-400"
          />
          <button
            onClick={handleImport}
            disabled={!importText.trim() || saving}
            className="w-full py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-xs transition cursor-pointer"
          >
            Import Save
          </button>
        </div>

        {status && <div className="text-xs text-amber-300 font-medium">{status}</div>}

        <div className="pt-3 border-t border-slate-800 flex items-center justify-between">
          <span className="text-[11px] text-slate-500">Autosaves to localStorage every 5s.</span>
          <button
            disabled={saving}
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
            className="text-xs text-rose-400 hover:text-rose-300 flex items-center gap-1 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" /> Hard Reset
          </button>
        </div>
      </div>
    </div>
  );
};

export const OfflineProgressModal: React.FC = () => {
  const report = useGameStore((s) => s.offlineReport);
  const dismiss = useGameStore((s) => s.dismissOfflineReport);

  if (!report) return null;

  const mins = Math.round(report.elapsedSeconds / 60);

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-amber-500/50 rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4">
        <div className="flex items-center gap-2.5">
          <Clock className="w-6 h-6 text-amber-400" />
          <div>
            <h2 className="text-base font-bold text-slate-100">Welcome Back, Architect</h2>
            <p className="text-xs text-slate-400">
              Away for {mins} min · {report.certifiedFloorsPerMin.toFixed(1)} certified floors/min
              {' · '}
              {Math.round(report.certifiedSurvivalRate * 100)}% survival
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 font-mono text-xs">
          <div className="bg-slate-950/80 border border-slate-800 rounded-lg p-2.5">
            <div className="text-slate-400 text-[10px]">FARMING CLEARS</div>
            <div className="text-amber-300 text-sm font-bold">{report.floorsSimulated}</div>
          </div>
          <div className="bg-slate-950/80 border border-slate-800 rounded-lg p-2.5">
            <div className="text-slate-400 text-[10px]">XP GAINED</div>
            <div className="text-sky-300 text-sm font-bold">
              +{report.xpGained.toLocaleString()}
            </div>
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
        <div className="text-xs text-slate-400">
          Loot Filter processed drops:{' '}
          <strong className="text-slate-200">{report.itemsKept} kept</strong>,{' '}
          <strong className="text-slate-200">{report.itemsSalvaged} auto-salvaged</strong>.
        </div>

        <button
          onClick={dismiss}
          className="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs transition cursor-pointer"
        >
          Collect & Resume Rift
        </button>
      </div>
    </div>
  );
};
