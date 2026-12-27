# Continuous driving lanes and bend queueing (2026-12-26)

A 2,000-resident/600-vehicle Colossus screenshot showed backed-up traffic on both approaches to a bend with considerable empty pavement on the curve. Although the road ribbon was already continuous visually, the server still treated that two-arm node as a reserved turn: one vehicle per direction, an approach hold point and an empty downstream entry required. The user wants bends to hold ordinary traffic, not behave as intersections.

## Runtime compilation

- The authored road schema, surface ribbons, pedestrian network, crossings, lots and validated car/bus poses are unchanged. Shared compiler two-arm connectors remain geometric descriptors. `src/server/traffic-lanes.js` concatenates each directed authored road lane, the exact transformed continuation poses, and the next directed lane for every maximal nonbranching chain. It checks position and tangent continuity at the seams. A straight two-arm join is treated the same as a bend. Single unjoined lanes retain their original representation.
- Each runtime lane has one cumulative chord-distance station and occupant set. Its identity is the first directed authored lane ID. Individual authored lanes and bend pieces remain identifiable with their own station intervals. The original road IDs remain in the authored map. The mapping from authored directed lane to driving chain connects existing real-junction turn paths to the right endpoints.
- A two-arm-only closed circuit has two opposite directed loops, with ordinary following across the wrap seam and no grant, forced stop or next intersection. A chain that returns to a genuine junction is instead an open lane with normal admission at its end.
- At a bend, normal car/bus speed, leader gap, braking and physical swept-body/pedestrian clearance apply. More than one vehicle in either direction may occupy the same curve, including stationary vehicles. No reservation, exit-space requirement, special turn speed or stop point exists at the two-arm seam. Curve-aware lookahead uses the actual upcoming path, not a chord across the curve.
- At a true T/Y/X intersection, the same grants, crossing priority, conflict checks, downstream entry-space requirement and rear-clear release continue to apply. That entry space now includes the beginning of the entire next driving chain. A terminal U-turn still uses its existing rolling admission and rear-clearance checks. No changes to pedestrian avoidance, collision geometry, intersections' visual geometry, clock or resident decisions. No forced moves, deadlock timeouts or artificial queue limits.
- Spawning samples valid physical lane segments, now including bend space, with existing body and following-clearance checks including the closed-loop seam. Distribution modes remain available; the new chain/segment structure changes seeded traffic trip sequences and spawn placements, so historical replay digests and grant counts are not directly comparable.

## Editor and diagnostics

Topology decides what is a junction. Adding a third road to an authored two-port node naturally splits its merged lanes on compile and reinstates genuine junction grants/crossings. Removing that third arm reverses the process, assuming valid geometry. The editor need not manage reservations or encode a different bend format.

B Test traffic reports driving lanes, closed loop lanes, vehicles on bends and stopped on bends (instantaneous rear-axle occupancy; stopped is speed below 0.05 m/s). V lists the current physical segment and kind, logical lane ID and station/length, and next actual junction/hold point when applicable. Export includes the same fields. Completed-turn/grant counts now exclude two-arm passage; vehicle wait counters and clearance checks are still available. Congestion can propagate through a bend naturally, and genuine junction gridlock is still possible.

## Regression coverage

`test/road-continuations.test.js` covers clear normal-speed travel through cardinal/angled bends and straight joins, at least three cars queued on the curved part behind a stopped downstream leader, then resuming movement without a bend grant; opposing buses, closed-loop seam gap/wrap, and topology recompilation after adding a third arm. The explicit-curve fixture in `test/curved-streets.test.js` now uses an actual three-port junction to verify its protected crossing and live bus exit into the continuous lane. Existing true-junction, terminal, swept collision, pedestrian and traffic stress tests remain relevant.

All **204/204 automated tests passed**. Short raw functional replay (1,800 ticks / 30 physical simulation seconds) against parent 5e293d0 using seed 42, 1 km, life/free walking enabled, 2,000 residents, 100 shops, 300 homes, distributed traffic, assumed 500 cars + 100 buses to approximate the screenshot:

| Metric | Parent | Continuous lanes |
| --- | ---: | ---: |
| Authored directed lanes | 250 | 250 |
| Runtime driving lanes | 250 | 214 |
| Runtime junction/terminal controllers | 86 | 68 |
| Vehicle clearance checks (every 300 ticks including startup) | 7/7 | 7/7 |
| Swept collision stops | 0 | 0 |
| Grants | 320 | 209 |
| Exit-wait steps | 6,031 | 2,104 |
| Conflict-wait steps | 117,276 | 85,241 |

The updated run sampled up to 53 vehicles on curved bends (including initial spawning); the deterministic queue regression, not that startup occupancy number, proves that a stopped leader can generate a multi-car queue on a bend. At the end of the replay, 394 vehicles were waiting versus 343 before, so this is not evidence of universally faster traffic. The grant counts exclude the removed bend grants and seeded traffic trajectories differ. This was not a controlled timing benchmark or a long-run gridlock claim.

**Separate pre-existing issue:** the aggregate kernel verification returned false in both versions at every sample. Street-route verification reported exactly the same invalid-route counts (5, 4, 5, 6, 8, 9, 10 at ticks 0 through 1800); free-walking verification had zero failing residents, and all independent vehicle verification calls passed. This is observable even at initialization on the parent; investigate resident-route validation separately if desired. No pedestrian fix was bundled with the bend update. The later [roaming destination correction](ROAMING_DESTINATIONS.md) identifies and fixes the invalid endpoint generation without changing movement. Live Colossus visual/performance check remains pending; no extended soak required for this correction.
