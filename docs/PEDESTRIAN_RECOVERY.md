# Experimental pedestrian local recovery

**New optional mode:** [Free outdoor walking](FREE_WALKING.md) builds on this controller and its scheduler, allowing outdoor physical detours beyond the preferred strips and flexible traffic-aware crossings. The recovery-only mode described below is unchanged and remains independently selectable.

**Update, 2026-12-26:** [Navigation memory and discretionary destination reconsideration](NAVIGATION_MEMORY.md) extends this experiment by remembering failed passages, looking for a distinct physical route, and permitting intentional cancellation of optional indoor browsing/wandering or casual roaming only after repeated recovery failures. Required goals and claims still survive retreats. This supersedes the original blanket no-new-destination behaviour; historic verification below refers to the recovery-only milestone.

## Motivation and scope

The Colossus nap-time soak (build 2b449b2, 1,000 Sims, 50 groceries, 500 cars and 50 buses, distributed traffic, live activities, seed 42) ran for about 11 simulated hours. Late telemetry showed 562 blocked Sims, 632 inside groceries and only 109 active activity participants; historical stopped time exceeded 36,450 seconds. Traffic was still progressing and the server maintained about 60 Hz. These are symptoms of congestion and not proof of a specific deadlock; the old stopped timer is reset by any accepted step, even a tiny oscillation. Do not solve this by imposing shop occupancy caps, expiring en-route interaction claims, teleporting, or forcing a new destination. User specifically asked for better physical pedestrian avoidance and decisions when stuck. Personality-based preferences for crowds/privacy are deferred.

This is a reversible streets-layout experiment, not a new pathfinding engine. Off by default for direct A/B comparisons. No generated map changes, no admission policy, no new admission policy or change to traffic priority; the original recovery-only implementation did not change activity selection. Existing collision rules, immovable bodies, door thresholds, speed and rotating serial arbitration remain authoritative.

## Run and inspect

```bash
HOST=0.0.0.0 PORT=8091 npm start -- --layout=streets --shops=50 --cars=500 --buses=50 --activities=1 --traffic-distribution=distributed --pedestrian-recovery=1
```

G → Improved pedestrian steering/recovery (experimental) → reset simulation; uncheck and reset for old behaviour. CLI/environment: `--pedestrian-recovery=0|1`, `PEDESTRIAN_RECOVERY=0|1`. Disabled runs use the original config, route and movement implementation. G clearance/identity check works in both modes. The N inspector (live activities enabled) reports recovery mode and the selected Sim's elapsed no-progress time when tracked. B includes current tracked/stalled (2+ simulated seconds), yielding/retreating, longest current/historical progress stall, cumulative steering/yields, temporary retreat starts/completed/aborted, scored decisions/queued requests, current decision queue depth, oldest pending wait, maximum served wait, cancellation count, per-tick budget and lookaheads. N also reports whether a selected actor is queued, time since its last scored decision and how long that evaluation waited (while its recovery record exists). Lookaheads count attempts, not each internal collision query. Temporary arrival is not counted as a real arrival. Ordinary blocked-time counters retain their previous definition. Stats are read-only.

## How it works

All times are simulated seconds, converted to ticks at the configured rate. Defaults are centralized in `RECOVERY_POLICY` in `src/server/pedestrian-recovery.js`.

