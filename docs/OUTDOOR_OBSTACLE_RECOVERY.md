# Expanded outdoor obstacle recovery — Jerry and the bus (2026-12-26)

## Observed issue

Colossus running commit 6229f12, seed 42, default city (1,000 named Sims, 500 homes, 100 shops, 500 cars/50 buses, distributed traffic, activities and free walking, 60/30 Hz). User observed a stopped bus in a junction with Sim 107 repeatedly moving in its way. Exports (traffic at tick 60,027, Sim at 60,777, B at 61,640) are related snapshots, not an atomic full-world replay:

- Jerry Green, ID 107, required home travel, patience 93, persistence 85, anxiety 71, assertiveness 25, ordinary candidate reach 2.05 m. Meaningful no-progress age 359.12 s despite continuous blocked time zero. Last temporary target about 0.56 m away; 33 observations of one repeated physical obstruction on `n-2-5:side:2`.
- Bus ID 2147483685, turning at `n-2-5:turn:0:1`, wait 407.55 s, blocker Sim 107, unmarked-road-ahead. Its three crosswalk reservations were held. Across the 76.5 s traffic sample, 7–14 vehicles were not classified as waiting; B snapshot had 543 waiting out of 550, 163 stalled walkers, no outstanding scored decisions, 0 failed plans, mean step 5.05 ms, p95 6.23 ms, 60 Hz. Severe mobility congestion, not compute saturation.
- The user approved all four changes: progressively wider search, object-shaped paths, memory of failed approaches, and pedestrian cooperation by stepping aside. Preserve required goals, actual collisions, normal personality-dependent preferences and the existing timetable/decision scheduler.

A reduced deterministic regression uses Jerry's exact exported coordinates, stable ID/seed-derived traits, the bus's exported axle location projected onto the real compiled curve, actual crossing locks and the corner waypoint toward home followed by a required sidewalk target 10 m beyond it. It does **not** recreate all 600 buildings or the full live actor state from asynchronous exports. The old code remained trapped after 3,600 ticks (60 simulated s), zero arrivals, bus still held and blocked by Jerry for every tick. A fine-grid reachability diagnostic also found no reachable point that cleared the immediate vehicle preview while all three broad crossing rectangles remained exclusive. Simply making his search ten metres long cannot solve that specific geometric pocket.

## Ordinary vs expanded search

`src/server/free-walking.js` retains the existing 1.8–2.8 m direct/local steering, physically slower grass, preferred sidewalk and personality-dependent entry costs. Most movement still takes one ordinary swept step. All additional decisions go through the existing fair scored decision scheduler. `src/server/outdoor-recovery.js` is the separately tunable second tier; it runs only for free **outdoor** walking when meaningful forward progress is stale (or an admitted escape was interrupted and is still physically inside a reserved crossing).

| Stale progress (simulated seconds) | Search radius |
| --- | ---: |
| Ordinary, before 3 × patience multiplier | 1.8–2.8 m, existing assertiveness preference |
| 3 × multiplier | 4 m |
| 8 × multiplier | 6 m |
| 18 × multiplier | 10 m |

Multiplier = 0.85 + 0.30 × normalized patience. Search distances are candidate radii from current position, not movement leaps or absolute route limits. A small visibility search uses up to 20 nodes, 110 directed swept probes and four temporary path legs, with total weighted path cost bounded by 3 × reach. Up to ceil(180 / Hz) expanded searches per tick (3 at 60 Hz) inside the existing decision budget; each Sim retries no sooner than 1.25 + 0.5 × normalized patience s. If the budget is exhausted, the ordinary scheduler/steering remains available; an admitted escape already in a crossing prioritizes finding a real exit. Counters expose deferral/failure, not fake success. Staggering and rotation remain deterministic. No new full-city search or per-tick pathfinding for unstalled walkers, no new worker, no global route closures.

