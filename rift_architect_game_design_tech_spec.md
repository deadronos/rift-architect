# Rift Architect — Game Design & Tech Spec

> **Elevator Pitch:** A 3D isometric idle ARPG where you don't control the hero's movement—you program their **gambit AI**, **loot filters**, and **dungeon modifiers**, watching them tear through procedural tabletop-style rifts.

---

## 1. Core Pillars & Scope

* **Genre:** Idle ARPG / Build-Crafting Automation (zero active clicking or manual movement).
* **Platform:** Desktop Web Browser (TypeScript, React, React Three Fiber).
* **Session Cadence:** 2–5 minute active check-ins (tweaking builds, filters, and rift mods) between 1–12 hour idle runs.
* **Visual Style:** Low-poly isometric tabletop diorama (orthographic 3D camera, crisp lighting, glowing loot beams, readable AoE telegraphs).
* **Anti-Pattern:** No active "clicker" mechanics. Keep the player's hands in the menus theorycrafting builds, not clicking monsters.

---

## 2. Core Loop & Combat Engine

Combat runs on a fixed **10 Hz simulation tick (`100ms`)**, strictly decoupled from the 3D renderer. The hero automatically pathfinds toward the nearest enemy pack, executes skills via a priority queue, and advances to the next floor once the kill quota ($100\%$) and Floor Boss are defeated.

### Hero Stats & Scaling
| Stat | Function |
| :--- | :--- |
| **HP / Armor / Res** | Effective Health Pool (EHP). Armor uses diminishing returns: $DR = \frac{\text{Armor}}{\text{Armor} + 50 \times \text{Floor}}$. |
| **Base DPS** | $\text{Weapon Damage} \times \text{Attack Speed} \times \text{Crit Multiplier}$. |
| **Move / Clear Speed** | Governs travel time between packs (caps idle efficiency). |
| **Magic Find (MF)** | Increases rarity roll weight, not raw drop quantity. |

### Gambit AI (Skill Automation)
Players unlock up to **6 skill slots**. Each slot pairs one **Skill Gem** with one **Condition**, evaluated top-to-bottom every tick:
* `Health Potion` $\rightarrow$ **IF** Hero HP $< 40\%$.
* `Whirlwind` $\rightarrow$ **IF** $\ge 3$ enemies in melee range.
* `Dash` $\rightarrow$ **IF** Boss telegraphs AoE **OR** out of combat for $2\text{s}$.

---

## 3. Loot System & Filter Automation

Loot is the primary progression driver and the core mid-game optimization puzzle.

### Item Tiers
| Tier | Affixes | Role |
| :--- | :--- | :--- |
| **Common / Magic** | 1–2 | Early fodder; primary source of Salvage Shards. |
| **Rare** | 3–4 | Core stat sticks; rollable via crafting bench. |
| **Epic** | 4–5 | Higher stat tiers; can roll skill-level bonuses. |
| **Unique** | Fixed + 1 Effect | Build-defining rule-breakers (e.g., *"Crits trigger Frost Nova"*). |

### Loot Filter Progression
Inventory holds **30 slots** (excess drops are lost if full). Players unlock automation tiers using Salvage Shards:
1. **Tier 1 (Early):** Auto-salvage by rarity (e.g., salvage Common & Magic).
2. **Tier 2 (Mid):** Stat-based exceptions (e.g., *"Keep Rare+ IF Attack Speed $> 12\%$ AND Crit Chance $> 5\%$ "*).
3. **Tier 3 (Late):** Auto-equip scoring via user-defined stat weights (e.g., $\text{Score} = \text{BaseDmg} \times 1.0 + \text{Crit} \times 2.5$). *Note: Unique items must always be equipped manually to prevent trivializing build-crafting.*

---

## 4. Rift Juicing (Risk vs. Reward)

Players spend **Rift Shards** to attach stackable modifiers to their current farming loop:
* **Streak Multiplier:** Each consecutive floor cleared without dying adds $+5\%$ Drop Quantity (capped at $+200\%$).
* **Example Modifiers:**
  * *Volatile Packs:* $+60\%$ Enemy Damage, $+80\%$ Shard Drops.
  * *Dense Floors:* $+50\%$ Pack Size, $+40\%$ XP Gain.
  * *Glass Cannon:* $-50\%$ Hero Max HP, $+150\%$ Unique Drop Weight.