1. **Direct motion first, with anticipation.** Untracked movers do a conservative .85 m local look-ahead on staggered 0.20 s intervals; only genuine head-on encounters trigger a proactive 45-degree rightward maneuver, and only if the short lateral probe and actual swept step fit. Followers are not pushed out of their queue. For actual obstruction, try the old ±45/90/135-degree sequence for ordinary brief encounters. Hold a viable heading for up to .25 s, stop holding if it becomes obstructed, and retry direct motion each tick while waiting for the next expensive decision. No repeated angle scan every physics tick.
2. **Meaningful progress.** Keep a sparse record indexed by stable ID rather than every resident having a heavyweight planner. Remaining distance is current waypoint distance plus the original route's remaining waypoint-to-waypoint distances. A new best by .20 m counts as meaningful forward progress. Sideways motion, oscillation, or temporary retreat does not reset the original forward-progress timer unless genuinely closer on the original route. This is a geometric estimate, not an optimal-distance solver. Once sustained new progress resumes for .8 s, discard the record. Clear records on real arrival/new route, removal, and entry to a crossing.
3. **Local steering and yield.** After .8 s without meaningful progress, score bounded candidate angles (30, 60, 90, 120 degrees left/right) by probe clearance, forward component and small right-hand bias. Shorten a probe when blocked to find available space. An opposing walker is detected locally (within 1.5 m, ahead, heading toward us); stable IDs break symmetry, giving one walker more lateral preference / a short .30 s pause where no safe sidestep is available. No global queue, venue limit or artificial right of passage. Same-direction followers naturally wait. Actual `Kernel.tryMove` still checks corridor, static geometry, traffic and swept circle separation.
4. **Physical backtracking.** After 4 s without new forward progress (5.5 s for the non-yielding member of an opposing pair), consider collision-clear temporary steps back to an available side pocket 0.65–1.6 m behind/lateral to the actor in its current safe corridor, or through the actual preceding route link if connected, non-crossing, near and clear. The original route/cursor and requested destination remain saved; no release of a shop slot or change of activity. The actor walks to that pocket at its normal speed with the same collision checks. A short .45 s yield after reaching it allows others to pass; restore the original route at the actor's actual link/cursor and continue. If the temporary retreat itself makes no progress for 3.5 s, abandon *only the temporary retreat*, not the goal, restoring at the current link. Further retreat attempts have a 5 s cooldown plus a deterministic stagger. It may be impossible to retreat in a packed corridor, in which case the actor stays physically blocked and tries again later.
5. **Budgeting.** Alternative angle decisions are spaced at least .16 s apart plus a stable-ID stagger, with a global allowance of ceil(1440 / Hz) per tick (24 at 60 Hz). The current fair scheduler reserves opportunities for the oldest waiting stable IDs, not the first actors encountered in the movement loop. See [decision scheduler](DECISION_SCHEDULER.md). A queued actor can still move directly on every tick; clearing the obstruction cancels the pending evaluation. Proactive lookaheads are separately staggered at 5 Hz per eligible walking actor; they are not part of the alternative decision allowance. Lookahead uses read-only corridor/static/grid queries, never acquires a speculative traffic reservation. Actual crossing links retain the old steering and traffic arbitration; no backward crossing or automatic crosswalk release. The lookahead can therefore be optimistic about vehicle occupancy, but the physical move cannot bypass the traffic check.

The existing compiled safe corridors are a genuine limitation: alternatives are bounded to legal walk space, not arbitrary free-space navigation around any obstacle outside the current link. The original controller did not run a whole-city alternative search; the extension now reuses the bounded compiled graph search, not a dynamically rebuilt interior navmesh. Future movable furniture, open-floor wandering and long alternate route discovery will need navigation invalidation/local connectivity work. No guarantee that all physically feasible crowds will resolve, or that the new controller always beats the old one.

## Changing or removing it

- `src/server/decision-scheduler.js`: bounded stable-ID FIFO, cancellation, diagnostic counters and verification. No route or movement ownership.
- `src/server/pedestrian-recovery.js`: strategy and timers, local geometric probes, stable-ID recovery records, state transitions, temporary route and original-route restoration, counters/inspection.
- `src/server/kernel.js`: boolean config validation, construct controller only when enabled, begin-tick budget, one optional non-crossing move branch, remove-ID cleanup, stats/digest. The legacy branch is intact.
- `src/server/street-walking.js`: clear on new normal route; intercept temporary final waypoint before real-arrival/activity dispatch. If removing the module, remove these two hooks *together* with the kernel branch.
- `src/server/index.js`, `tools/bench.js`, G checkbox/settings serialization in `src/client/index.html` and `src/client/app.js`: option plumbing. B recovery rows, `activities.js` and `resident-inspector.js`: read-only reporting.
- `test/pedestrian-recovery.test.js`: focused geometry and behaviour fixtures. All generated world data, transport and furniture formats are unchanged.
- Normal reset recreates the kernel; never hot-toggle while a temporary route is installed. No persisted schema migration or new dependencies.

