# Rift Architect

A 3D isometric idle ARPG where you don't control the hero's movement—you program their **Gambit AI**, **3-Tier Loot Filters**, and **Rift Modifiers**, watching them tear through procedural tabletop-style rifts.

![Rift Architect gameplay screenshot showing the 3D isometric dungeon diorama, combat telemetry log, and Gear & Build workspace](docs/screenshot.png)

## Features

- **10 Hz Headless Combat Simulation**: Runs in a dedicated Web Worker and streams render snapshots to the 3D viewport. Elapsed-time catch-up covers delayed ticks, with certified offline progress available after longer suspensions.
- **3D Isometric Tabletop Diorama**: React Three Fiber renders a seven-mesh Draco-compressed Blender kit with instanced terrain and enemies, batched combat effects, procedural miniature animations, and an **Eco Mode** toggle (`frameloop="demand"`).
- **Gambit AI Priority Queue**: Pair Skill Gems with tactical conditions evaluated top-to-bottom every tick. Use a preset or combine up to three custom predicates with AND (up to 6 slots via Paragon).
- **3-Tier Loot Filter & Crafting Bench**: Unlock rarity auto-salvage (Tier 1), stat-based `AND` keep exceptions (Tier 2), and weighted auto-equip scoring (Tier 3, with Uniques held for manual build-crafting when the bag or claim queue has room). The filter dry run shows why a rule wins and reports items lost to full storage.
- **Rift Juicing & Streak Multiplier**: Stack risk/reward modifiers using Rift Shards and build up to `+200%` Drop Quantity on consecutive deathless clears.
- **New Season Prestige, Paragon Tree & Heirloom Vault**: Unlock Prestige at Floor 50, earn permanent Paragon (`floor((MaxFloor - 40)^1.5)`), unlock new Hero classes, and lock 1 equipped item into the Heirloom Vault with its level requirement removed.
- **Offline Progress & Base64 Persistence**: Analytical offline simulation based on your last 3 certified live floor clears, with `localStorage` autosave and Base64 export/import.

## Getting Started

```bash
npm install
npm run dev
```

## Scripts

Use Node.js 22.12 or newer within the Node 22 LTS line to match CI.

- `npm run dev` — Start the Vite dev server
- `npm run build` — Type-check and build for production
- `npm test` — Run headless simulation and formula unit tests (Vitest)
- `npm run typecheck` — Check types with TypeScript
- `npm run lint` — Run Oxlint
- `npm run format` / `npm run format:check` — Apply or check Oxfmt formatting

Run the production browser smoke tests locally:

```bash
npx playwright install chromium
npm run build -- --base /rift-architect/
npm run test:smoke
```

## Engine architecture

See the [engine module map](docs/engine-map.md) for the tick order, module boundaries, and seeded replay. Use `npm run simulate:rifts -- --seed 58 --count 1000` for headless trials or paired A/B comparisons.

## Performance profiling

**Motion:** Use the header's Motion menu to follow your device setting (System) or choose Reduced or Full. Reduced motion keeps the HUD still, replaces decorative 3D motion with static cues, and fades damage numbers in place. It does not change gameplay speed or Eco Mode.

See the [startup and rendering profile](docs/performance-profiling.md) for the production-build probe, device measurements, and budgets.

## Deploying

GitHub Pages deploys when a `v*` tag is pushed (for example, `v1.0.0`). Tag a commit that already includes the deployment workflow. The workflow tests and builds the game before publishing it to [GitHub Pages](https://deadronos.github.io/rift-architect/).

## Blender Kit

Regenerate `public/models/dungeon_kit.glb` with Blender’s headless runner:

```bash
blender -b -P scripts/build_dungeon_kit.py
npx gltfjsx@6.5.3 public/models/dungeon_kit.glb --types --keepnames --output /tmp/dungeon_kit.tsx
```

On macOS, Blender’s executable is typically at `/Applications/Blender.app/Contents/MacOS/Blender`. The generator embeds the 256 × 256 palette in the GLB. Keep the node and material bindings in `src/components/dungeonKit.ts` in sync with the generated types. The app serves the Draco decoder from its own build assets.

## License

MIT © 2026 deadronos — see [LICENSE](./LICENSE).

### Share builds without sharing your run

Open **Save → Share build codes**. Generate a short code to share Gambits, loot filter settings and
Paragon picks. Codes never include your gear, progress, currencies or unlocked loot tiers. Review a
pasted code before applying: it replaces your Gambit and filter rules and purchases any missing
Paragon picks using your own unspent points. Applying a code never removes a purchased rank.