On a scored search, use nearby indexed **actual** stopped/waiting vehicle geometry or the first intersecting vehicle, circle-sized pedestrian envelope, or indexed static building/lamp bounds. Construct padded body corners, nearer flank points, directional refuge/intermediate candidates and the route waypoint if local. Try polygon/shape-informed paths on either side using the existing swept clearance function for each proposed directed leg; this also checks real walls, lamp bases, people, map bounds, traffic and road-entry preference. The bounded candidate graph is not a continuous optimal planner. Choose progress/forward clearance and surface preference, or an escape from a real obstruction; a sideways/backwards leg is allowed. A yield destination must be a real refuge outside that vehicle's near (lane) or remaining committed turn sweep and outside its reserved rectangles, favouring paving. Finish the held multi-leg temporary path via ordinary speed-limited steps, revalidating every step. Waypoint changes can cancel a temporary bypass; a yield path may continue across ordinary outdoor route transfers so the Sim can clear first. Indoor/doorway boundaries, furniture, claims, global routes, required destinations and existing optional-destination reconsideration remain authoritative.

## Remembering approaches

The new private sparse record is keyed by stable Sim ID and physical blocker (vehicle ID with position/orientation; stationary or moving person ID; indexed static object ID; or a local approximate unclassified patch). Up to four remembered encounters per Sim, valid for 45 sim seconds since observation; moving a vehicle/person by 0.65 m, turning a vehicle more than 15 degrees or removing a person invalidates the respective record. Expired records are discarded lazily and every five sim seconds; Sim removal clears records. It is not an occupancy system or permanent avoid list. Track left/right/front/rear approach attempts and failures, last chosen side and failed searches. An actual blocked plan or a non-yield plan completed without meaningful forward progress makes that flank less desirable next time; each failed approach adds 1.1 to its scoring penalty and each attempt adds 0.12. Both sides can still be tried, particularly if the obstacle moved, and there is no global ban. Existing graph obstruction memory remains separate and may offer a longer route or reconsider an optional destination. Never abandon a required home/work/exit route just because it is blocked.

## Cooperative escape from mutual waits

Ordinary reserved crosswalks remain exclusive. The exact Jerry fixture needed more than wider paths: he was trapped outside the reserved rectangles between the bus nose and the adjacent locks. Even checking only the current holder's *future* sweep would not let him escape to pavement without that bus waiting. Therefore a tightly scoped **reciprocal egress agreement** is added to free outdoor walking only:

1. The road walker is the stopped (<0.05 m/s), **committed** vehicle's recorded actual pedestrian blocker on the previous tick, or is already that vehicle's admitted escapee. A bounded yield plan must identify a physically reachable refuge; no blanket permission for bystanders or ordinary crosswalk entry. The speculative probes do not create grants, crossing requests or admissions.
2. An actual movement into one of that same vehicle's reserved crossing rectangles is allowed only with the matching active yield plan (or existing physical admission) and a clear current-body sweep. It must be outside **every other compatible lock holder's remaining swept path**, including approach/turn/rear-clearance, checked against padded convex swept hulls in <=0.08 m sections. The grant envelope is built lazily per grant, cached only as derived geometry; check only its remaining part. Other vehicles' predictive and actual collision checks still apply.
3. Register the specific admitted Sim/crossing/vehicle (stable IDs). The cooperating owner remains stopped while the Sim is physically in a crossing it holds. The vehicle retains its grant, exit capacity and every crossing lock. Other compatible vehicles may continue if their real sweeps are clear; new grants still respect any crosswalk occupancy, and ordinary walkers cannot use the exception. V reports `pedestrian-egress`. A movement inside a reserved crossing is checked against the other holders' remaining envelopes too.
4. On real movement out of the last admitted rectangle, or actual removal of that Sim, remove the matching occupancy record. No timer expires a vehicle reservation or pushes the pedestrian. The bus can continue under its normal preview/swept checks, and releases only after its rear clears as before. The pedestrian can briefly pause at the refuge (0.8 + 0.9 × normalized patience s) and return to its unchanged destination. If an escape is interrupted, keep trying to reach a refuge; do not mark the original target arrived while still admitted in a locked crossing. Clearance verification checks this narrow admitted-occupancy invariant, physical non-overlap and both directions of the admission/holder records.

This intentionally refines the earlier whole-rectangle reservation invariant **only** for a physically checked escape from a mutually blocked stopped grant. It is neither a vehicle priority override nor a general crossing permission. A real blockage can still last if no safe path exists. It does not make an occupied bus move through someone, guarantee traffic flow, force route completion, or release locks by elapsed time.

## Inspect and test

