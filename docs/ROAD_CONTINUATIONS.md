# No crosswalks or mandatory stops on road continuations (2026-12-26)

**Subsequent geometry refactor:** [continuous road ribbons](CONTINUOUS_ROADS.md) replaces the intersection-shaped two-arm paving with constant-width tangent ribbons and continuous verges/paint/sidewalks. The measurements below describe the earlier paint/stop correction. [Bend queueing](BEND_QUEUEING.md) subsequently removed turn admission entirely at two-arm nodes; rolling admission remains for terminal U-turns.

User observed a sharp bend with crosswalk and stop paint at both ends of its connector. Only a three- or four-arm junction should have marked crossings. A one-arm road end or a two-arm bend/straight continuation is not an intersection with competing destinations. The classification is by **occupied ports**, not the angle between roads or the number of sampled curve segments.

| Connected arms | Surface/graph treatment | Driver treatment |
| --- | --- | --- |
| 1 (dead end) | Continuous pavement around the turnaround; no crossing or stop paint | Forward U-turn; rolling admission when clear |
| 2 (straight or bend) | Continuous sidewalks on each side; no crossing or stop paint | Continuous lane with ordinary car-following; no turn grant or exit-space prerequisite |
| 3 or 4 (T/Y/X) | Existing crossings, crossing ramps, graph links and stop lines on occupied arms | Existing stop-point admission and pedestrian crossing reservations |

## One compiler, no new editor fields

- `junctions.js:hasMarkedCrossings(degree)` is the shared topology rule. Both legacy rotated-cardinal and arbitrary-heading junction geometry omit the marked crossing regions and stripes when degree is below three. `streets.js` also omits stop paint at those endpoints; centerline paint, curbs, widths, corner shapes, turn radii, lanes, driveways and lots remain as before. Curved edges themselves never acquire a junction because of tessellation.
- `mobility.js:compileWalkNetwork` retains the existing sidewalk throats/perimeters (and the old intermediate throat waypoint for non-terminals) without connecting across a road at an unmarked node. Do not relabel a road crossing as a corner! Both sidewalks of a bend connect to their corresponding continuation. The relief compiler derives crossing ramps only from real crossing regions, so they disappear automatically.
- Both vehicle template families keep their actual swept body paths and conflict matrices, but use an empty crossing list at one- and two-arm nodes. The traffic compiler derives `markedCrossings` with the same rule. In a future editor, adding or removing a connected road automatically changes the crossing/stop treatment on recompilation.
- A closed road circuit with only two-arm nodes has two legitimate, disconnected pavement circuits. The compiler accepts exactly this two-component case rather than inventing a painted/unguarded crossing or rejecting a valid road layout. Roaming works on each circuit; a strict graph trip between the inner and outer sidewalk has no route. Existing free walking can still use unmarked asphalt for local manoeuvres under its unchanged safety/preferences, but its global destination planner still needs a connected graph. A cross-circuit home/job trip may therefore be unavailable in a tiny stand-alone ring until we add general unmarked-road trip planning or connect a T/terminal. This limitation does not apply to our interconnected default city.

## Historical rolling admission (now terminal U-turns only)

Originally the internal per-vehicle front/axle hold location existed at every endpoint. It now exists at true junctions and terminal U-turns, not bends. It is a fallback safety boundary, not necessarily a painted line. The V inspector labels its remaining distance **To hold point**.

In `src/server/traffic.js:step`, a vehicle approaching a terminal U-turn may request its normal grant within its current braking distance plus one tick of travel and 0.5 m. A leader must leave enough room to reach the hold point. A granted vehicle slows to its existing turn speed and continues instead of first setting speed to zero. A denied grant still requires stopping at the hold point; an occupied downstream lane, conflicting oncoming turn, stopped leader or a physical pedestrian/vehicle can still cause yielding. The turn remains reserved until actual rear clearance; no forced grants, expiry, watchdogs, altered vehicle footprint, pedestrian avoidance, or modified crossing priorities at T/X. Existing B/V grant, wait and clearance statistics continue to report the underlying events (the historical `crossingsCleared` counter counts completed turn-grant releases, including those without actual crossing locks).

## Verification

Matched seed-42 full default city, 1,000 Sims, 500 cars/50 buses, 500 homes/100 shops, irregular and curved roads, 60 Hz; same authored road network with 125 edges and 86 nodes (6 terminals, 18 two-arm, 40 three-arm, 22 four-arm).

| Metric | Parent | Updated |
| --- | ---: | ---: |
| Marked crossing regions | 244 | 208 |
| Stop paint segments | 250 | 208 |
| Crossing + driveway ramps | 1,188 | 1,116 |
| Pedestrian links | 11,435 | 11,399 |
| Buildings | 600 | 600 |
| Completed turns in 600-tick replay | 28 | 32 |
| Swept collision stops in replay | 0 | 0 |
| Clearance verification (start + every 120 ticks) | Pass | Pass |

Serialized lane geometry, base surface polygons, turn paths and conflict tables (excluding crossing membership) have identical matched hashes. The 600-tick run is a short functional check, not a throughput benchmark or long congestion measurement. A real Colossus/Thinker visual check remains appropriate.

All **192/192 automated tests passed**. New automated regressions cover cardinal and angular bends, straight two-arm connections, clear bus roll-through (minimum tested speed above 2.9 m/s), normal blocked-exit stop and release, continuous sidewalk routes, no phantom crossing/stop paint/ramps/locks, and the isolated loop case. T/Y/X and terminal tests verify which road ends still have markings. Older crossing/reroute/employee fixtures now use actual T/X connections instead of depending on the removed bend crossing. Existing collision, free-walking and worker transport coverage remains in the full suite.
