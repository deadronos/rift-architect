# Rift Architect

A 3D isometric idle ARPG where you don't control the hero's movement—you program their **Gambit AI**, **3-Tier Loot Filters**, and **Rift Modifiers**, watching them tear through procedural tabletop-style rifts.

## Features

- **10 Hz Headless Combat Simulation**: Runs in a dedicated Web Worker and streams render snapshots to the 3D viewport. Elapsed-time catch-up covers delayed ticks, with certified offline progress available after longer suspensions.
- **3D Isometric Tabletop Diorama**: Built with React Three Fiber using `<InstancedMesh>` for tiles, walls, pillars, enemies, projectiles, AoE telegraphs, and glowing loot beams, plus procedural miniature animations and an **Eco Mode** toggle (`frameloop="demand"`).
- **Gambit AI Priority Queue**: Pair Skill Gems with tactical Conditions evaluated top-to-bottom every tick (up to 6 slots via Paragon).
- **3-Tier Loot Filter & Crafting Bench**: Unlock rarity auto-salvage (Tier 1), stat-based `AND` keep exceptions (Tier 2), and weighted auto-equip scoring (Tier 3, with Uniques always kept for manual build-crafting).
- **Rift Juicing & Streak Multiplier**: Stack risk/reward modifiers using Rift Shards and build up to `+200%` Drop Quantity on consecutive deathless clears.
- **New Season Prestige, Paragon Tree & Heirloom Vault**: Unlock Prestige at Floor 50, earn permanent Paragon (`floor((MaxFloor - 40)^1.5)`), unlock new Hero classes, and lock 1 equipped item into the Heirloom Vault with its level requirement removed.
- **Offline Progress & Base64 Persistence**: Analytical offline simulation based on your last 3 certified live floor clears, with `localStorage` autosave and Base64 export/import.

## Getting Started

```bash
npm install
npm run dev
```

## Scripts

- `npm run dev` — Start the Vite dev server
- `npm run build` — Type-check and build for production
- `npm test` — Run headless simulation and formula unit tests (Vitest)

## License

MIT © 2026 deadronos — see [LICENSE](./LICENSE).
