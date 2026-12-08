import { useState } from 'react';
import { GAMBIT_CONDITIONS } from '../../engine/data';
import {
  defaultGambitPredicate,
  GAMBIT_PRESETS,
  GAMBIT_SUBJECTS,
  MAX_GAMBIT_PREDICATES,
  NUMERIC_COMPARATORS,
  numericGambitSubject,
  type GambitCondition,
  type GambitPredicate,
  type NumericComparator,
} from '../../engine/gambitConditions';
import type { GambitConditionId, GambitSlot } from '../../engine/types';

const fieldClass =
  'min-w-0 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-amber-400';

type ConditionPatch = { conditionId: GambitConditionId } | { condition: GambitCondition };

export function GambitConditionEditor({
  slot,
  index,
  onChange,
}: {
  slot: GambitSlot;
  index: number;
  onChange: (patch: ConditionPatch) => void;
}) {
  const [draft, setDraft] = useState<GambitCondition | undefined>(slot.condition);
  const conditions = draft?.all;
  const hasChanges = Boolean(draft && JSON.stringify(draft) !== JSON.stringify(slot.condition));
  function replacePredicate(predicateIndex: number, predicate: GambitPredicate) {
    if (!conditions) return;
    setDraft({
      all: conditions.map((current, i) => (i === predicateIndex ? predicate : current)),
    });
  }

  return (
    <div className="min-w-0 flex-[1.4] basis-44 space-y-2">
      <label className="block">
        <span className="block text-[10px] uppercase tracking-wider text-slate-500 mb-0.5">
          Condition
        </span>
        <select
          aria-label={`Gambit ${index + 1} condition`}
          className={`${fieldClass} w-full`}
          value={conditions ? 'custom' : slot.conditionId}
          onChange={(event) => {
            const choice = event.target.value;
            if (choice === 'custom') setDraft(GAMBIT_PRESETS[slot.conditionId]);
            else {
              setDraft(undefined);
              onChange({ conditionId: choice as GambitConditionId });
            }
          }}
        >
          {Object.values(GAMBIT_CONDITIONS).map((preset) => (
            <option key={preset.id} value={preset.id}>
              {preset.label}
            </option>
          ))}
          <option value="custom">Custom condition</option>
        </select>
      </label>
      {conditions && (
        <fieldset
          key={conditions.length}
          className="min-w-0 rounded-lg bg-slate-900/50 px-2 pb-2 space-y-1.5"
        >
          <legend className="text-[11px] text-slate-300 px-1">All conditions must match</legend>
          {conditions.length === 0 && (
            <p className="text-xs text-slate-400">No conditions: always.</p>
          )}
          {conditions.map((predicate, i) => {
            const definition = numericGambitSubject(predicate.subject);
            const label = `Gambit ${index + 1}, condition ${i + 1}`;
            return (
              <div key={i} className="flex flex-wrap gap-1 items-baseline">
                {i > 0 && <span className="text-[10px] text-amber-300">AND</span>}
                <select
                  aria-label={`${label} subject`}
                  className={`${fieldClass} flex-1 max-w-full`}
                  value={predicate.subject}
                  onChange={(event) =>
                    replacePredicate(
                      i,
                      defaultGambitPredicate(event.target.value as GambitPredicate['subject']),
                    )
                  }
                >
                  {(Object.keys(GAMBIT_SUBJECTS) as GambitPredicate['subject'][]).map((id) => (
                    <option key={id} value={id}>
                      {GAMBIT_SUBJECTS[id].label}
                    </option>
                  ))}
                </select>
                {definition && typeof predicate.value === 'number' ? (
                  <>
                    <select
                      aria-label={`${label} comparator`}
                      className={fieldClass}
                      value={predicate.comparator}
                      onChange={(event) =>
                        replacePredicate(i, {
                          ...predicate,
                          comparator: event.target.value as NumericComparator,
                        })
                      }
                    >
                      {NUMERIC_COMPARATORS.map((comparator) => (
                        <option key={comparator}>{comparator}</option>
                      ))}
                    </select>
                    <input
                      key={predicate.subject}
                      aria-label={`${label} threshold${definition.percent ? ' (%)' : ''}`}
                      className={`${fieldClass} w-20`}
                      type="number"
                      min={0}
                      max={definition.percent ? 100 : definition.max}
                      step={definition.percent ? 'any' : 1}
                      defaultValue={
                        definition.percent
                          ? Number((predicate.value * 100).toFixed(4))
                          : predicate.value
                      }
                      onChange={(event) => {
                        const field = event.currentTarget;
                        if (!field.validity.valid || field.value === '') return;
                        const value = field.valueAsNumber / (definition.percent ? 100 : 1);
                        if (Number.isFinite(value)) replacePredicate(i, { ...predicate, value });
                      }}
                      onBlur={(event) => {
                        const field = event.currentTarget;
                        if (!field.validity.valid || field.value === '')
                          field.value = field.defaultValue;
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') event.currentTarget.blur();
                      }}
                    />
                    {definition.percent && (
                      <span aria-hidden="true" className="text-xs text-slate-300">
                        %
                      </span>
                    )}
                  </>
                ) : typeof predicate.value === 'boolean' ? (
                  <select
                    aria-label={`${label} value`}
                    className={fieldClass}
                    value={String(predicate.value)}
                    onChange={(event) =>
                      replacePredicate(i, {
                        ...predicate,
                        value: event.target.value === 'true',
                      })
                    }
                  >
                    <option value="true">Yes</option>
                    <option value="false">No</option>
                  </select>
                ) : null}
                <button
                  type="button"
                  aria-label={`Remove ${label}`}
                  className="rounded px-1.5 py-1 text-slate-400 hover:text-rose-300"
                  onClick={() => setDraft({ all: conditions.filter((_, n) => n !== i) })}
                >
                  ×
                </button>
              </div>
            );
          })}
          <button
            type="button"
            disabled={conditions.length === MAX_GAMBIT_PREDICATES}
            className="text-xs text-amber-300 disabled:text-slate-500"
            onClick={() => setDraft({ all: [...conditions, defaultGambitPredicate('hero_hp')] })}
          >
            {conditions.length === 0 ? '+ Condition' : '+ AND'}
          </button>
          <button
            type="button"
            disabled={!hasChanges}
            className="ml-3 text-xs font-semibold text-emerald-300 disabled:text-slate-500"
            onClick={() => {
              if (draft) onChange({ condition: draft });
            }}
          >
            {hasChanges ? 'Apply condition' : 'Condition applied'}
          </button>
        </fieldset>
      )}
    </div>
  );
}
