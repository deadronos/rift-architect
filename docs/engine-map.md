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