* **Death Penalty:** Hero respawns at the start of the current floor, **Streak resets to $0\%$**, and active Rift Modifiers are cleared.

---

## 5. Progression & Prestige ("New Season")

Monster HP and damage scale exponentially while gear scales polynomially. From Floors 21–50 the per-floor multipliers are 1.105 for HP and 1.065 for damage. Floors 2–20 and 51 onward use 1.18 and 1.135 respectively. See [the progression and inventory benchmark](docs/progression-balance.md) for first-season measurements.

* **Reset Trigger:** Unlocks after clearing Floor 50. Wipes hero level, floor progress, and inventory.
* **Paragon Currency:** Earned via $\lfloor (\text{MaxFloor} - 40)^{1.5} \rfloor$. Spent on a permanent passive tree (extra skill slots, filter logic gates, global multipliers, new Hero classes).
* **The Heirloom Hook:** Before resetting, lock **1 equipped item** into the Heirloom Vault. It carries over into the new season with its level requirement removed, letting players blast through early floors with broken synergies.

---

## 6. 3D Tech Stack & Architecture (R3F + Blender)

### Rendering & Performance
* **Strict Sim/Render Split:** The 10 Hz combat engine lives in pure TypeScript (or a Zustand vanilla store) outside React. R3F's `useFrame` only reads entity transforms and interpolates between ticks.
* **Aggressive Instancing:** Use `<InstancedMesh>` for dungeon tiles, enemies, projectiles, and loot drops to keep draw calls under 10 even with $100+$ active enemies.
* **Idle Eco Mode & Background Tabs:**
  * Run simulation ticks via timestamp deltas (or a Web Worker) so background tab throttling doesn't break combat math.
  * Include an **Eco Mode** toggle (drops canvas to `frameloop="demand"` or pauses 3D rendering) so players can leave the game running for hours without spinning up their GPU.
* **Offline Progress:** Analytical simulation based on average clear speed and survival rate from the last 3 consecutive live floor clears ("certified" farming rate).

### Blender Modular Asset Kit ("Diorama Approach")
To avoid asset scope creep (rigging/weight-painting), treat entities like tabletop miniatures:
* **Single Palette Texture:** Use one $256 \times 256$ color-swatch texture mapped to solid color blocks (or vertex colors). Zero complex UVs or heavy PBR maps.
* **Procedural Animation:** No skeletal armatures for V1. Build characters from separate child meshes (body, head, weapon) and animate them in R3F with math (hopping walk cycles, squash-and-stretch on hit, pivot-based weapon swings).
* **Minimum Viable Kit (7 Meshes):**
  * *Environment:* `Floor_Tile`, `Wall_Segment`, `Pillar`, `Portal_Stairs`.
  * *Entities:* `Hero_Base`, `Mob_Melee`, `Mob_Ranged_Boss` (differentiate variants via scale and material tint).
* **Pipeline:** Export all 7 meshes in a single Draco-compressed `dungeon_kit.glb` and run `npx gltfjsx` to generate typed geometry/material references for instancing.

---

## 7. UI Layout

* **Split-Screen Desktop Layout:**
  * **Left (35–40%):** Live 3D isometric R3F viewport, Eco Mode toggle, DPS/EHP telemetry, Streak counter, and Death/Clear log.
  * **Right (60–65%):** Tabbed workspace (`Gear & Build`, `Gambits`, `Loot Filter`, `Rift Mods`, `Paragon`).
* **Persistence:** Compressed JSON in `localStorage` with Base64 string export/import.

---

## 8. Development Roadmap (V1 Prototype)

1. **Phase 1 — Headless Sim:** Build the 10 Hz TypeScript combat loop, basic hero/mob stats, and floor progression with unit tests or a console/text logger.
2. **Phase 2 — Greybox R3F Viewport:** Wire up an orthographic R3F canvas using `<InstancedMesh>` colored boxes to validate smooth interpolation and $100+$ enemy performance.
3. **Phase 3 — Core Menus:** Implement Inventory, Equipment, Gambit AI rules, and Tier 1 Loot Filter.
4. **Phase 4 — Blender Kit Swap:** 2-hour Blender blockout of the 7-mesh kit, export to `.glb`, and swap out the greybox primitives.
5. **Phase 5 — Meta Loop:** Add Rift Modifiers, Streak multiplier, Prestige/Paragon tree, Heirloom Vault, and Offline Progress.