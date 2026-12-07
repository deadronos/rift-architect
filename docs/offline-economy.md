# Offline economy benchmarks

Run `node scripts/benchmark-offline-economy.mjs` after `npm ci`. The JSON compares one deterministic progression run at the early, mid and late checkpoints (Push floors 5, 17 and 30). These are positions in the pre-prestige curve. The baseline seed stalled at floor 35 when targeting floor 45.

The harness starts a stock Vanguard with seed 46 and runs the normal 10 Hz engine. At each Push clear it equips level-eligible upgrades using the in-game stat weights, salvages remaining non-Uniques and attempts to unlock the common-item filter. At each checkpoint it saves the Push state, then branches with seed 460, switches to the last cleared floor and completes three Farm certifications. From that Farm save, it plays exactly one and twelve hours at 1× with seed 461, without further manual gear changes or spending. Each offline case uses the worker driver's normal initialization and saved checkpoint after an export/import round trip, with seed 462. Push and Farm use their own live certificates from that checkpoint. The harness verifies that each report matches the saved XP, currency and floor changes. It counts collected drops on the live side and generated rolls before the Loot Filter on the offline side.

## Budgets

| Mode | XP | Rift Shards | Item rolls | Salvage Shards |
| --- | ---: | ---: | --- | --- |
| Push | 20% | 10% | 15%, up to 18 per return | Actual Loot Filter proceeds from those rolls |
| Farm | 40% | 20% | 30%, up to 36 per return | Actual Loot Filter proceeds from those rolls |

Shares apply to the observed rate across three live certificates, with the existing survival adjustment. The first hour uses these shares and the next eleven hours run at one-quarter of these shares. A 12-hour return thus pays for up to 3.75 hours at the first-hour rate. The estimator requires enough time for at least one full certified clear. It multiplies XP, Rift Shards and item quantity independently, rounds down payouts and uses the old 0.8 items per clear estimate when a legacy certificate lacks a drop count. Crediting both historically observed Salvage Shards and the simulated drops' salvage paid twice for the same source. The item cap bounds salvage exposure and limits full-bag losses. When the Loot Filter is active, rejected drops and eligible displaced gear pay their usual salvage value. Uniques remain eligible for the existing overflow queue.

The report's XP-equivalent clears are the multiplier applied to a certified clear's average XP. The actual Push advances use the original survival-adjusted time and HP scaling, with a ceiling of three floors past live certification. They leave live certifications and eligible Farm floors intact. Offline item levels use the highest matching certified floor even after an offline advance. Existing certificates can reflect XP, Rift Shards and item quantity earned with live Rift modifiers. Those observed receipts remain in the three-clear average until newer live clears replace them. The analytical reward path applies no new bonuses based on active or queued modifiers.

## Results from the Milestone 6 rules

Baseline economics at `8073bee`, with the same benchmark harness, granted 29–85k Rift Shards across the 12-hour samples and advanced Push by three floors at each checkpoint. The early 12-hour Push sample in issue #46 originally reported about 26–39k. This benchmark uses a single seed with full live clears, no active modifiers and its own gear policy, so the historical range and benchmark are distinct observations.

In the table, live items are collected drops and offline items are filtered rolls. The offline result's floor column is XP-equivalent clears / actual floors advanced. Live Farm repeats one floor and the column counts completed clears. The early, mid and late rows pair live Farm floor 4, 16 and 29 with Push floors 5, 17 and 30 respectively.

| Farm floor | Hours | Run | XP | Rift Shards | Salvage Shards | Items | Clears / advances |
| ---: | ---: | --- | ---: | ---: | ---: | ---: | --- |
| 4 | 1 | Live Farm | 148160 | 6237 | 6788 | 5945 | 337 |
| 4 | 1 | Offline Push | 26538 | 591 | 24 | 18 | 62.2 / 3 |
| 4 | 1 | Offline Farm | 55566 | 1058 | 56 | 36 | 124.5 / 0 |
| 4 | 12 | Live Farm | 1818380 | 76656 | 87904 | 75355 | 4165 |
| 4 | 12 | Offline Push | 99518 | 2217 | 24 | 18 | 233.4 / 3 |
| 4 | 12 | Offline Farm | 208374 | 3968 | 56 | 36 | 466.9 / 0 |
| 16 | 1 | Live Farm | 521563 | 6968 | 11501 | 5342 | 245 |
| 16 | 1 | Offline Push | 83667 | 573 | 56 | 18 | 45.3 / 3 |
| 16 | 1 | Offline Farm | 212449 | 1413 | 98 | 36 | 98.6 / 0 |
| 16 | 12 | Live Farm | 6437338 | 86043 | 141232 | 66420 | 3011 |
| 16 | 12 | Offline Push | 313754 | 2150 | 56 | 18 | 169.8 / 3 |
| 16 | 12 | Offline Farm | 796684 | 5301 | 98 | 36 | 369.9 / 0 |
| 29 | 1 | Live Farm | 607774 | 2124 | 2570 | 845 | 52 |
| 29 | 1 | Offline Push | 132788 | 279 | 80 | 18 | 12.8 / 3 |
| 29 | 1 | Offline Farm | 220276 | 476 | 140 | 36 | 18 / 0 |
| 29 | 12 | Live Farm | 7641682 | 27147 | 51740 | 16131 | 666 |
| 29 | 12 | Offline Push | 497955 | 1048 | 80 | 18 | 48 / 3 |
| 29 | 12 | Offline Farm | 826035 | 1788 | 140 | 36 | 67.5 / 0 |

Across these checkpoints, one-hour offline XP was 16–22% of live in Push and 36–41% in Farm. Rift Shards were 8–13% in Push and 17–22% in Farm. At twelve hours these ranges fell to 5–7% and 11–13% for XP, and 2–4% and 5–7% for Rift Shards. Early Push fell from 70,946 to 2,217 Rift Shards for twelve hours, with three advances in both cases. Salvage represents actual sampled loot payouts, about 0.3–5.5% of the one-hour live sample here. Over a long return the roll caps hold item processing to the same size even as budgeted XP and Rift Shards continue to accrue.

These comparisons reflect one seeded build and the recorded certificates at each checkpoint. Live farming continues to level the hero and build a streak, and certification records reflect the speed and rewards of the prior few floors, so the configured shares and the measured fractions can differ.
