# Startup and rendering performance

## Reproduce the profile

Use the repository's supported Node 22 release and a headed Chrome window on a physical GPU. Keep Chrome in the foreground and hold the viewport size, device pixel ratio, power mode and display refresh rate constant across builds. Close GPU-intensive work during the samples.

```sh
npm ci
npm run build -- --manifest
node scripts/profile-startup.mjs > /tmp/rift-profile.json
```

The probe serves the production output over loopback HTTP on a free port, opens a disposable Chrome profile, and runs three navigations with HTTP cache disabled and an empty save. It keeps the Chrome process alive across the three navigations. Use `PROFILE_CHROME` for another Chrome executable, `PROFILE_RUNS` to change the number of navigations, and `PROFILE_SAMPLE_MS` to change the three-second scene sampling windows. Point `PROFILE_DIST` at another production build to compare it with the same probe and browser setup. For the Pages route, build with `npm run build -- --manifest --base=/rift-architect/` and set `PROFILE_BASE=/rift-architect/` when running the probe. Set `PROFILE_THROTTLE=1` for Chrome network emulation at 150 ms RTT, 1.6 Mbit/s down and 750 kbit/s up. Throttled runs report startup timing and omit cumulative byte cutoffs because the local server can finish writing before the browser finishes receiving.

The report records these checkpoints and metrics:

- **Shell payload** sums the gzip bodies of the HTML, CSS and synchronous entry-JS graph from the Vite manifest. The probe also reports the complete responses served by useful paint and by the first worker checkpoint, which can include a viewport request made in parallel.
- **Useful paint** is the later of Chrome's First Contentful Paint and the first paint opportunity after a visible Save button appears. **Worker readiness** is the first simulation checkpoint received on the main thread.
- **Bytes to first 3D frame** sums the gzip bodies of responses completed by the first non-clear WebGL draw. The draw timestamp measures submission to WebGL. Use Chrome's Performance filmstrip when you need the exact first composited frame.
- **Frame intervals and draw calls** group WebGL draw submissions by animation-frame timestamp. The probe reports p50/p95 submission intervals and p50/max calls per frame. Use a Chrome Performance or GPU trace for GPU execution time.
- **Crowded scene** replaces the presentation snapshot's enemies with 90 melee and 30 ranged units on a fixed grid. The probe checks both instance batches reach WebGL. The live worker continues to drive the scene and other combat effects. Pause and Eco samples begin after a 750 ms settling period.

The static server gzips all local build assets in memory before profiling. Byte totals count complete local response bodies and exclude headers and externally hosted fonts, which the probe blocks. Network timings represent loopback, and timing samples include browser instrumentation overhead. Use a Chrome Network capture for actual CDN transfer sizes. For mobile latency and frame pacing, profile on a physical phone using remote debugging with a clean site-data state, the same startup checkpoints, and the same foreground, crowded, Pause and Eco scenarios. Record the device, browser, GPU, DPR and conditions with those results.

## Baseline

Baseline commit `a468c1c`, measured on an Apple M4 Mac mini (24 GB RAM), headed Chrome 144.0.7559.133 on the ANGLE Apple Metal renderer, 60 Hz display, 1280 × 813 CSS pixel viewport, DPR 1. Three empty-save navigations, with three seconds per scene state. Byte sizes use decimal kB and timings use the median with the range in parentheses.

The first-draw payload included the 382.58 kB entry JS, 20.49 kB simulation worker, 27.80 kB GLB, and 75.10 kB Draco WASM plus wrapper. The separate JavaScript decoder fallback had no requests on this browser.

Neither iOS nor Android tools found a connected physical phone during this capture. Mobile timing and frame pacing are unverified.

## Milestone 5 verification

