# Engine module map

`src/engine/simulation.ts` remains the public engine entry point. It re-exports
existing operations and owns the order of the 10 Hz tick: prepare and acquire
a target, run Gambits, move/auto-attack or transition, run enemy/projectile/AoE
phases, then age effects, collect loot, and spawn reinforcements or the boss.

| Module under `src/engine/simulation/` | Owns |
| --- | --- |
| `world.ts` | Ephemeral world shapes, entity IDs, simulation log, and shared movement helpers. |
| `encounter.ts` | Layout and spawning, respawn, floor-mode changes and advancement, pickup accounting. |
| `damage.ts` | Damage and death, unique procs, and on-kill XP, shards and drop generation. |
| `gambits.ts` | Rule conditions, priority order, and skill execution. |
| `hazards.ts` | Enemy turns, swept projectile hits, and telegraph expiration. |
| `progression.ts` | Persistent defaults, Paragon defaults, and prestige resets. |
| `offline.ts` | Certified rates, reward catch-up, and capped offline floor advancement. |

Internal modules import their immediate dependencies, never the public entry
point. Damage can request a respawn; encounter code does not import damage.
A lethal hit replaces the world in-place, and the calling hazard phase returns
early so later phases don't run against the replacement in the same tick.
Keep injected RNG calls and event order intact when moving logic between phases.
`deathRecap.ts` keeps worker-only rolling damage and potion-condition samples keyed
to the current hero. A lethal hit captures the most recent recap before respawn
clears the streak and modifiers; only that recap enters the save and UI checkpoint.

The worker scheduler and messages stay in `simulationDriver.ts` and
`simulation.worker.ts`; render projections stay in `simulationPresentation.ts`.
Saves and the mutation journal still come through `persistence.ts`.

`simulationCharacterization.test.ts` pins seeded boss/portal sequencing, RNG
consumption, lethal-tick short-circuiting, and certified offline outcomes.
The existing worker, navigation, save, and pickup suites cover the narrower
contracts.

## Seeded simulation

`random.ts` owns the persisted Mulberry32 cursor and run-local ID counter.
A fresh game receives an entropy seed once; ticks, loot, crafting, encounter
transitions and offline rewards use its stream. Legacy saves derive a stable
seed from saved progress. Startup reconstructs the transient encounter using
a separate derived stream and temporary IDs, so loading leaves gameplay cursors unchanged;
a save is not an exact mid-fight snapshot. Characterization tests can inject
their original fixture RNG to pin the existing order and number of draws.

Run `npm run simulate:rifts -- --seed 58 --count 1000` for independent trials
of one rift each, or add `--save PATH` to start each trial from an exported
save (the supplied trial seed controls its subsequent rolls). Each trial
clears once or times out after `--max-seconds` of simulated time. Optional
`--gambits` and `--filter` JSON files override those parts of the build.
Paired `--compare-gambits` and/or `--compare-filter` runs both builds against
the same seeds and prints B minus A. Kept includes auto-equipped items;
queued Uniques, losses and salvage (including displaced gear) are counted
separately. The older multi-hour progression benchmark is unchanged.
