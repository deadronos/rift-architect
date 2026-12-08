import { useId, useRef } from 'react';
import { useGameStore } from '../store/gameStore';
import { Dialog } from './Dialog';

const buttonClass =
  'rounded-lg border border-slate-600 px-3 py-2 text-xs font-semibold hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-amber-400';

export function SaveRecoveryDialog() {
  const recovery = useGameStore((s) => s.saveRecovery);
  const resolve = useGameStore((s) => s.resolveSaveRecovery);
  const titleId = useId();
  const descriptionId = useId();
  const title = useRef<HTMLHeadingElement>(null);

  if (!recovery) return null;
  const raw = recovery.kind === 'recovery' ? recovery.raw : null;
  const backup = recovery.kind === 'recovery' ? recovery.backup : null;
  const unavailable = recovery.kind === 'unavailable';

  function exportRaw() {
    if (raw === null) return;
    const url = URL.createObjectURL(new Blob([raw], { type: 'text/plain' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'rift-architect-raw-save.txt';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <Dialog
      onClose={() => {}}
      closeOnEscape={false}
      closeOnBackdrop={false}
      labelledBy={titleId}
      describedBy={descriptionId}
      initialFocusRef={title}
      panelClassName="w-full max-w-md rounded-xl border border-amber-500/50 bg-slate-900 p-5 space-y-4"
    >
      <h2 ref={title} tabIndex={-1} id={titleId} className="font-bold text-amber-200">
        {unavailable ? 'Save storage unavailable' : 'Your save needs recovery'}
      </h2>
      <p className="text-sm text-slate-200" id={descriptionId}>
        {unavailable
          ? 'The browser would not let us read your save. You can play without autosaving in this session or reload after restoring storage access.'
          : 'The primary save is missing or unreadable. Autosave is paused until you choose what to do. Export the raw save first if you want to keep a copy.'}
      </p>
      <div className="flex flex-wrap gap-2">
        {backup && (
          <button type="button" className={buttonClass} onClick={() => resolve('backup')}>
            Load backup
          </button>
        )}
        {raw !== null && (
          <button type="button" className={buttonClass} onClick={exportRaw}>
            Export raw save
          </button>
        )}
        <button type="button" className={buttonClass} onClick={() => resolve('fresh')}>
          {unavailable ? 'Play without autosave' : 'Start a fresh run'}
        </button>
      </div>
    </Dialog>
  );
}