The combined result used the tree from shell/failure-isolation commit `5c4f133` (#35 and #36) and render scheduling commit `2a3a5f6` (#38), integrated locally as `a7dca69`. It was built with `npm run build -- --base /rift-architect/ --manifest` and profiled using `PROFILE_BASE=/rift-architect/`. Conditions matched the baseline device and browser. The baseline build used the root URL.

| Startup measurement | Baseline | Combined M5 |
| --- | ---: | ---: |
| Required shell, gzip | 392.36 kB | 120.17 kB |
| Completed responses by useful paint, gzip | 412.85 kB (412.85–515.75) | 408.45 kB |
| Completed responses by first 3D draw, gzip | 515.75 kB | 511.34 kB |
| Useful paint | 92 ms (76–208) | 60 ms (60–132) |
| First worker checkpoint | 73 ms (72–144) | 60 ms (47–128) |
| First WebGL draw | 391 ms (391–472) | 378 ms (374–452) |

The required shell fell by 69.4%. On loopback the viewport request can complete by useful paint because it runs in parallel. The split moves the viewport off the shell's synchronous import graph, while the total payload required for the first 3D draw fell by 0.9%.

| Render measurement | Baseline | Combined M5 |
| --- | ---: | ---: |
| Running, p95 frame interval across runs | 17.1–17.5 ms | 17.3–17.4 ms |
| Running, maximum draw calls per frame | 9 | 9 |
| 120-enemy fixture, p95 frame interval across runs | 17.1–17.3 ms | 17.3–17.5 ms |
| 120-enemy fixture, maximum draw calls per frame | 9 | 9 |
| Settled Pause, frames with draws per three seconds | 180 | 0 |
| Settled Eco, frames with draws per three seconds | 0 | 0 |

Under the 150 ms RTT, 1.6 Mbit/s down, 750 kbit/s up profile, useful paint arrived 1.36 s earlier and the first worker checkpoint arrived 1.37 s earlier. The first 3D draw took 132 ms longer at the median.

| Throttled startup measurement | Baseline | Combined M5 |
| --- | ---: | ---: |
| Useful paint | 2,344 ms (2,344–2,432) | 980 ms (960–1,036) |
| First worker checkpoint | 2,331 ms (2,326–2,379) | 958 ms (949–991) |
| First WebGL draw | 3,214 ms (3,210–3,286) | 3,346 ms (3,344–3,408) |

## Performance budgets

Use these acceptance budgets for the production Pages-base build. Timing and frame-interval budgets apply to the reference M4 and headed Chrome setup above. Use the median of three fresh navigations for startup and the worst of three windows for steady rendering.

| Measurement | Budget |
| --- | ---: |
| Required shell HTML/CSS/JS | ≤130 kB gzip |
| Required shell plus simulation worker | ≤155 kB gzip |
| Completed local responses by first 3D draw | ≤535 kB gzip |
| Loopback useful paint | ≤150 ms |
| Loopback first WebGL draw | ≤600 ms |
| Throttled useful paint and first worker checkpoint | ≤1.2 s each |
| Throttled first WebGL draw | ≤3.7 s |
| Running and 120-enemy fixture p95 frame interval at 60 Hz | ≤20 ms |
| Maximum WebGL draws per frame with 120 enemies | <10 |
| Settled foreground Pause and Eco | 0 frames with draws in each 3 s window |

The <10 draw-call limit comes from the [design spec](../rift_architect_game_design_tech_spec.md). Review budget changes alongside fresh measurements on the reference setup. Collect physical-device data before establishing a mobile frame-time budget.

## Reproduce the kit comparison

Use the same app build for both sides. Copy the build to a temporary directory, copy `scripts/build_dungeon_kit.py` there and direct its `OUT` to the copied build's `models/dungeon_kit.glb`. Export once with the checked-in Draco settings and once with `export_draco_mesh_compression_enable=False`. Run the probe against each copy and confirm the same scene renders. Compare the total first-draw payload and timing alongside the GLB and decoder rows. Check whether the decoder is requested before comparing the model sizes.

For the baseline comparison, Blender 5.3.0 Beta reproduced the tracked Draco GLB byte for byte. The uncompressed export retained the same seven meshes and embedded palette and reached the first WebGL draw and both crowded enemy batches in all three runs.

| Baseline kit comparison | Draco | No geometry compression |
| --- | ---: | ---: |
| GLB on disk | 36,252 B | 250,632 B |
| GLB over gzip | 27,803 B | 40,669 B |
| Decoder requests over gzip | 75,095 B | 0 B |
| Total through first 3D draw over gzip | 515,745 B | 453,516 B |
| First WebGL draw, median (range) | 391 ms (391–472) | 396 ms (389–483) |
| Crowded draw calls, maximum per frame | 9 | 9 |

The plain GLB plus HTTP gzip reduced first-3D payload by 62,229 B (12.1%). The local timing ranges overlap. The [live Pages model](https://deadronos.github.io/rift-architect/models/dungeon_kit.glb) returned HTTP gzip for the existing Draco asset during this capture. Confirm the same content encoding and measure the codec comparison on throttled Pages-equivalent delivery and a physical phone before changing the shipped asset.
