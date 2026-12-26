# Fair pedestrian decision scheduling (2026-12-26)

## Problem observed on Colossus

User's 10,000-resident screenshot (server build 2fd40a1, tick 6,428, 60 Hz, 595 actual vehicles) showed 875 moving / 9,037 blocked and 9,012 without meaningful progress for at least 2 seconds. The oldest continuous no-progress age was 107.1 seconds, virtually the entire 107.13-second run. Server 60.4 ticks/s, 12.58 ms mean step, 76% duty. Recovery counters: 154,272 scored decisions, 31,900,227 deferral attempts. These are not unique residents or decisions waiting. The score count equals 6,428 × 24, i.e. the entire decision budget was consumed on every simulated tick.

Outdoor pedestrians already used the same recovery controller as grocery visitors, apart from the separate protected-crossing logic. The N inspector's recent activity history was misleadingly labelled "No shop decisions yet." The old scheduler processed the rotating movement loop's first eligible requests until the per-tick allowance ran out. With 10,000 walkers, its starting slot would take 166.7 simulated seconds to wrap at 60 Hz, and denied walkers retried after only 1–3 ticks. Many could be starved even though the server was maintaining tick rate.

This update isolates the scheduling problem. No new path choices, steering angles, physical spatial restrictions, routing preferences, admission rules, speed changes, timeouts, or changes to shop behaviour. Do not infer that congestion is solved from fairer opportunities.

## Algorithm and ownership

- The authoritative kernel owns one `DecisionScheduler` through `PedestrianRecovery` (only when the existing experimental recovery option is enabled). It has a stable-ID insertion-ordered Map of pending requests and a Set of reservations for the current tick. Each request records its initial queue tick, independent of dense-slot order. At tick start reserve at most the **oldest** budget-sized group; reuse the existing rotating physics order when each actor is processed. A reservation is a computation opportunity, not permission to move or reserve physical space.
- Physics still attempts normal movement every tick. Only an eligible actor whose direct move fails can request a scored alternative. With no older unreserved request, new work may use spare capacity immediately; otherwise enqueue exactly once. Pending actors bypass the score/defer path until granted. After evaluation, the existing .16 s + stable-ID stagger applies before requesting again; a repeatedly blocked actor rejoins at the tail.
- If a direct or held-heading physical step succeeds, or traffic denies movement, the pending request is cancelled. Idle actors, route replacement/arrival, crossing transitions, temporary retreat restoration and actor removal also cancel obsolete requests. The actor can enqueue again on a later actual blockage. No delayed steering command is replayed from an old position. If a reservation is cancelled and older unreserved requests exist, spare capacity may go unused for the remainder of that tick rather than allowing newcomers to overtake the queue. Recommendations use live geometry when served.
- Maintain the same fixed cap: ceil(1440 / simulation Hz), 24 at 60 Hz. Do not adapt the budget yet; Colossus was already at 76% step duty. This isolates fairness from increased computational cost. For 10,000 continuously eligible, obstructed actors, one whole queue turn takes ceil(10000/24) = 417 ticks, about 6.95 simulated seconds. Actual requests can be cancelled before evaluation when normal motion resumes. Repeated brief progress can result in new requests, so cumulative queued requests are not a unique-person count. The queue cannot exceed the number of active actors.
- Normal low-load scoring occurs immediately as before. Existing route searches have their own separate allowance (60/s), obstruction memory/replanning policies and cooldowns; none of those changed. Protected crosswalk movement stays on the old safety/arbitration branch. This scheduler is not a solution to the limitations of the compiled walk corridors or physically impossible passages.
- G verification checks live pending IDs/recovery state and grant/budget consistency. Deterministic digest includes FIFO order. Read-only B/N inspection never consumes a reservation.

## Diagnostics

B / Pedestrian recovery:
- **Scored decisions / queued requests**: cumulative executed evaluations and distinct queue insertions. Export field `deferred` now counts successful enqueues (once per request), not the previous repeated deferral attempts; do not compare the numbers as like-for-like.
- **Decision budget / tick**, **Waiting for decision**: max scored evaluations per tick and current queue length.
- **Oldest pending / max served wait**: time the oldest pending request has waited now and longest historical queue wait before a score was actually executed (simulated seconds).
- **Cancelled decision requests**: queued requests no longer needed before scoring, including direct physical movement. Large totals during intermittent motion do not mean forced goal cancellations.
- Retain all prior stall, route/goal, clearance and physical arrival statistics. A near-full queue with bounded waits is expected under overload; rising no-progress ages with fair waits suggest actual navigation/geometry problems rather than starvation. N shows queue age and elapsed time since last scored decision, plus that decision's queue wait, in the selected Sim's current recovery record. Normal movement clears recovery record as before.

## Verification

