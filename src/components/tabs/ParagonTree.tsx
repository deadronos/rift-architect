import { useState } from 'react';
import { Check, CircuitBoard, Lock, Sparkles, Swords, Users } from 'lucide-react';
import { PARAGON_NODES, type ParagonNodeDef } from '../../engine/data';
import {
  getParagonNodeCost,
  getParagonNodeStatus,
  hasParagonPrerequisite,
} from '../../engine/stats';
import type { GameState, ParagonNodeId } from '../../engine/types';

const branches = [
  { category: 'automation', title: 'Automation', icon: CircuitBoard },
  { category: 'power', title: 'Power', icon: Swords },
  { category: 'class', title: 'Classes', icon: Users },
] as const;

// Nodes span two of the four columns. Starting columns 1, 2, and 3 center them at 25%, 50%, and 75%.
const positions: Record<ParagonNodeId, { row: number; column: number }> = {
  filter_logic_gate: { row: 1, column: 2 },
  extra_skill_slot: { row: 2, column: 2 },
  global_damage: { row: 1, column: 2 },
  global_ehp: { row: 2, column: 1 },
  clear_speed: { row: 2, column: 3 },
  global_mf: { row: 3, column: 1 },
  starting_shards: { row: 1, column: 2 },
  unlock_arcanist: { row: 2, column: 1 },
  unlock_shadowblade: { row: 2, column: 3 },
};

const statusLabels = {
  available: 'Available',
  locked: 'Locked',
  maxed: 'Maxed',
  unaffordable: 'Need points',
};

const statusColors = {
  available: 'text-amber-300',
  locked: 'text-slate-400',
  maxed: 'text-emerald-300',
  unaffordable: 'text-indigo-300',
};

type Progress = Pick<GameState, 'paragonPoints' | 'paragonRanks'>;

function NodeDetails({
  node,
  progress,
  onBuy,
}: {
  node: ParagonNodeDef;
  progress: Progress;
  onBuy: (id: ParagonNodeId) => void;
}) {
  const status = getParagonNodeStatus(node, progress);
  const rank = progress.paragonRanks[node.id] ?? 0;
  const cost = getParagonNodeCost(node.id, rank);
  const prerequisite = node.prerequisite;
  const parent = prerequisite && PARAGON_NODES.find(({ id }) => id === prerequisite.nodeId);
  const actionLabel = {
    available: `Upgrade for ${cost} Paragon`,
    locked: 'Prerequisite required',
    maxed: 'Maxed',
    unaffordable: `Need ${cost} Paragon`,
  }[status];

  return (
    <div id={`paragon-details-${node.category}`} className="mt-2 border-t border-slate-700/70 pt-3">
      <div aria-live="polite">
        <h5 className="text-sm font-semibold text-slate-100">{node.name}</h5>
        <p className="mt-1 text-xs leading-relaxed text-slate-300">{node.description}</p>
        {status !== 'maxed' && prerequisite && parent && (
          <p className="mt-2 text-xs text-slate-400">
            Requires {parent.name} rank {prerequisite.rank}. Current rank:{' '}
            {progress.paragonRanks[parent.id] ?? 0}.
          </p>
        )}
      </div>
      <button
        type="button"
        onClick={() => onBuy(node.id)}
        disabled={status !== 'available'}
        className="mt-3 min-h-10 w-full rounded-md bg-amber-400 px-2 py-2 text-xs font-bold text-slate-950 transition-colors hover:bg-amber-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:bg-slate-800 disabled:text-slate-400"
      >
        {actionLabel}
      </button>
    </div>
  );
}

