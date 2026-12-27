# Phase 2C — mixed test cars, compact buses and pedestrians

User authorized the first live traffic test after reviewing the [2B Colossus results](PHASE2_MOBILITY.md#colossus-lan-results--2026-12-25). This is a geometry/mobility experiment, not production traffic or transit.


**Later continuation rule:** see [road continuations](ROAD_CONTINUATIONS.md). Only T/Y/X junctions have crossing locks/stop paint. A clear terminal U-turn obtains the existing grant on approach rather than requiring a stationary request. [Two-arm road bends and straight joins](BEND_QUEUEING.md) are now ordinary lane space without grants or hold points; normal following and physical body checks still apply. True junctions retain exit/conflict/body checks.

## Run and inspect

```sh
cd ~/AIsland
git pull
npm test
HOST=0.0.0.0 PORT=8091 npm start -- --layout=streets
```

Explicit street test world: 1,000 pedestrians, 16 cars, 4 buses, 1 km, seed 42, 60 Hz kernel, 30 Hz publication, worker mode. Fleet counts are independently adjustable in G then Reset simulation, or at startup with e.g. `--cars=8 --buses=2` (also CARS/BUSES environment variables). Original 2C limit was 64 total. Following user request, the current limit is **1,000 cars + 1,000 buses** independently (2,000 total); this is a stress setting, not a real-time capacity promise. Zero cars and buses restores walking-only mode. Invalid or physically unspawnable configurations fail clearly, retaining the current world on reset. Bare startup now selects the [full city preset](CITY_START.md); use `--layout=primitive` for the original no-fleet benchmark.

**Traffic distribution (G → Reset simulation):** Centralized (default) preserves the original congestion experiment. Distributed spawns across the full lane network and chooses among all legal continuations without the artificial center attraction. Also select at startup or in the benchmark with `--traffic-distribution=distributed` (startup environment: `TRAFFIC_DISTRIBUTION=distributed`). Use `centralized` or omit the option for earlier runs. B/export reports the mode and the instantaneous count of vehicle rear axles within 220 m of center.

**Trusted-LAN controls:** user requested no secret code. Reset, clearance checks and detailed profiling are token-free by default; they affect the shared server/world, so every connected client can use them. The explicit layout testbeds and low-level service API retain loopback binding by default; bare city startup uses 0.0.0.0:8091 by user request. This is for a trusted LAN only: do not forward the port or expose publicly. To restore authorization, configure `AISLAND_HOST_TOKEN` at startup and enter that value in G. The server no longer randomly generates/logs a token. Validation, origin checks, rate limits and bounded queues remain; this is not a public authentication system.

## Behaviour and constraints

- [Blocked exits and pedestrian transfers](GRIDLOCK.md) describes the current admission rule. A wandering driver may accept another validated turn if the original exit lacks clearance and the alternative passes normal arbitration. A committed turn stays fixed.

- The fleet moves on the **same validated directed lanes and rear-axle turn connectors** as the road compiler. Original cheap colored test car and compact shuttle bus shapes use the same tested body dimensions; body, glass, roof and wheels are instanced (at most eight additional draw batches). No new textures/dependencies. No per-vehicle scene hierarchy or physics in the browser.
- Seeded spawn/turn choices in Centralized mode bias the fleet toward the central review area; lanes farther out remain available. Distributed mode chooses among all validated turns, with no forced attraction to the center. In both modes vehicles wander through connected streets, not fixed passenger routes or actual destination-based journeys. Provisional speeds: car 8 m/s, bus 6 m/s, turns 3.5/3 m/s respectively; acceleration and braking with fixed-tick elapsed time. Rear/front lane gaps (1.4 m desired), vehicle-specific stop axle position and available exit space constrain movement.
- Pedestrians use the actual crossing regions from the compiler, expanded by the pedestrian radius + 0.02 m. The turn compiler records which crossings the padded swept vehicle envelope intersects. Each tick pedestrians move first; actual crossing occupants and requests for entry block a new conflicting turn grant. Once a vehicle commits, pedestrians wait outside its reserved crossing areas; no detour oscillation while denied. Reservations stay until the vehicle actually moves beyond the connector and the rear axle has carried the rear overhang fully onto the exit lane with 0.25 m margin. No forced expiry or teleport.
- Intersection arbitration grants oldest eligible requests, allows prevalidated compatible maneuvers concurrently, rejects conflicting turn envelopes and reserves a usable downstream rear-clear position before entry. The conservative crossing reservation spans the maneuver, including approach and actual rear clearance; it is not a traffic signal. Sustained pedestrian demand can produce lengthy vehicle queues; fairness/starvation is not proven, and must be observed rather than hidden with a watchdog.
- Vehicle motion uses <=0.08 m substeps and conservative padded swept oriented footprints against spatially nearby pedestrians/vehicles. Crossing pedestrian sweeps check expanded current vehicle bodies. The pedestrian corridor geometry, swept circle checks and fixed-order single-writer ownership remain. No per-tick graph search for the fleet; turn paths/conflict metadata are built once. The fleet uses object records and bounded spatial queries. The expanded capacity is a stress setting; profile before claiming sustained rates or changing control cadence.
- Binary snapshot v2 appends 20-byte records (ID, rear axle x/z, heading, type, stopped bit) to the original 40-byte header + 16-byte pedestrian records; version 1 remains byte-compatible for no-fleet snapshots. Twenty vehicles add 400 bytes/keyframe (about 12 kB/s at 30 Hz, payload only). Matching-ID client interpolation uses shortest yaw delta. B records counts, turn grants/completions, yielding/wait counters and longest waits, plus visibility state in each reporting sample. Yield counters are cumulative **actor-ticks**, not unique vehicles or people.

## Local verification

36/36 automated tests passed. New regressions check pedestrian already on crossing, committed vehicle excluding entry and actual release with pedestrian resumption, compatible opposing car/bus grants vs conflicting movement, blocked exit with stop-line hold, swept rectangle overlap, deterministic 1,000-walker mixed progress, v2 snapshot/geometry batches, and token-free controls/reset-to-zero plus foreign-origin rejection. Existing explicit-token inline and worker transport tests remain. Existing pedestrian regression uses zero vehicles so its workload is preserved.

Production kernel raw local replay: seed 42, 1 km, 1,000 walkers, 16 cars + 4 buses, 60 Hz, 7,200 ticks (two simulated minutes). Clearance/identity/route/reservation verification at every 1,800 ticks and final state passed.

| Metric | Result |
|---|---:|
| Pedestrian arrivals / failed plans | 5,597 / 0 |
| Final moving / blocked walkers | 1,000 / 0 |
| Pedestrian/vehicle yield actor-ticks | 10,386 / 29,385 |
| Completed turns / rear-clear releases / grants | 81 / 81 / 84 |
| Grants while compatible turn active | 2 |
| Exit / conflict / leader wait actor-ticks | 230 / 4,449 / 1,250 |
| Collision-clearance vetoes | 0 |
| Longest vehicle / crossing-pedestrian wait | 40.92 / 6.60 s |
| Final moving / waiting vehicles | 15 / 5 |
| Raw wall time per step (approx.) | 0.701 ms |

The raw wall timing includes periodic checks on the development host, not paced Colossus or hardware-accelerated browser performance. The 41 s vehicle wait is a real result, not evidence the fairness policy is solved. Checks are sampled for the replay; swept collision vetoes are checked during motion. The Phase 1 1,800-tick default digest stays exactly `bd690988f5b7449be10eb4db07e1ac4aa0fd22aefa0d6cd2b662b1aec5326ed3`, and its final clearance check passed.

## Colossus LAN result — 2026-12-25

Source: user's 60-window B export from actual LAN browser on build `968e7cc`, Node v22.22.1, seed 42, 1 km, 1,000 pedestrians, **14 cars and 50 buses** (the original 64-vehicle maximum), worker mode, 60 Hz kernel/30 Hz publication, daytime, display sync, AA and interpolation enabled, pixel ratio 1, route overlays and grid off. Consistent reported camera. User confirmed traffic looks pretty good and G clearance/identity passed, digest prefix `976481ed59d8`. No raw export or private logs committed.

| Observed metric | Result |
|---|---:|
| Server / client windows | 60 / 60 |
| Client render-empty windows | 13 |
| Median nonempty-window FPS | 60.02 |
| Mean physics / received cadence | 60.012 / 30.023 Hz |
| Mean step / maximum individual sampled step | 2.728 / 3.539 ms |
| Mean step duty | 16.37% |
| Mean received payload | 520.0 kB/s |
| Late ticks / sequence gaps / owner skips / client skips | 0 / 0 / 0 / 0 |
| Draw calls / triangles / GPU textures | 21 / 414,600 / 1 |
| Final tick (~94.83 s since reset) / arrivals / failed plans | 5,690 / 4,296 / 0 |
| Completed turns / rear-clear releases / grants | 168 / 168 / 181 |
| Vehicle-yield / pedestrian-yield actor-ticks | 67,807 / 32,584 |
| Exit / conflict / leader wait actor-ticks | 1,811 / 16,307 / 9,767 |
| Collision-clearance vetoes | 0 |
| Longest vehicle / pedestrian wait | 45.93 / 8.20 s |
| Final moving / waiting vehicles | 43 / 21 |
| Final moving / blocked pedestrians | 997 / 3 |

Visibility changed (47 visible and 13 hidden samples, 13 zero-render windows overall); sample visibility is not a full-window guarantee. Nonempty FPS mean 59.11, with partial transition windows; normal foreground cadence is near 60. Not a controlled A/B against 2B (different graphics modes/overlays and fleet). The recorded server timing and delivery are healthy; a maximum wait is not a fairness guarantee.

## Vehicle inspector and expanded fleet limit

Press **V** or click a car/bus without dragging. The inspector shows the 20 longest *current* stopped waits and five longest waits this run; select a row/vehicle or enter its full ID. Selected vehicle has a yellow ground outline; Center on vehicle moves the camera, not the actor. B and G remain separate; opening V closes G and vice versa. Closing V stops inspection polling. Export JSON includes up to 120 recent whole samples (about one minute at 2 Hz, fewer for very large reports), config, revision and commit, with no host token. Reset/reconnect clears the selection/history so IDs from earlier revisions cannot be confused.

- Selected vehicle: exact ID, type, speed, movement phase, lane, junction, turn, exit lane, stop-line distance, request age and current continuous stopped time; active crossing reservations.
- Actual primary decision reason from the last tick: pedestrian occupancy/request, conflicting reserved turn, occupied/reserved/too-short exit, following gap, or swept physical clearance; a recorded representative blocker ID/location, including crossing reservation holder when a pedestrian requested entry during a lock. If a vehicle is still moving, a reported reason can be a tentative restriction, not a stopped wait.
- Counts per reason during a continuous stopped episode; retain the longest completed episode for each vehicle. Pedestrian request time is a subset of pedestrian priority; remaining time means occupied crossing. Blocker changes count primary ID/location/kind transitions, not distinct people. Historical location is the junction ahead when waiting began. Sort the historical list by duration, with dominant cause; the ongoing episode is shown separately. No forced movement or fairness change.
- Follow the full downstream chain to a terminal blocker or a cycle. [V diagnostics](GRIDLOCK.md) distinguish repeated samples from ordinary queues, show simultaneous turn blockers and trace full exits even when pedestrian priority is the primary reason. A blocker can move between the original decision and the inspection.
- Read-only revision-fenced owner request, no host token required; capped at two client requests/s, one in flight per client and existing bounded owner mailbox. No periodic expanded fleet data without a request. Per-vehicle six counters and a bounded longest-completed record plus blocker fields; no full per-tick trace or unbounded server history. Existing v1 and v2 wire layouts unchanged; v2 16-bit count already fits 2,000. Instanced batches sized to actual configured counts, with one additional outline draw only when selected. A 2,000-vehicle keyframe adds 40,000 payload bytes (~1.2 MB/s at 30 Hz) to pedestrian state.

### Deterministic replay finding

Replayed the exact Colossus workload through tick 5,690, reproducing the exported arrivals, 168 turns, waits and clearance counters. The worst wait was Bus #3, ID 2147483651, at junction `n-3-6`: 2,756 stopped ticks (45.93 s), all pedestrian priority. A targeted local trace identified **eight distinct representative pedestrians across three relevant crossings**; 2,731 ticks were occupied crossing, 25 were entry requests. The active primary blocker ID changed 18 times; it was not just one pedestrian stuck for 46 seconds. Bus #39 (ID 2147483687) remained stopped at `n-2-2` for 41.47 s at the final tick, also entirely pedestrian priority, with eight representative pedestrian IDs. It is a conservative multi-crossing admission rule with genuine contention, not a collided or failed route. This tracing is a matching deterministic development replay, not an instrumented capture of the earlier browser session. User should observe further before deciding between a fairer phase/priority policy or more granular crossing reservations; do not force cars through pedestrians.

### Capacity verification

40/40 automated tests pass, including actual blocker identity and wait history regressions, leader chains, selectable instanced geometry (ray hit and selection outline), inline/worker read-only inspector request, rate/revision fencing, invalid ID and zero-vehicle reset, and max-size 1,000 car + 1,000 bus spawn/movement/snapshot/render-capacity test. 20-vehicle 7,200-tick replay digest remains `9a60c3d6574e3234a6d9295c1efe00e78e99e5318c04749ad69fcf62ee66457c`; primitive 1,800-tick digest likewise unchanged. These are movement digests, excluding observational data.

A short 900-tick test of 2,000 vehicles and 1,000 walkers (1 km, seed 42, 60 Hz, raw kernel) successfully spawned all actors and passed sampled clearance at 300-tick intervals plus final. At 15 simulated seconds: 130 completed turns, 121 rear-clear releases, 395 moving and 1,605 waiting vehicles, 986 moving pedestrians, 298 arrivals, zero failed plans or clearance vetoes. Approximate raw wall step 10.69 ms on development host while other test processes were active; not a paced Colossus/LAN/GPU measurement. This illustrates severe congestion and increased work, not a guarantee of sustained 60 Hz or production capacity. Smaller maps may be unable to spawn large fleets safely. The default 16/4 counts and traffic logic remain unchanged.

## Colossus extreme-density stress result — 2026-12-25

User deliberately ran **1,000 cars + 500 compact buses + 1,000 pedestrians on the 1 km square** (build `c27043b`, revision 5, seed 42, worker, 60/30 Hz). Night preview, display sync, interpolation and antialiasing enabled, pixel ratio 1, route overlays/grid off. Source: user's rolling 60-window B JSON export, all 60 client samples visible; final server tick 35,419 (590.317 simulated seconds, ~9m50s since reset). The rolling export covers approximately the last minute, not the entire preceding run. The user reported wall-to-wall traffic and considers the extreme-density result a success despite very long waits. No raw export or credentials committed.

| Observed metric | Result |
|---|---:|
| Mean physics / browser receive cadence | 60.029 / 30.012 Hz |
| Mean foreground FPS (all 60 samples visible) | 60.024 |
| Mean step / maximum sampled individual step | 3.938 / 6.758 ms |
| Mean simulation step duty | 23.64% |
| Mean payload receive rate | 1.382 MB/s |
| Late ticks / catch-up ticks / owner skips / client skips / sequence gaps | 0 / 0 / 0 / 0 / 0 |
| Draw calls / triangles / GPU textures | 24 / 698,612 / 1 |
| Final tick / pedestrian arrivals / failed plans | 35,419 / 28,836 / 0 |
| Completed turns / rear-clear releases / grants | 3,340 / 3,340 / 3,352 |
| Turns completed between first and last rolling server sample | 108 |
| Vehicle-yield / pedestrian-yield actor-ticks | 3,511,007 / 452,357 |
| Exit / conflict / leader wait actor-ticks | 730,775 / 1,461,812 / 40,482,038 |
| Collision-clearance vetoes | 0 |
| Longest vehicle / pedestrian wait | 441.75 / 8.283 s |
| Mean moving / waiting vehicles in rolling windows | 104.63 / 1,395.27 |
| Final moving / waiting vehicles | 90 / 1,410 |
| Final moving / blocked pedestrians | 991 / 9 |

At the final snapshot 94% of vehicles were waiting; the high leader-wait counter is consistent with vehicle queues. This is an excellent observed **extreme congestion and timing stress** result, not proof of 1,500 continuously moving vehicles at 60 Hz, healthy normal traffic throughput, starvation freedom, or full-duration performance. Swept collision vetoes were zero, but the export does not contain a fresh G clearance-check result for this particular 1,500-vehicle run (the earlier 64-vehicle G check and local 2,000-vehicle regression did pass). Neither a traffic policy change nor another long soak is necessary merely to accommodate this deliberately saturated load. User accepts the stress result; keep the default 16/4 fleet, preserve real traffic contention and revisit fairness at normal densities if warranted.

## Next review

User authorized documenting the accepted extreme-density result and starting discussion of the first modular buildings. Proceed toward entrance/lot integration and the original kit, retaining the current street system. Suggested first vertical slice (proposal, not yet a selected building design): a small single-storey commercial Main Street shop on the tested 12 × 18 m small lot, with explicit door/frontage connection and a simple traversable indoor space. Validate one catalogue recipe across rotations, test entrance/exit and shared collision/navigation before expanding. See [asset pipeline](ASSET_PIPELINE.md) and [design standards](DESIGN_STANDARDS.md).

V remains available to inspect normal/64-vehicle waits and export cause histories; the extreme stress export confirms real LAN rendering with 1,500 vehicles, but it does not itself capture an inspector session. Inspector-specific visual interactions still await explicit confirmation. No long soak required for routine visual/diagnostic changes.

No production traffic lights, parking, overtaking, lane changes, U-turns, bus stops, boarding, passengers, schedules or detailed building assets yet. Traffic fairness at ordinary densities and driveway/portal integration remain open; do not redesign traffic just to clear an intentionally saturated city.


## Congestion follow-up with live shop activities — 2026-12-25

User investigated Bus #89 (ID 2147483737) in the 600-vehicle live shop run (500 cars/100 buses, 1,000 Sims, 50 shops, activities enabled, seed 42, 1 km, build `eea8a77`). At inspector tick 46,447 (revision 2), the bus had continuously stopped for 580.85 s at `n-7-4`, requesting turn `n-7-4:turn:1:2` into `r-6-4-x-lane--1`: 266.68 s pedestrian priority (10.90 s entry requests, remaining occupied), 221.67 s full exit, 92.50 s conflicting turn, zero swept-clearance veto time. 123 primary blocker changes. Final sample had 541 waiting vehicles; 12-link chain was truncated, with no cycle found within that bound. User confirmed the bus subsequently moved. This is evidence of severe congestion/starvation, not proof of a persistent deadlock or proof that all traffic is fair. No full deterministic replay of this case was run; the user-observed eventual departure and exported history suffice for the current assessment.

User then sent a B export and V inspector export from the suggested lower-fleet run: revision 3, same build/seed/map/shops/population/activities/60 Hz/30 Hz, **100 cars + 20 buses**. B final tick 68,126 (~18m55s simulated); 60 visible browser windows, 59 distinct server reports (3,570 step samples). Compare with [prior 600-vehicle shop B run](PHASE3_ACTIVITIES.md#colossus-lan-result--2026-12-25) (revision 2); different run ages and traffic patterns, same world dimensions/config except fleet size. Both rolling B intervals span 58.5 simulated seconds between first/last distinct ticks.

| Metric | 600 vehicles | 120 vehicles |
|---|---:|---:|
| Mean currently moving | 92.56 | 53.76 |
| Mean currently waiting | 507.39 | 66.19 |
| Mean wait proportion | 84.57% | 55.16% |
| Completed turns in B sample interval | 123 | 115 |
| Turns/minute over that interval | 126.15 | 117.95 |
| Mean kernel step (sample weighted) | 3.152 ms | 2.816 ms |
| Mean step duty | 18.93% | 16.90% |
| Mean actual tick / browser receive rate | 60.04/30.01 Hz | 60.01/30.04 Hz |
| Mean display-sync FPS | 60.02 | 60.07 |
| Late ticks / catch-up / owner skips / transport skips / browser gaps | 0 | 0 |
| Longest observed wait (includes later V sample) | 580.85 s | 178.40 s |

120-vehicle B final: 2,200 completed turns (2,210 grants), 53,544 walking arrivals, 0 failed movement/interaction plans or collision vetoes, 8.15 s longest pedestrian movement block, 1,036 doorway entries/901 exits, 759 chats, 50 clerks at work, 75 stationary activity participants. Worst observed server step 3.624 ms. No new G clearance result supplied in this run; earlier 600-vehicle activity run passed G. The 120-vehicle V final sample at tick 69,445 has 62 waiting, longest **current** wait 25.40 s; all five longest historical episodes (168.37–178.40 s) belonged to vehicles currently moving. Selected Car #60 was moving at 0.803 m/s with following-gap limitation, no current stopped wait. 120 V samples span ticks 62,185–69,445, with 47 truncated chains, no reported sampled cycle; not continuous evidence, no claim that unseen cycles are impossible.

The reduced fleet approaches late-run intersection throughput of the larger fleet despite 80% fewer vehicles: evidence of a throughput plateau under these test conditions, not definitive city capacity. Actual traffic demand is spatially biased: `chooseTurn` forces closer alternatives when a lane destination is farther than 220 m from map center, originally for visual test concentration. Recommend checking citywide distributed destinations/optional center-bias test mode before introducing phase fairness/signals or changing geometric clearance. User preference remains no watchdogs or forced releases. No code changed; do not treat a completed long wait as a permanent physical obstruction. Raw exports not committed.

## Traffic distribution setting — 2026-12-25

User authorized **Distributed traffic** (citywide) and **Centralized traffic** (existing congestion stress test) in G. This is a reset-time experiment selection, not a live mutation of existing trips. Centralized remains the startup/default mode and its canonical config omits the optional setting to preserve old replay digests. Distributed starts from the entire legal lane pool at every fleet size and chooses uniformly among a lane's legal continuations. It removes the prior preference for inward turns beyond 220 m. There is no new route planner, per-tick destination search, uniform-density guarantee, or real destination/parking/passenger behaviour. All safety/arbitration, seeded RNG, fleet limits and wire format are unchanged. B reports explicit mode and current rear-axle count within a 220 m circle of map center; this is sampled at the existing stats cadence, not in the movement loop.

**Local validation:** 63/63 tests passed (Node v24.24.0, 13.665 s). Five new tests cover config/CLI/env validation, original canonical config, distributed outer spawn and outward turn selection, deterministic progress/clearance, and inline/worker WebSocket resets between modes with invalid-choice rejection. Legacy 1k/16-car/4-bus, 7,200-tick movement digest remains exactly `9a60c3d6574e3234a6d9295c1efe00e78e99e5318c04749ad69fcf62ee66457c`.

Matched short raw benchmark: 1 km, seed 42, 1,000 Sims, 100 cars/20 buses, 50 shops, activities enabled, 60 Hz, no warm-up, each run 7,200 ticks (120 simulated seconds), one repeat each on the development host:

```sh
for mode in centralized distributed; do
  npm run bench -- --counts=1000 --layout=streets --shops=50 --cars=100 --buses=20 --activities=1 --traffic-distribution="$mode" --raw=1 --seconds=120 --warmup=0 --repeats=1 --output="traffic-$mode.json"
done
```

| Metric (cumulative or final at tick 7,200) | Centralized | Distributed |
|---|---:|---:|
| Vehicles within 220 m of center | 68 | 26 |
| Moving / waiting | 65 / 55 | 94 / 26 |
| Turns completed | 420 | 503 |
| Longest vehicle wait | 61.32 s | 68.87 s |
| Exit / conflict / leader wait actor-ticks | 7,963 / 63,784 / 74,987 | 2,118 / 40,240 / 17,933 |
| Pedestrian arrivals | 4,684 | 4,674 |
| Longest pedestrian wait | 7.83 s | 7.92 s |
| Failed movement/activity plans / collision vetoes | 0 / 0 / 0 | 0 / 0 / 0 |
| Final clearance/identity | Pass | Pass |
| Mean raw step | 0.695 ms | 0.720 ms |

Distributed spreads the fleet as intended and has ~20% more completed turns in this short run, but a longer maximum individual wait. These are one seed and final snapshots of differently evolving trajectories, not evidence that every wait is reduced, starvation freedom, sustained normal-density throughput, or a measured Colossus/LAN performance improvement. Raw timing difference from one repeat is not a meaningful optimization result. Recommend a quick visual check in distributed mode, G clearance, B/V inspection as desired; no mandatory long soak. Browser rendering and actual Colossus behaviour still await user confirmation. Next discuss modular residential buildings, not further traffic policy changes.
