import { useId, useState } from 'react';
import {
  exportBuildCode,
  MAX_BUILD_CODE_CHARS,
  reviewBuildCode,
  type BuildReview,
} from '../engine/buildCodes';
import { useGameStore } from '../store/gameStore';

const buttonClass =
  'rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-700 disabled:opacity-40 enabled:cursor-pointer';
const textareaClass =
  'w-full resize-none rounded-md border border-slate-800 bg-slate-950 p-2 text-[11px] font-mono text-slate-100 focus:border-amber-400';

export function BuildCodeSection({
  disabled,
  onApplyingChange,
}: {
  disabled: boolean;
  onApplyingChange: (applying: boolean) => void;
}) {
  const panelId = useId();
  const [expanded, setExpanded] = useState(false);
  const exportId = useId();
  const importId = useId();
  const canWrite = useGameStore((state) => state.saveOwnership.canWrite);
  const importBuild = useGameStore((state) => state.importBuild);
  const [exported, setExported] = useState('');
  const [pasted, setPasted] = useState('');
  const [review, setReview] = useState<Extract<BuildReview, { ok: true }> | null>(null);
  const [status, setStatus] = useState('');
  const [applying, setApplying] = useState(false);

  function generate() {
    try {
      setExported(exportBuildCode(useGameStore.getState().gameState));
      setStatus('');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not generate the build code.');
    }
  }

  function reviewPaste() {
    const result = reviewBuildCode(useGameStore.getState().gameState, pasted);
    setReview(result.ok ? result : null);
    setStatus(result.ok ? '' : result.error);
  }

  async function apply() {
    if (!review || applying) return;
    setApplying(true);
    onApplyingChange(true);
    try {
      const result = await importBuild(pasted, review.cost);
      if (result.ok) {
        setPasted('');
        setExported('');
      }
      setStatus(result.ok ? 'Build applied.' : result.error);
    } catch {
      setStatus('Could not confirm the build import. Review your current build before retrying.');
    } finally {
      setApplying(false);
      onApplyingChange(false);
      setReview(null);
    }
  }

  return (
    <div className="rounded-lg border border-slate-700 bg-slate-950/50 p-3 text-xs text-slate-300">
      <button
        type="button"
        className="cursor-pointer font-semibold text-slate-100"
        aria-expanded={expanded}
        aria-controls={panelId}
        disabled={disabled || applying}
        onClick={() => setExpanded(!expanded)}
      >
        Share build codes
      </button>
      <div id={panelId} hidden={!expanded}>
        {expanded && (
          <div className="mt-2 space-y-3">
            <p>
              Share Gambits, loot filter settings and Paragon picks without sharing your run or
              items. Applying a code replaces your rules and can spend unspent Paragon points.
              Existing ranks and loot tier unlocks are not removed or granted for free.
            </p>
            <div className="space-y-1">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={buttonClass}
                  onClick={generate}
                  disabled={disabled || applying}
                >
                  Generate build code
                </button>
                {exported && (
                  <button
                    type="button"
                    className={buttonClass}
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(exported);
                        setStatus('Build code copied.');
                      } catch {
                        setStatus('Select and copy the build code manually.');
                      }
                    }}
                  >
                    Copy build code
                  </button>
                )}
              </div>
              {exported && (
                <>
                  <label htmlFor={exportId} className="block">
                    Current build code
                  </label>
                  <textarea
                    id={exportId}
                    readOnly
                    rows={2}
                    className={textareaClass}
                    value={exported}
                  />
                </>
              )}
            </div>
            <div className="space-y-1">
              <label htmlFor={importId} className="block">
                Paste a shared build code
              </label>
              <textarea
                id={importId}
                value={pasted}
                maxLength={MAX_BUILD_CODE_CHARS}
                rows={2}
                className={textareaClass}
                disabled={disabled || applying}
                onChange={(event) => {
                  setPasted(event.target.value);
                  setReview(null);
                  setStatus('');
                }}
              />
              <button
                type="button"
                onClick={reviewPaste}
                className={buttonClass}
                disabled={!pasted.trim() || disabled || applying}
              >
                Review build
              </button>
            </div>
            {review && (
              <div className="space-y-2 rounded-md border border-amber-500/40 p-2">
                <p>
                  Replace your rules with {review.gambitCount} Gambits and {review.filterRuleCount}{' '}
                  Tier 2 loot rules. This spends {review.cost} unspent Paragon points.
                </p>
                {review.purchases.length > 0 && (
                  <ul className="list-disc space-y-0.5 pl-4">
                    {review.purchases.map(({ name, rank }) => (
                      <li key={name}>
                        {name}: rank {rank}
                      </li>
                    ))}
                  </ul>
                )}
                <button
                  type="button"
                  onClick={() => void apply()}
                  className={buttonClass}
                  disabled={!canWrite || disabled || applying}
                >
                  {applying ? 'Applying…' : 'Apply build'}
                </button>
                {!canWrite && <p>Only the active save tab can apply the reviewed build.</p>}
              </div>
            )}
            <p role="status" className="text-amber-200">
              {status}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
