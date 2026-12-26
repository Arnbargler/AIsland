# At-grade surface relief (2026-12-26)

User approved visible raised curbs, sidewalks and lawn surfaces, lowered curb entries at crosswalks and driveways, sloped driveway/pedestrian approaches and continuous brick streetlight verges. No grass tufts, elevated roads, ramps between separate road levels, terrain sculpting or new vehicle/Sim behaviour. All heights in metres relative to the existing road datum:

| Surface | Height |
| --- | ---: |
| Road / road markings' substrate | 0.00 |
| Lowered curb, outer edge | 0.025 |
| Normal curb top, brick verge, pedestrian concrete sidewalk | 0.15 |
| Off-street asphalt driveway/parking pad | 0.15 |
| Grass/lawn | 0.20 |
| Occupied building floor top | 0.25 |

Off-street parking pads are level with the sidewalk rather than at road height: the short ramp comes up from the road and stays level through the sidewalk and parking area, instead of creating an unnecessary dip back down to the proposed road-level pad. Any future roadside parking in the carriageway stays at road height. Shop and home geometry, footprint, room layouts and clearances are not changed.

## Geometry and shared source of truth

`src/shared/surface-relief.js` contains the common `SURFACE_HEIGHT` profile, building floor thickness and base height. The renderer-independent `compileSurfaceRelief(compiled, bounds)` consumes the **existing** compiled street polygons/triangles, crossings, driveway ports, lot approaches, and building bounds. It derives a coverage partition of small static convex polygons, each with an affine height plane and material ID. A 32 m spatial tile index bounds the clipping work and provides the same polygons for height queries and render geometry. Layer precedence matches existing road/taper/curb geometry; lower layers are clipped out rather than painted above them. This means raised grass does not cover a lower road or diagonal chamfer. Match and split collinear patch edges including T junctions; emit vertical faces only at a real height discontinuity. No hidden extruded box for each polygon. The street renderer batches the exact surface tops and exposed edges into the same five texture/material meshes. Existing atlas tiles are reused, including concrete for the curb faces. No new texture assets or grass blades.

- Each driveway mouth is derived from its road port, direction and existing bay width. At the center, the curb slopes from 0 to 25 mm over its existing 0.22 m width. Across the existing 0.8 m lamp verge it rises to 150 mm, using **brick**, not black asphalt. Narrow triangular side flares connect to the full-height curb and verge; the concrete walking strip stays level. Existing compiler lamp exclusions still apply to the driveway width so vehicles won't have to drive through a lamp. The road, bay X/Z shape and pedestrian network are unchanged.
- Both ends of each marked crossing receive the same ramp profile, using concrete on junction paving, aligned with the real crossing rectangle. No change to crossing width, locks, vehicle stop lines or turn paths.
- Off-street asphalt pads are tagged by `compileStreets` as `relief: 'parking'`; the original walk classification and surface/footprint data are unchanged. The former flush asphalt apron remains only in the original semantic 2D geometry; the relief overlay derives the visible curb and continuous brick from the driveway metadata.
- The existing central lot approach slopes from the sidewalk to the doorway threshold (or the 200 mm ground for vacant lots). The terrain under each building reaches the underside of the 18 mm floor slab, 232 mm above the road. The whole building renderer group, including roofs, room floors, windows, furniture, and the window pick rays' world transform, gets this single base translation. The surface sampler returns the top of the slab for the interior. There is no separate per-furniture height correction.
- Lamp bases, globes and night dots rise 150 mm together. Existing night light pools are clipped and draped over the same terrain planes at build time in one static shader batch (no individual lights), rather than hovering above the roadway or getting swallowed by grass. Painted markings and lot outlines also follow the terrain using clipped top polygons. Existing 3D vehicle instances remain on the road's original datum.

`makeStreetView` installs the relief per world revision and disposes it with the street. The server still compiles planar navigation and retains the canonical flat world definition and existing state/snapshot format. The future map editor/preview can call the same pure surface compiler; generated and authored layouts do not need separate geometry. For a later true multi-level simulation, explicitly redesign authoritative vertical navigation instead of inferring it from the rendering layer.

## Road-facing chamfer correction

The user requested the protruding square concrete nose between the crossing ramps to be **removed**, not merely bevelled. At every junction quadrant with two adjacent road arms, the derived relief replaces a triangular wedge with flat asphalt: 2 m along each road-facing edge (4.3 m from the junction center), or 2 m² per corner. The new 45° diagonal is parallel to the separate grass-side chamfer; the normal verge and straight curb remain as before. In the default 1 km city there are 256 such cuts. `ROAD_CORNER_CHAMFER` in `src/shared/surface-relief.js` controls the cut, bounded by the available paved corner depth.

