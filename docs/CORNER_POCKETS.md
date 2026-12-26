# Intersection walking pockets and concrete sidewalk (2026-12-26)

The user observed pedestrian bunching at intersection corners after the fair decision scheduler update. They requested a physical geometry change before further changes to decision behaviour: chamfer grass corners into walking space, keep the brick streetlight verge, and use modern grey square concrete slabs on the walkable strip.

## Physical and visual geometry

- Existing 7 m straight roadway, 0.8 m junction apron, vehicle turning envelopes, crossings, lane/stop positions, curb, 0.8 m lamp verge, 2.2 m straight clear sidewalk, lots and building footprints are unchanged. No pedestrian movement into a vehicle lane outside the existing crossing geometry.
- At each remaining grass corner between **two actual road arms**, pave a right triangle with 3 m legs extending away from the road (4.5 m² new paving per full-size chamfer). Default 1 km seed 42 has 256 chamfers. No new pathfinding nodes/edges, no shortcut across a crosswalk. Manual lots, world boundaries and unrelated street envelopes can reduce the chamfer in 0.5 m increments or omit it if the conservative bounding rectangle does not fit. Existing lots/roads never move.
- With the existing 0.35 m Sim radius, the old shared corner centre-safe square is 1.5 × 1.5 m. The new full-size shared square is approximately 3.10 × 3.10 m, more than four times the old shared centre-safe area; this includes portions of adjoining strips as well as new paving. The extra square is conservatively inset from the diagonal by radius × sqrt(2) in the coordinate sum. It is not the entire visible chamfer, so a circular body stays wholly on pavement.
- One compiler produces both the visible concrete triangle and the shared centre-safe pocket. Attached sidewalk and crossing links share that same region. The original strip stays narrow away from the corner; no whole-link widening/grass cut-through. Ordinary swept movement entirely inside the base rectangle retains the fast check. A movement straddling a strip/pocket boundary must be covered by the exact union of the rectangles (segment intervals, not merely two legal endpoints or a bounding box).
- Corridor transitions use the shared pocket when the current and next corridor both contain the actual position. This also corrects a pre-existing typo in the fallback waypoint distance test (read scalar node Z, not indexed Z). Explicit targets, steering/recovery probes, retreat clipping, passage-clearance observations and G verification use the new legal geometry. No new steering preferences, scoring budget, memory timers, collision priority, goal cancellation, admission caps, or watchdogs. Vehicles still require the existing physical/reservation checks at marked crossings.
- G's green pedestrian route debug now also outlines the centre-safe corner pockets, not the whole visible pavement. Retain this to diagnose future geometry changes.

## Materials and cost

Retain the original red brick tile only in the streetlight verge. The previous asphalt gaps at driveway aprons have since been replaced by [continuous sloped brick verge and lowered curbs](SURFACE_RELIEF.md). Add original procedural `sidewalk-concrete` tile: aligned 1.1 m × 1.1 m grey concrete squares, subtle mottling, 18 mm dark joints, 256² RGB tile covering 2.2 m × 2.2 m. The entire walking strip, driveway pedestrian crossing, junction paving and new chamfer use this material. Curbs, asphalt, grass and brick RGB hashes are unchanged.

Atlas grows from 576² to 864 × 576, still one runtime GPU texture, five rather than four batched static textured surface meshes. Each chamfer is one extra static triangle; no individual slab polygons, material per corner, extra simulation entity, or per-frame generation. Original source [recipe and preview](TEXTURES.md) use the same offline pipeline. Actual street-view visual acceptance remains with the user on Colossus.

## Tests

110/110 local tests passed. The new fixtures verify matching rendered/compiled chamfers and radius clearance at all corners, no lot/road overlap, no layout changes to underlying roads and crossings, omission for tight manual lots, exact non-convex swept-union checks (diagonal chords through grass rejected), and physical movement into the new pocket and onto an adjacent sidewalk with both recovery modes. Atlas checks retain all four original RGB hashes, aligned square joints, deterministic regeneration, and exactly one extra static material batch. Existing traffic, pedestrian recovery, claim/route, identity, transport and curtain tests pass.

Short matched-settings development raw smoke, seed 42, 1 km, 10k Sims, 50 shops/64 homes, 500 cars/100 buses, distributed traffic, all resident/activity/recovery features on, 15 simulated seconds at 60 Hz. Compare scheduler-only [previous raw result](DECISION_SCHEDULER.md#verification):

| Metric | Scheduler only | With corner pockets |
| --- | ---: | ---: |
| Pedestrian arrivals | 1,717 | 1,706 |
| Currently blocked | 1,322 | 1,480 |
| Currently queued | 1,208 | 1,378 |
| Oldest queue wait (s) | 0.55 | 0.65 |
| Max served wait (s) | 1.52 | 1.53 |
| Failed plans / vehicle collision vetoes | 0 / 0 | 0 / 0 |
| Clearance/identity | Pass | Pass |

Different trajectories, not evidence of congestion improvement. Short new run shared host CPU with the automated suite, so raw elapsed/step timings are not a controlled before/after. User should visually inspect the concrete/brick split and chamfers, then compare B/N/G with the same population, vehicle/building counts, seed, and elapsed simulated time. No long soak is required for approving the colour change. Assess sustained corner crowd progress before modifying steering or scheduling.

## Where to modify or remove

- `src/shared/streets.js`: `CORNER_CHAMFER` and compiler's corner-patch/pocket shape, lot/envelope validation, concrete and verge surface partitions. Set chamfer to zero and reset world to restore original-sized pockets; material choices are independent.
- `src/shared/mobility.js`: attach compiled safe regions to existing node/link objects; `walkPoint`, `walkSegment`, `walkSection` own geometry queries. The base `safe` rectangle remains unchanged so all ordinary interior furniture and doorway callers retain their shape.
- `src/server/street-walking.js`, `pedestrian-recovery.js`, `navigation-memory.js`: local geometry use only; do not undo physical checks when tuning routing/steering.
- `src/client/street-view.js`: batched presentation and opt-in debug. `tools/texture-recipes.json`, `tools/textures.js`: material recipe and original slab generation.
- `test/corner-pockets.test.js`: radius clearance, compiler, clipping and live traversal regression.
