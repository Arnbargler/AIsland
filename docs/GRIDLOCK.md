# Pedestrian transfers and traffic queues · 2026-12-27

## Comparing another Colossus run

Use the same bare `npm start` preset on the trusted LAN and reload the browser. Keep seed 42, 1 km, 1,000 residents, 500 homes, 100 shops, 500 cars, 50 buses, distributed traffic, life and free walking. Keep 60 Hz simulation, 30 Hz publication and the 24× civil clock. The generated world matched the previous export in full, including the shops. Different decisions will change later trips, so compare the whole fleet even if car #371 never returns to the same junction.

- **B** shows stalled pedestrian transfers now and cumulative actor-steps, the last affected Sim ID if any, alternate grants, and time since the last completed turn. A steadily rising maximum wait alone can describe a single long queue. Compare changes in turns and arrivals over equal intervals alongside both groups' waits and the number moving. The alternate counter increments at admission. Completed turns increment when the vehicle reaches its new lane.
- **V** samples only while open and visible. Select a waiting vehicle or choose **Inspect largest**. Compare the last tick's primary decision to **Turn checks now**. The latter uses current crossing occupants, the representative entry request, conflicting grants, reservations, and every vehicle intruding on the needed exit space. Available space measures from lane start to the closest rear bumper or lane end. Check reservations separately. A clear turn still requires reaching the hold point and winning normal arbitration.
- **Blocking chain** follows vehicle dependencies to their end or a repeated ID. **End** jumps to the last page. A pedestrian or conflicting turn can mask a full exit. In that case the chain follows the downstream vehicle and labels the link **Via blocked exit**. The cycle length excludes any feeder and the final repeated ID.
- Export **B** and **V** during a suspected jam, before closing V or resetting. Several successive V samples help distinguish a recurring cycle from a transient wait. The old #371 wait began around 95 minutes 27 seconds into the run. The old profile covered about 8 hours 24 minutes. Compare elapsed time using server ticks divided by 60, independent of the civil clock multiplier. A **G** clearance check is useful alongside the exports.

## How movement changed

1. During roaming, destination planning and replanning, the right-hand waypoint must fit the current and next walking guides. If it misses either, the walker approaches their common node. A route with no valid transfer fails planning. Real positions, final destinations, pedestrian priority, collision tests and doorway conditions keep their existing rules. Verification now checks every intermediate point against both guides. If an active walker still reaches zero distance at an intermediate step and skips steering, the kernel counts that event separately from a rejected movement. A single step can be transient. Repeated counts merit inspection.
2. Inspection uses the same turn checks as admission, collecting simultaneous reasons only on demand. The primary wait breakdown still counts time once. The fleet scan follows one downstream dependency per stopped vehicle, preferring the closest blocking rear bumper at a masked exit. It reports sampled vehicle loops, so it can miss cycles requiring other dependencies or pedestrian-to-vehicle edges. Consecutive observations strengthen the evidence but cannot establish what happened between polls. No cycle triggers a change in state.
3. The current cars and compact buses wander without assigned stops. At admission, when the intended turn passes pedestrian and conflict checks but fails exit clearance, the driver tries the other compiled connectors in a stable order based on driver, lane and seed. Every candidate must pass the same crossing, turn and exit checks. A failed probe leaves the original request, age and random stream intact. A successful alternative acquires its own locks immediately and keeps them through rear clearance. Ordinary following, pedestrian braking and swept clearance remain active. Future vehicles with fixed stops should use the fixed-turn admission path until route-aware replanning exists.

V keeps up to 120 whole samples with a budget of 4,194,304 serialized characters, always retaining the newest sample. Only the display paginates the chain. The JSON carries ordered `cycles` and matching `consecutiveSamples` counts. Closing or hiding the inspector breaks continuity. Server snapshots and map schemas are unchanged.

## Local verification

The seed-42 city had 35,318 directed transfers between distinct adjacent guides. The original offset missed the next guide in 124 cases. Every new target fit both guides. The three reported problem locations have physical movement tests.

| Same city at 9,000 ticks (150 s) | Previous build b10497c | With changes |
| --- | ---: | ---: |
| Active walkers at invalid intermediate points | 61 | 0 |
| Walking arrivals | 170 | 181 |
| Completed turns | 1,080 | 1,123 |
| Alternate grants | 0 | 224 |
| Moving vehicles at sample | 224 | 213 |
| Swept clearance vetoes | 0 | 1 |

The changed run continued to 18,000 ticks (300 s). It reached 2,297 completed turns, 458 alternate grants and 1,032 walking arrivals. 241 vehicles were moving at the last sample. The longest recorded vehicle wait reached 107.07 s. One swept clearance check prevented movement. Full verification passed every 600 ticks. These short runs leave long-term throughput and starvation open.

In a separate five-minute stress case, 64 cars filled the four roads around a block and one car fed into it. No pedestrians were present. Keeping every original direction produced zero turns and a 64-car loop. Allowing safe alternatives from the same positions produced 490 turns, 75 alternate grants, 56 cars moving at the last sample, and zero swept clearance vetoes. This isolates vehicle dependencies from pedestrian demand.

To reproduce that stress case, use the same seed-42 city geometry. Start each queue at the car hold point and place rear axles 5.65 m apart. Use these initial turns in fleet order.

| Intended turn | Cars |
| --- | ---: |
| `n-4-6:turn:1:2` | 16 |
| `n-5-6:turn:2:0` | 16 |
| `n-5-5:turn:1:2` | 18 |
| `n-4-5:turn:1:2` | 14 |
| `n-4-6:turn:3:2` | 1 feeder |

All 227 tests passed locally. A headless Chromium check opened the default city with a local worker, selected car #371 and parsed both B and V downloads. The separate packed-loop inspector check exercised pagination and confirmed all 28 links in the export.

Run `npm test` for the automated suite. The compact regression in `test/gridlock.test.js` packs 27 vehicles including a bus, plus a feeder and a pedestrian. It verifies the hidden loop, the bus's actual clearance needs, the blocked alternative, and physical release after the pedestrian leaves.