B → Free outdoor walking:
- Expanded searches (4/6/10 m), failures/deferrals, per-tick budget and swept probe count.
- Object-shaped, wider and vehicle-yield plans, current and completed/blocked/cancelled plans, approach changes, remembered-obstacle invalidations and Sims remembering current valid observations.
- Actual admissions to reserved crossings, current admitted Sims, and vehicle-ticks yielding to those escapees (admissions are crossing entries, not unique people; two crossings can overlap within one escape).

N → selected resident: ordinary reach, most recent expanded reach, blocker kind/stable ID/position (full JSON), chosen side, temporary waypoints, result, active yielding vehicle and whether physically clearing a reserved crossing; obstacle memory shows side attempt/failure counts and failed searches. Existing recovery, personality, exact target, blocked time and meaningful progress remain. V identifies the egress waiter. No extra protocol or map format, no new settings required. Everything disabled if G free walking is disabled. For removal/revision, the second-tier logic is isolated in `outdoor-recovery.js`, with explicit calls in free-walking/recovery and the narrowly scoped admission in traffic; remove those call sites and diagnostics/tests or disable free walking to revert. The ordinary graph and vehicle physical checks are not rewritten.

`test/outdoor-recovery.test.js` reconstructs Jerry's recorded local situation, verifies clearance during admissions, stable required target, bounded physical displacement and decision/probe budgets, denied ordinary and unauthorized entry, identified obstacle and private memory, real rear-clear release, achieved onward target, and invalidation when the bus moves. Also tests all three reaches, retry ceilings, expanded hull clearance and other compatible grant holders' remaining sweep exclusion. Existing transport tests check B/N round trips in both owner modes. All 140 automated tests passed. The baseline code failed the reduced fixture after 60 s. The updated fixture admits Jerry only for the physical escape, frees the bus after 584 ticks (9.73 s), reaches the onward destination at about 1,063 ticks (17.7 s), and passes clearance throughout.

Run the focused tests with `node --test test/outdoor-recovery.test.js`. To repeat a comparable short headless default-city workload on Colossus:
```sh
npm run bench -- --raw=1 --layout=streets --counts=1000 --shops=100 --homes=500 --cars=500 --buses=50 --traffic-distribution=distributed --residents=1 --activities=1 --pedestrian-recovery=1 --free-walking=1 --seconds=55 --warmup=5 --repeats=1 --output=jerry-bench.json
```

Matched raw default-city regression (seed 42, 3,600 ticks / 60 simulated seconds; mean/p95 from ticks after first 300; same development host, one baseline run and two updated runs with identical simulation outcomes):

| Metric | Before | Expanded recovery |
| --- | ---: | ---: |
| Mean step | 9.74 ms | 10.39 / 10.84 ms |
| P95 step | 16.72 ms | 16.49 / 21.59 ms |
| Turns completed | 666 | 666 |
| Vehicles moving / waiting at end | 275 / 274 | 281 / 268 |
| Stalled Sims at end | 29 | 26 |
| Longest current no progress | 48.4 s | 12.3 s |
| Arrivals | 21 | 20 |
| Final clearance | Pass | Pass |

319 expanded searches (300 at 4 m, 19 at 6 m), 19,242 probes, 69 object-shaped, 174 wide, 7 vehicle-yield plans, 12 admitted crossing entries, 286 egress yield ticks, zero expanded search budget deferrals. This is an observation of a short raw early-city run, not a fresh Colossus benchmark or evidence that city-scale long-run gridlock is eliminated. The mean increases by about 7–11% in these samples, and the second updated run has higher P95. Both updated runs produced identical mobility/clearance outcomes, but shared-host timing varied; CPU load and changed behaviour both affect cost. These raw measurements do not establish a sustained 60 Hz rate. An expanded search is not required for most Sim-ticks. Check B/N/V live on Colossus for the recurring scenario, and G clearance. A longer representative run if useful, not an hour of soak per small adjustment.

A later stopped-bus case (Michelle #993) exposed a different issue: the square-cornered pedestrian/vehicle clearance test froze an otherwise non-overlapping walker even when stepping away. See [Vehicle corner clearance](VEHICLE_CORNER_CLEARANCE.md). Only that geometry was corrected; no additional recovery policy was introduced.
