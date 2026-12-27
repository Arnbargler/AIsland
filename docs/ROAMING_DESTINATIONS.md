# Geometry-aware roaming destinations (2026-12-26)

[The subsequent transfer fix](GRIDLOCK.md) extends validation to intermediate waypoints and checks them against both adjacent guides. This earlier change covered final roaming destinations.

## Motivation

The [bend queueing replay](BEND_QUEUEING.md) revealed five street-route verification failures at startup, increasing to ten after 1,800 ticks (2,000 residents, 300 homes, 100 shops, seed 42, 1 km irregular/curved city, free walking and life enabled). Both versions of vehicle traffic produced the same failures. Inspection showed the failing routes had valid active links, physical positions and graph transitions, but the **last randomly generated waypoint** was outside its own link's centre-safe region. For example, Joseph Taylor (#1623) had a goal at z=118.35 m while the valid corridor stopped at z=118.30 m.

`StreetWalking.chooseRoute` previously offset every mid-link destination 0.40 m to the right of the link centreline. A normal 2.2 m sidewalk can accommodate that offset; a 1.4 m corner/throat guide with the 0.35 m pedestrian collision radius leaves only 0.35 m on each side. The generated goal could thus lie 0.05 m beyond the centre-safe region. This is a route-construction error, not proof of collision, and not necessarily the reason for a long observed pedestrian stall. Free walkers may sometimes physically reach such a goal despite its invalid guide association; strict corridor walkers cannot.

## Destination selection only

In `src/server/street-walking.js`, `roamingStep` takes the existing proposed centreline position and direction. It chooses:

```js
offset = Math.max(0, Math.min(.40, link.width / 2 - WALK_RADIUS - .02))
```

The 2 cm margin matches the pre-existing endpoint waypoint bias. At ordinary sidewalk widths the original 40 cm offset and longitudinal station remain unchanged; a 1.4 m guide uses 33 cm. A very narrow guide uses the centre. `walkPoint` validates the candidate against the compiled centre-safe polygon or its actual pockets, not just nominal width or a polygon's bounding box. If the offset does not fit because of the real shape, use the same centreline station if valid; otherwise reject the proposed destination. The common roaming-route completion path also verifies the last waypoint before accepting it and before checking existing temporary goal memory. It does not modify a live actor position or force arrival.

No extra RNG draws, global search, per-tick polling, geometry changes, or new configuration. Route topology, length sampling, right-hand preference, arrival radius and memory/retry policy are unchanged. Required destinations (home/work, object use positions and explicit requests), authored link-end waypoints, local steering, free walking, yielding, backtracking, pedestrian/vehicle collision and traffic reservations are unchanged. Future map-editor geometries use their compiled link width and shapes automatically. It remains valid for a freely walking Sim to detour outside a preferred guide; that is distinct from accidentally misplacing the endpoint of a graph-backed roaming route.

The earlier seeded runs may take slightly different later paths because their invalid destinations are now corrected. No artificial timeout, forced route success, position adjustment, or guarantee that all congestion resolves.

## Verification

All **206/206 automated tests passed**.

`test/roaming-destinations.test.js` covers ordinary, narrow and near-centre-only guide widths in axis-aligned and rotated geometry, actual-shape fallback and invalid-centre rejection. It also reproduces the seed-42 2,000-resident/400-building startup (no fleet needed; traffic spawns after the initial routes). The same five affected resident IDs (819, 1148, 1333, 1623, 1724) retain their originally selected junction corridors and now have valid final targets; all 2,000 initial routes and kernel clearance pass.

The user's Colossus export from the preceding bend fix (commit 3bddfee, 1,000 residents, 500 homes, 100 shops, 500 cars/50 buses, free walking, life and distributed traffic) also showed healthy running cadence: 60 one-second windows averaged 60.23 ticks/s and 4.70 ms per step, zero reported failed plans or swept collision stops, 1–11 vehicles on bends per window. The last window had 17 pedestrian recovery stalls and longest current no-progress time of 963.6 s. These counters do not identify which destination each stalled resident had; the waypoint correction does not establish the cause of those stalls.

### Matched 30-second raw replay

Same configuration as the prior bend update (including 500 cars and 100 buses, 60 Hz). All seven full verification samples now pass:

| Tick | Before invalid street routes | After invalid street routes |
| ---: | ---: | ---: |
| 0 | 5 | 0 |
| 300 | 4 | 0 |
| 600 | 5 | 0 |
| 900 | 6 | 0 |
| 1,200 | 8 | 0 |
| 1,500 | 9 | 0 |
| 1,800 | 10 | 0 |

Final arrivals: 1,181; failed plans: 0; vehicle verification: 7/7 samples; swept collision stops: 0. The final aggregate traffic stats exactly match the preceding bend-queueing replay, including 168 completed turns, 2,104 exit-wait steps and 85,241 conflict-wait steps. This is a short functional regression, not a throughput or long-run congestion comparison. It does not rule out unrelated navigation problems. Real Colossus validation remains pending; no long soak requested.