Matched **scheduling-only** stress, exact old and new allocation policies, fixed 60 Hz, 10,000 continuously blocked decision-eligible actors with the same rotating iteration and post-score deadline; 6,428 ticks, no geometry, no traffic. This reproduces scheduling starvation, not the exact Colossus crowd trajectories.

| Metric | Old | Fair FIFO |
| --- | ---: | ---: |
| Scored decisions | 154,272 | 154,272 |
| Sims never scored | 3,302 | 0 |
| Decisions per Sim (min / median / max) | 0 / 15 / 35 | 15 / 15 / 16 |
| First opportunity for every Sim | Not achieved | 6.95 s |
| Longest served queue wait | Not tracked | 6.93 s |

Automated saturated fixtures at 1k/5k/10k verify first opportunity within one full budget rotation, repeated service, queue size, budget, and balancing enqueue/service counts. Physical sidewalk fixture with two stationary blockers and deliberately low compute allowance verifies that a queued actor resumes physically when its blocker is removed, and pending requests disappear on replacement route or stable-ID removal. Prior actual-doorway, clerk, claim, alternative path, live-activity, deterministic and network tests remain intact. Full suite: **105/105 passed** locally.

Short live-kernel smoke, same settings across three counts: 1 km city, seed 42, 60 Hz, 50 shops, 64 homes, resident identities/activities/recovery on, distributed traffic, 500 requested cars + 100 buses, 900 ticks (15 simulated seconds), Node 24.24.0. No browser/inference workload, not a matched old/new congestion or Colossus timing comparison.

| Population | Arrivals | Currently blocked | Scored decisions | Queue now | Oldest wait | Max served wait | Clearance |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 1,000 | 261 | 16 | 620 | 0 | 0 s | 0 s | Pass |
| 5,000 | 1,345 | 62 | 12,603 | 0 | 0 s | 0.017 s | Pass |
| 10,000 | 1,717 | 1,322 | 19,287 | 1,208 | 0.55 s | 1.52 s | Pass |

This early sample is not a substitute for the user's longer real LAN test. At 10k there were 166,300 queue insertions and 145,829 cancellations (many direct steps resumed in the intermittent crowd); no claims of elimination of congestion or 60 Hz at 10k on Colossus.

Reproduce short live-kernel smoke:

```bash
npm run bench -- --raw=1 --counts=1000,5000,10000 --layout=streets --shops=50 --homes=64 --cars=500 --buses=100 --activities=1 --residents=1 --traffic-distribution=distributed --pedestrian-recovery=1 --seconds=15 --warmup=0 --repeats=1 --output=scheduler-smoke.json
```

## Next and modification boundaries

User will retest on Colossus with the same seed/settings and export B JSON, selected blocked Sim N JSON, and run G clearance/identity. A few minutes comparable to the previous screenshot is useful, not an hour-long soak. Compare actual crowd progress, queue depth/age, longest no-forward-progress and server duty; if wait stays bounded while pedestrians remain stuck, investigate path geometry/local alternatives instead of increasing the budget blindly. Adaptive compute budget and smarter retries, broad navigation history, and further path/goal behaviour changes are intentionally deferred.

Implementation is confined to `decision-scheduler.js`, the recovery module's calls and diagnostic fields, kernel idle/no-waypoint cancellation/verification, and B/N display. To change the compute allowance, tune `RECOVERY_POLICY.decisionsPerSecond`; never change the movement logic as a side effect. To disable the full experimental recovery controller, uncheck it in G and reset; the legacy movement branch is untouched. To replace just this scheduler, replace its beginTick/ready/request/cancel/stats/verify/digest interface without changing the physical steering/replanning code. No runtime format migrations or dependencies.

## Colossus follow-up before corner changes

User supplied B before/after exports and G clearance/identity pass `33216c65596c`. Both runs had 10,000 residents, seed 42, 60/30 Hz, distributed traffic and residents/activities/recovery, but configurations/duration differ: old 2fd40a1 had 64 shops/57 homes, 500 cars/95 buses, uncapped submissions and 3× markers, 39,535 ticks (~659 s); new 4df6589 had 50 shops/64 homes, 500 cars/100 buses, display sync and physical markers, 5,586 ticks (~93 s). Last-minute unique owner-window means: moving 348 → 9,185, currently blocked 9,584 → 653, progress-stalled 9,601 → 132, sample-weighted mean step 12.96 → 12.20 ms; 419 → 29,020 arrivals/min across respective recorded tick spans. Final new oldest pending wait 0.167 s, max served wait 1.52 s, 141 alternate routes installed, 40 destinations reconsidered, zero movement-plan failures and zero traffic collision vetoes. Not controlled equal-age A/B, though previous old screenshot at 107 s already had >9k blocked. Both runs had some late-tick windows; latest new vehicle traffic remained near gridlock (19/600 moving). User observed intersection corner crowds and requested [physical corner enlargement](CORNER_POCKETS.md) before further behaviour work.
