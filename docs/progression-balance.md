# First-season progression and loot benchmark

Run `npm run --silent benchmark:balance > balance.json` after installing dependencies. For the holdout runs, use `npm run --silent benchmark:balance -- 6 7 8`. The output includes each portal clear's duration and deaths, cumulative checkpoints at 5, 60 and 120 game minutes, and elapsed time and deaths at Floor 50. To reproduce the baseline, copy the two benchmark scripts into a checkout of `8073bee`, install its dependencies and run `node scripts/benchmark-balance.mjs` there.

## Progression

Each policy starts a fresh Vanguard on the same seeds and runs for two simulated hours at the engine's fixed 10 Hz. A run that has yet to reach a milestone when time expires is right-censored. Both active policies inspect the bag every 15 game seconds and use the same equip, salvage, Tier 1 unlock and overflow actions as the UI. They hold level-locked items and bulk salvage eligible non-Unique gear they did not equip.

- **Unattended** keeps starter gear and the default Gambits.
- **Basic** selects equippable items by the default loot-filter stat weights and keeps the default Gambits.
- **Intentional** configures the three available Gambit slots before combat. In priority order, it uses Health Potion below 65% HP, Chain Lightning in combat and Execute with an enemy in melee range. At each check-in it compares equippable gear by projected DPS × EHP × (1 + 0.1 × skill levels) × √move speed. The score is a repeatable approximation of weighing visible stats. The policy makes no decisions from pending attacks or unseen loot. It has no crafted gear, farming, Paragon or Rift modifiers.

Reaching Floor 50 satisfies the current prestige check (`maxFloorThisSeason >= 50`). Clearing Floor 50 is a separate event recorded in the JSON. Current GameState starts at Floor 1. Reported floor is the floor entered at the checkpoint.

The #44 audit reported basic-policy floors 21–25 at 5 minutes and 34–37 at 60 minutes. The exact seeds, gear rules and audit harness were unavailable. Our pre-tuning basic control reached 19–23 and 32–36 with seeds 1–5, which overlaps both historical ranges. Treat the comparison between our paired before/after runs as the controlled result.

Each checkpoint gives the range across seeds 1–5 as **floor / cumulative deaths**. Times to reach Floor 50 show the range and median for observed runs.

| Curve | Policy | 5 min | 60 min | 120 min | Floor 50 reached | Time to Floor 50 (median) | Deaths to Floor 50 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Baseline | Unattended | 11 / 2–4 | 16–17 / 188–219 | 17–18 / 433–481 | 0/5 | Censored at 120:00 | — |
| Baseline | Basic | 19–23 / 0 | 32–36 / 146–212 | 33–39 / 333–547 | 0/5 | Censored at 120:00 | — |
| Baseline | Intentional | 23–25 / 0 | 34–40 / 130–259 | 38–44 / 314–583 | 0/5 | Censored at 120:00 | — |
| Tuned | Unattended | 10–12 / 2–4 | 16–17 / 170–238 | 17–18 / 441–497 | 0/5 | Censored at 120:00 | — |
| Tuned | Basic | 19–23 / 0 | 50–55 / 58–121 | 52–57 / 222–454 | 5/5 | 23:40–55:11 (31:39) | 0–70 |
| Tuned | Intentional | 23–25 / 0 | 53–59 / 39–155 | 53–60 / 192–379 | 5/5 | 17:41–24:56 (20:12) | 0 |

The tuned intentional policy reached Floor 50 sooner on every paired seed and cleared Floor 50 itself on every run. The basic policy reached eligibility on all five seeds and incurred up to 70 deaths along the way. Intentional reached eligibility with zero deaths on all five. Both builds still encounter substantial resistance after Floor 50, while the unattended policy remains below Floor 20.

Holdout seeds 6–8 also went from zero Floor 50 reaches on the baseline to three intentional reaches (18:23–20:17, all deathless) and three basic reaches (25:04–48:19, 0–65 deaths). All holdout unattended runs were censored.

The runtime keeps the original early growth through Floor 20 and uses 1.105× HP and 1.065× damage per floor through Floor 50. At Floor 51 and up the old per-floor slopes resume. The accumulated taper leaves absolute HP and damage below the original curve after Floor 50 as well. The benchmark covers first-season Vanguard. It gives no estimate of post-prestige or human skill limits.

## First-session inventory

Five separate unattended fresh starts run for 300 game seconds with an empty bag. Saturation is the first tick with 30 items. Overflow is the first normal lost drop or Unique Claim Overflow event. The meaningful upgrade count includes each collected, equippable item once when it first becomes eligible for comparison with the starter loadout at the current hero level. An item qualifies when projected unbuffed DPS or EHP rises by at least 5% and the other falls by at most 5%. This excludes effects that the stat panel cannot quantify and counts choices, not sequential equips.

Tier 1 costs 35 Salvage Shards. Neither build passively affords it during these runs. Projected affordability uses the cash balance plus the salvage value of eligible bag items that fail the upgrade test, excluding Uniques and Heirlooms. This estimate leaves the actual bag untouched.

All times are elapsed game seconds. Columns show baseline → tuned.

| Seed | Bag full | First overflow | Normal drops lost by 300s | Unique drops queued | Upgrade choices | First upgrade | Tier 1 via salvage |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 110 → 132.1 | 111.5 → 146.8 | 50 → 25 | 1 → 0 | 20 → 25 | 23 → 12.6 | 14 → 80.3 |
| 2 | 102.8 → 129.6 | 102.8 → 129.6 | 48 → 29 | 0 → 1 | 19 → 20 | 6.4 → 8.8 | 42.6 → 38.4 |
| 3 | 89.7 → 127.1 | 93.5 → 138.1 | 62 → 34 | 1 → 0 | 21 → 17 | 19.2 → 20.1 | 25.9 → 30.9 |
| 4 | 88.8 → 207.5 | 92.5 → 210.6 | 48 → 12 | 3 → 0 | 22 → 24 | 18.4 → 18.4 | 18.4 → 97.6 |
| 5 | 89.3 → 157.2 | 89.6 → 159.5 | 57 → 38 | 2 → 0 | 21 → 23 | 2.2 → 2.2 | 45.3 → 45.9 |

The audit's 85–107 second saturation range overlaps the local 88.8–110.0 second baseline. Tuned saturation is 127.1–207.5 seconds, and all five runs still fill the bag and lose ordinary loot. The first meaningful choice arrives within 20.1 seconds and Tier 1 is affordable through selective salvage before saturation in all five. In holdout seeds 6–8, saturation improved on all three paired runs, with tuned times of 112.4–141.8 seconds. Tier 1 remained affordable before saturation in all three.

Floors 1–6 now roll 60% of the original base equipment drop expectation. That scale rises by 8 percentage points per floor and reaches 100% on Floor 11. Bosses still guarantee a drop. Rarity weighting, inventory capacity and the #26 Unique Claim Overflow handling continue to use their existing paths. Neither benchmark filled the Unique Claim Overflow queue. The targeted loot and persistence tests cover the full-bag Unique behavior.