The diagonal curb band follows the newly cut edge and reuses the concrete material. Its lowered ramp blends into the existing crossing ramps with piecewise planar side flares; where they overlap, the lower height wins. Nothing is raised above the original ramp. Height sampling, markings and night pools follow the same derived patches. The canonical compiled sidewalk/pedestrian corridors, grass pockets, crosswalk markings and reservations, vehicle lanes/turns, and collisions remain unchanged. No new driveable area or walkable route is declared for the visual asphalt wedge. **Later correction:** [Crossing preferences](CROSSING_PREFERENCES.md) moved this cut into a shared planar helper in `junctions.js`; free-walking perception now correctly treats its asphalt as road rather than original paving (markings retain precedence). Existing graph/routes and physical sweeps are unchanged.

Validation: all 24 focused surface/street/navigation/camera tests passed; every one of the 256 default-city corners has a flat asphalt cut, and the world still covers exactly 1 km². Regression tests cover all four orientations, flush diagonal ramps, original outer grass edges, compiled-data immutability and mesh ray intersections. The matched default-city 600-tick replay still has digest `af10aa427542f13171c550dcfdcdf651d786d72848ad924726b797965cb410d1`, 46 vehicle turns and a clearance pass. No long soak or live browser review; inspect the new edge on Colossus/Thinker.

## Actor and camera alignment

The browser computes a Sim's ground height at each received changed X/Z pose using the indexed shared surface pieces; unchanged positions reuse cached heights. Two Float32 arrays hold previous/current heights and interpolate alongside the existing X/Z interpolation, including marker centers, selected ring, picking, and follow camera. This avoids recomputing surface queries for every uncapped render and adds no snapshot bytes or server tick work. First-person view drops at the actual sampled elevation plus 1.65 m eye height, easing the small vertical height changes during normal walking (and finishing the ease at rest). The existing X/Z wall/furniture sweep, speed, free look and controls stay unchanged; a curb is not a collision obstacle. The optional debug grid sits above the finished ground. Primitive worlds retain their prior zero-height behaviour.

## Measured scope and tests

Full default city (seed 42, 1 km, 500 homes, 100 shops, 700 driveways, 1,199 lamps, 576 crosswalk ramps): CPU-side street model counts before/after, including all potentially drawn meshes (night pools included). This is not a GPU FPS measurement; no extra building triangles.

| Metric | Before | Raised surfaces |
| --- | ---: | ---: |
| Street mesh triangles (instanced count expanded) | 289,254 | 404,180 |
| Static textured terrain material batches | 5 | 5 |
| Potential street mesh draws (excludes points and debug) | 15 | 15 |
| Raw geometry attributes, indices, instance matrices | 3.45 MiB | 11.98 MiB |
| New texture files / server snapshot fields | 0 | 0 |

The extra ~115k triangles are the clipped terrain, actual curb/lawn edge faces, sloped markings and draped light pools. Meshes are still region-independent street batches, not one object per curb, lamp, slab or driveway. The terrain CPU geometry is built once per map revision; the development-host full-city street construction sample was ~1.59 s before and ~3.71 s after (includes world generation and street compilation; variable shared host, not a performance gate). No recurring mesh generation.

Matched 600-tick default-city raw replay before/after: identical SHA-256 state digest `af10aa427542f13171c550dcfdcdf651d786d72848ad924726b797965cb410d1`, 46 completed vehicle turns in each run and both G clearance checks passed. Not claiming a change to simulation speed from these short samples. Focused 15 tests pass: complete area coverage, lane/elevation checks, every ramp center and side flare, all four orientations, doorway/floor alignment, rendered ray intersections including actual curb side, raised lamp bases, elevated window clicks/furniture, and first-person/follow height. All 167 project tests passed. No live WebGL check (development Chromium executable missing) or long soak; review G Street close-up and First person on Thinker, especially a driveway, a crossing, a home/shop doorway and night preview. B captures actual client triangles, draw calls and frame timings.

To adjust: set profile heights in `src/shared/surface-relief.js`, preserve ramp and floor relationships, and run `node --test test/surface-relief.test.js test/street-view.test.js test/walk-camera.test.js test/sim-follow.test.js`. To remove, use the old plan-view renderer/height zero and local building datum; the canonical street definition, original collision and navigation policy have not been replaced.