## Verification

Targeted cases: opposing walkers on an outdoor sidewalk and real grocery aisle; temporarily blocked grocery doorway with stationary physical obstacle, actual physical retreat, unchanged original destination, no fake arrival and later passage once obstruction moves; 16 opposing sidewalk walkers (bounded decisions, clearance and at least 12 passing midpoint within 60 s); 12 shoppers in two opposing doorway queues (all 12 pass threshold and reach separate destinations within 60 s in both modes); deterministic 1,000-Sim/6-grocery/20-vehicle live activities replays for 30 simulated seconds each, then 90 s total with physical validation and no failed activity plans. Tests verify per-tick displacement and periodically check clearance (G equivalent). The stationary actors in fixtures are deliberate physical obstacles, not a runtime admission rule.

An initial more aggressive look-ahead/scored-steering prototype regressed the 12-person doorway fixture (8 crossed, 3 arrived, versus 12/12 legacy). Reworked to prefer ordinary short detours and only anticipate head-on encounters; revised test passes 12/12, though the revised algorithm still causes some extra short waits (221 blocked actor-ticks versus 1 in the original controller, maximum contiguous stop .15 s versus .017 s). Retain this regression case to avoid making ordinary passing worse while improving long stalls.

### Mixed 1 km city matched raw replay (2026-12-26)

Seed 42, 1,000 Sims, 50 active groceries, 500 cars + 50 buses, distributed, 60 Hz, 18,000 ticks (five simulated minutes), no warm-up, Node 24.24.0 development host. Both passed clearance and zero failed plans/traffic collision vetoes. Matched world/settings, different trajectories; raw throughput timing was measured with other development/test processes running, not a controlled Colossus performance comparison.

| Outcome | Legacy | Recovery |
| --- | ---: | ---: |
| Pedestrian arrivals | 13,267 | 13,290 |
| Physical grocery entries / exits | 389 / 268 | 390 / 262 |
| Activity completions | 1,353 | 1,350 |
| Blocked actor-ticks | 290,750 | 308,295 |
| Currently blocked walkers | 12 | 21 |
| Longest continuous stop (s) | 8.17 | 8.28 |
| Vehicle turns completed | 2,996 | 2,993 |
| Raw step mean (ms) | 3.82 | 4.85 |
| Clearance/identity | pass | pass |

Recovery: 1,161,286 staggered lookaheads, 17,870 alternative decisions, 0 budget deferrals, 20,818 steering decisions (includes proactive turns), 39 yield decisions, 84 retreat starts / 83 completed / 0 aborted / 1 in progress; 41 currently tracked, 7 without meaningful progress for at least 2 s. Longest tracked no-forward-progress 163.33 s, despite the much shorter ordinary stopped-time maximum. A retreat completion means successful movement to the temporary pocket, not that the underlying obstruction has cleared. This short replay does **not** establish improvement in overnight gridlock: throughput was essentially equal and short waits increased. The additional controller work should be profiled on Colossus. Keep the option experimental and compare running/stalled counts, actual entries/exits and no-progress age in B/N rather than relying only on ordinary blocked time. No mandatory long soak after visual changes.

Reproduce the same paired raw test (each run advances five simulated minutes, faster than real time on a sufficiently fast host):

```bash
for mode in 0 1; do
  npm run bench -- --raw=1 --counts=1000 --layout=streets --shops=50 --cars=500 --buses=50 --activities=1 --traffic-distribution=distributed --pedestrian-recovery=$mode --seconds=300 --warmup=0 --repeats=1 --output=recovery-$mode.json
done
```

The focused suite additionally verifies that a real en-route shopper's exact furniture claim and activity target survive physical retreat without a fabricated arrival. Full-suite result and any Colossus follow-up belong in the handoff.
