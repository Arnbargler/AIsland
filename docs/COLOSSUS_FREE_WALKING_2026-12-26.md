# Colossus free outdoor walking benchmarks — 2026-12-26

## Decision and intended city scale

The user accepted the results and explicitly requested that we **leave movement alone for now**. The likely finished simulation population is roughly **1,000–2,000 residents, with natural fluctuations from future births and deaths**, plus a few hundred cars and other vehicles. This is an intended scale, not an enforced population cap, a vehicle limit, a fertility policy or a promise of full-game capacity. Keep the existing experimental settings, stress limits, fixed-step pacing and collision/traffic policies unchanged. Natural congestion and imperfect individual resolution are acceptable; do not impose caps on venue entry, force movement or add watchdogs to eliminate it.

Use approximately 1,000 residents for routine development, 2,500 for an above-target mixed-city test, 5,000 for larger stress and 10,000 for extreme stress. Focus subsequent work on resident life and behaviour, subject to discussion/approval of each slice, rather than further movement tuning. Future schedules, sleeping, working and seated/vehicle activity are expected to reduce the constantly-moving population; the actual savings must be measured when implemented.

## Source and conditions

User-provided `free-walking-bench.json`, generated on Colossus at 2026-12-26 16:05:03 UTC, following the [free outdoor walking implementation](https://github.com/Arnbargler/AIsland/commit/c4d5dfeebdf88be4920a3a43b1529cd2324abaa5). The raw benchmark JSON does not embed a commit SHA, so the implementation link is the conversational deployment context, not a verified build identifier.

- AMD Ryzen AI 9 HX PRO 370 with Radeon 890M, 24 logical cores, 30,587,166,720 bytes reported RAM, Node v22.22.1.
- Seed 42, 1,000 × 1,000 m street city, 50 shops, 64 homes, 500 cars, 50 buses, distributed traffic.
- Free outdoor walking, pedestrian recovery, resident identity and live shop activities enabled.
- Fixed 60 Hz simulated physics, configured 30 Hz publication; raw headless bench, not live publication/rendering, one repeat per population. 10 simulated seconds warmup (600 ticks), 60 measured simulated seconds (3,600 ticks); outcome counters include warmup through tick 4,200.
- No inference activity measurement or live LAN/client timing in this file.

Reproduce with:

```sh
npm run bench -- --raw=1 --counts=1000,2500,5000,10000 --layout=streets --shops=50 --homes=64 --cars=500 --buses=50 --activities=1 --residents=1 --traffic-distribution=distributed --pedestrian-recovery=1 --free-walking=1 --seconds=60 --warmup=10 --repeats=1 --output=free-walking-bench.json
```

## Kernel timing and headroom

| Measurement | 1,000 | 2,500 | 5,000 | 10,000 |
| --- | ---: | ---: | ---: | ---: |
| Mean step (ms) | 1.808 | 3.621 | 7.165 | 15.897 |
| p50 (ms) | 1.746 | 3.532 | 7.061 | 15.582 |
| p95 (ms) | 2.146 | 3.985 | 8.008 | 17.885 |
| p99 (ms) | 2.599 | 6.668 | 8.682 | 19.243 |
| Max (ms) | 5.206 | 10.030 | 26.303 | 32.942 |
| Mean step / 16.67 ms budget | 10.9% | 21.7% | 43.0% | 95.4% |
| Raw ticks per wall second | 552.90 | 276.17 | 139.57 | 62.90 |
| Measured wall seconds | 6.51 | 13.04 | 25.79 | 57.23 |
| Final RSS (MiB) | 247.7 | 254.6 | 279.2 | 327.4 |
| Final invariant check | Pass | Pass | Pass | Pass |

At 2,500 Sims, the mean step uses about 21.7% of the 60 Hz budget and p99 is 6.668 ms. At 5,000 the mean uses 43.0% (about 57% mean-step headroom), though a rare step exceeded the 16.67 ms deadline. At 10,000, mean uses 95.4% of budget; p95 and p99 exceed it. Raw throughput is not a sustained real-time LAN capacity guarantee. These results are much faster than the shared development-host sample in [FREE_WALKING](FREE_WALKING.md), but different host/runtime, durations and warmup mean that cross-machine timing is not a matched algorithm A/B. The 2,500-Sim run is above the intended resident scale, with more traffic than the likely finished city.

## Pedestrian and activity outcomes

| Measurement | 1,000 | 2,500 | 5,000 | 10,000 |
| --- | ---: | ---: | ---: | ---: |
| Moving at final tick | 946 | 2,390 | 4,835 | 9,538 |
| Blocked at final tick | 8 | 35 | 37 | 286 |
| Blocked fraction | 0.80% | 1.40% | 0.74% | 2.86% |
| Blocked actor-ticks | 37,101 | 97,538 | 167,282 | 1,668,942 |
| Stalled (no meaningful progress >= 2 s) | 45 | 121 | 238 | 406 |
| Historical longest no-progress (s) | 44.50 | 58.57 | 46.02 | 36.93 |
| Arrivals | 2,406 | 6,344 | 12,562 | 23,952 |
| Failed route plans | 0 | 0 | 0 | 0 |
| Grass entries | 640 | 2,902 | 8,655 | 19,860 |
| Unmarked-road entries | 572 | 1,381 | 2,880 | 6,009 |
| Strip departures | 2,109 | 7,804 | 21,559 | 47,023 |
| Strip rejoins | 1,918 | 7,125 | 19,951 | 43,450 |
| Detours started | 3,400 | 11,452 | 31,694 | 70,012 |
| Detours reached | 2,693 | 8,796 | 22,699 | 44,464 |
| Detours blocked | 458 | 1,860 | 6,879 | 21,502 |
| Scored recovery decisions | 6,845 | 20,498 | 47,671 | 90,670 |
| Pending decision queue at final tick | 0 | 0 | 0 | 228 |
| Max served decision wait (s) | 0.000 | 0.000 | 0.017 | 1.133 |
| Final nearby collision candidates | 102 | 622 | 2,071 | 8,300 |
| Completed shop activities | 40 | 98 | 238 | 409 |
| Activity plan failures | 0 | 0 | 0 | 0 |

The results show substantial local detour use and low instantaneous physically blocked fractions, even at 10,000. Meaningful-progress stalls are a different measurement and still occur. Deferred requests and a remaining decision queue appear at extreme density; this does not imply starvation, and maximum served wait was 1.133 s in that run. There is no matched Colossus recovery-only control here, so these figures describe the free-walking mode rather than establish a causal speedup or eliminate congestion. The earlier development-host comparison is separate evidence.

## Vehicle outcomes

| Measurement | 1,000 | 2,500 | 5,000 | 10,000 |
| --- | ---: | ---: | ---: | ---: |
| Completed turns | 755 | 588 | 390 | 129 |
| Moving vehicles | 261 | 185 | 121 | 32 |
| Waiting vehicles | 289 | 365 | 429 | 518 |
| Vehicle collision-prevention stops | 0 | 3,765 | 2,518 | 0 |
| Driver pedestrian-preview braking steps | 12,269 | 27,974 | 34,234 | 19,297 |
| Unmarked-road yield steps | 7,009 | 21,404 | 24,290 | 12,523 |
| Longest vehicle wait (s) | 57.13 | 67.72 | 67.98 | 69.32 |
| Longest pedestrian crossing wait (s) | 1.30 | 57.37 | 21.82 | 24.85 |

As pedestrian density rises, vehicle throughput falls sharply (755 to 129 turns), with a final 32 moving / 518 waiting at 10k. Nonzero collision-prevention stops at 2,500 and 5,000 are rejected movements, not reported collisions; all four final invariant checks pass. Some vehicles had waited nearly the whole 70 s run. Preserve natural behaviour, and investigate a concrete physical error or persistent ordinary-density problem only if warranted later. No changes authorized here.

## Replay fingerprints

| Population | Digest |
| --- | --- |
| 1,000 | `eb9cce5f31c36011f333e7e31877c5e7dfe11f4cf66a8246c724a55b00965bf4` |
| 2,500 | `cbc08d00af7d7b79278bc9e2e894e1a9af4240a100a510870adf853666323d28` |
| 5,000 | `0cba3fb6049b5239482f0dca7c9bcf73bb1ee52d154a8658a5872dd82329250b` |
| 10,000 | `9a205c8196abe0badd82ba6ee87d3a007e4d3f5dcf1770cdf10b2e5c9c205ada` |

These are the four reported final digests, not a repeat-run determinism test. The prior code change passed 125/125 local automated tests; this documentation-only update does not change the runtime, defaults, assets or test suite. No repeat soak or new performance run is required just to record these results.