export function ParagonTree({
  progress,
  onBuy,
}: {
  progress: Progress;
  onBuy: (id: ParagonNodeId) => void;
}) {
  const [selectedId, setSelectedId] = useState<ParagonNodeId>('filter_logic_gate');

  return (
    <section className="@container rounded-xl border border-slate-800 bg-slate-900/60 p-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
          <Sparkles aria-hidden="true" className="size-4 text-amber-400" /> Permanent Paragon Tree
        </h3>
        <div className="rounded-full border border-amber-500/40 bg-amber-500/15 px-3 py-1 font-mono text-xs text-amber-300">
          Available Paragon:{' '}
          <strong aria-live="polite">{progress.paragonPoints.toLocaleString()}</strong>
        </div>
      </div>

      <div className="grid gap-3 @min-[46rem]:grid-cols-3 @min-[46rem]:items-start">
        {branches.map(({ category, title, icon: Icon }) => {
          const nodes = PARAGON_NODES.filter((node) => node.category === category).sort(
            (a, b) => positions[a.id].row - positions[b.id].row,
          );
          const selected = nodes.find((node) => node.id === selectedId);
          const rows = Math.max(...nodes.map((node) => positions[node.id].row));

          return (
            <section
              key={category}
              aria-labelledby={`paragon-${category}`}
              className="min-w-0 rounded-lg border border-slate-700/60 bg-slate-950/60 p-3"
            >
              <h4
                id={`paragon-${category}`}
                className="flex items-center gap-2 text-xs font-semibold tracking-wider text-indigo-200 uppercase"
              >
                <Icon aria-hidden="true" className="size-4 text-indigo-300" /> {title}
              </h4>
              <div className="relative mt-2 grid auto-rows-[5.5rem] grid-cols-4">
                <svg
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 h-full w-full"
                  viewBox={`0 0 100 ${rows * 100}`}
                  preserveAspectRatio="none"
                >
                  {nodes.map((node) => {
                    if (!node.prerequisite) return null;
                    const from = positions[node.prerequisite.nodeId];
                    const to = positions[node.id];
                    const active = hasParagonPrerequisite(node, progress.paragonRanks);
                    return (
                      <line
                        key={node.id}
                        x1={from.column * 25}
                        y1={from.row * 100 - 50}
                        x2={to.column * 25}
                        y2={to.row * 100 - 50}
                        vectorEffect="non-scaling-stroke"
                        className={active ? 'stroke-amber-500/80' : 'stroke-slate-600'}
                        strokeWidth={2}
                        strokeDasharray={active ? undefined : '4 3'}
                      />
                    );
                  })}
                </svg>
                {nodes.map((node) => {
                  const { column, row } = positions[node.id];
                  const rank = progress.paragonRanks[node.id] ?? 0;
                  const status = getParagonNodeStatus(node, progress);
                  const isSelected = selectedId === node.id;

                  return (
                    <button
                      key={node.id}
                      type="button"
                      aria-pressed={isSelected}
                      aria-controls={isSelected ? `paragon-details-${category}` : undefined}
                      onClick={() => setSelectedId(node.id)}
                      style={{ gridColumn: `${column} / span 2`, gridRow: row }}
                      className={`relative flex min-h-16 w-[calc(100%-0.5rem)] max-w-48 cursor-pointer flex-col items-center justify-center gap-1 place-self-center rounded-lg border bg-slate-950 px-1.5 py-1.5 text-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 ${
                        isSelected ? 'border-amber-400' : 'border-slate-700 hover:border-indigo-300'
                      }`}
                    >
                      <span className="text-xs leading-tight font-semibold text-slate-100">
                        {node.name}
                      </span>
                      <span
                        className={`flex flex-wrap items-center justify-center gap-x-1.5 text-[10px] ${statusColors[status]}`}
                      >
                        {status === 'locked' && <Lock aria-hidden="true" className="size-2.5" />}
                        {status === 'maxed' && <Check aria-hidden="true" className="size-2.5" />}
                        {statusLabels[status]}
                        <span className="font-mono">
                          {rank}/{node.maxRank}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>

              {selected && <NodeDetails node={selected} progress={progress} onBuy={onBuy} />}
            </section>
          );
        })}
      </div>
    </section>
  );
}
