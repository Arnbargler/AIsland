# Curved roads, arbitrary headings and rotated lots (2026-12-26)

User requested editor-ready road and lot geometry, rather than baking an orthogonal city grid into the simulation. Two actual curved roads now appear in the normal 1 km city, with compact buildings sitting at varying headings instead of remaining aligned to the X/Z grid. This is a foundation for the future map editor, not an editor UI. **Latest:** [irregular streets and dead ends](IRREGULAR_STREETS.md) extends this design with arbitrary approach headings and real terminal bulbs. The results below describe the previous curved-grid baseline.

## Review and compare

`npm start` uses the existing 1,000-resident / 500-home / 100-shop / 550-vehicle LAN city preset with the curved district enabled. In **G → Curved street** the camera moves above one of the two bends. Inspect the sidewalks and driveway ramps in first-person view; use the existing pedestrian-route and vehicle-turn-path debug options to see real route geometry. In G server settings, **Curved-road district** toggles the generator choice on reset. For the original straight full city from the command line use `npm start -- --irregular-roads=0 --curved-roads=0`. To reproduce this document’s curved grid use `npm start -- --irregular-roads=0`. Explicit layout and low-level benchmark defaults remain straight unless `--curved-roads=1` is specified. Very small generated grids (fewer than four nodes along an axis) do not have room for the demonstration bends.

## Authored road records

Existing schema-v2 world definitions with profile `main-street-v2` remain valid. The new optional fields are additive; old versions of the compiler do not understand them. All distances are metres, angles radians in the horizontal X/Z plane measured from +X toward +Z.

- Node: `{id,x,z,angle?}`. The optional angle rotates the whole junction frame, including crossing areas, markings, corner pockets, taper attachments and validated vehicle turns. Omit for the old frame. Nodes without explicit headings keep the established orthogonal **local** four-port pattern (0 = +X, 1 = +Z, 2 = −X, 3 = −Z before rotation). They can be placed at any compass angle independently.
- Edge: `{id,a,b,ports?,curve?}`. A and B are stable authored node IDs, not rendered vertices. Straight roads infer their local ports from the chord if aligned. For a bend connecting differently oriented frames specify `ports:[aPort,bPort]`, both ports pointing out of the corresponding node. An ordinary diagonal straight road is a connection between matching rotated ports. Multiple straight and curved edges can coexist. Road geometry uses a single path through the exact port positions, so there is no extra simulated intersection merely because a curve was tessellated.
- Optional curve: an ordered array of cubic Bézier segments. Each has absolute X/Z points `c1`, `c2`, and `end` for every intermediate segment. The last segment has only `c1,c2`; its endpoint is derived from the destination port. The path starts and ends with straight leads from the node centers (junction reach + 8 m, where the legacy reach is 6.72 m and the generic reach is selected by the [compact junction compiler](COMPACT_JUNCTIONS.md)). These preserve the existing taper, crossing, front-stop and rear-clearance space. Adjacent cubic controls must share a positive tangent direction; the entry and exit tangents must align with the actual ports. Up to 12 spans, bounded tessellation and local curvature validation (actual offset and padded lane clearance now validated by [continuous roads](CONTINUOUS_ROADS.md), superseding the original 24 m bound). Invalid curves, crossings of unrelated road envelopes, duplicate ports, out-of-bounds geometry and disconnected networks are rejected by the shared compiler.

Example: a 120 m road from (0,0) to (120,0) with a 10 m bend through its middle. This is an edge excerpt, not a complete connected map.

```json
{
  "id": "r-curve",
  "a": "node-a",
  "b": "node-b",
  "ports": [0, 2],
  "curve": [
    {"c1":{"x":29.81,"z":0},"c2":{"x":44.91,"z":10},"end":{"x":60,"z":10}},
    {"c1":{"x":75.09,"z":10},"c2":{"x":90.19,"z":0}}
  ]
}
```

The generator itself writes these same records. For the default seed it bends one central east/west road and a nearby north/south road. It preserves straight-road lots except those violating the new road envelope, proposes compact new tangent-aligned parcels with a slight setback, then uses the ordinary building placement selectors. Invalid manual parcels are never silently discarded by the compiler.

## Authored lot records

The existing `{id,road,side,start,width,depth}` record still denotes a compact frontage plot. `start` and `width` specify the frontage interval along the compiled road centerline distance from A, and the rectangular plot width; side is ±1 relative to the road direction. The midpoint of that interval is the lot's frontage anchor. Depth is independent of width and no fixed named profile is required. Road distance is the sampled path length, not a coordinate on the X or Z axis.

Optional `setback` (0–30 m) moves the lot's front edge outward from the road/sidewalk boundary along its local normal. `angle` sets the absolute angle of the building/lot front vector; if omitted, use the local road tangent's perpendicular pointing toward the road. This allows continuously variable compass headings, including an independently turned parcel on a straight or curved street. The direct connection must face the road and actually fit; a parcel facing away would require a different, explicitly authored access route (not supported yet). Example of an independently turned plot on the previous road:

```json
{"id":"corner-home","road":"r-curve","side":-1,"start":54,"width":12,"depth":18,"setback":4,"angle":1.35}
```

Compiler derives the exact convex rectangle, shell footprint, door transform, wall/furniture collision rectangles, window anchors, parking pads, sidewalk port, and access connector polygons. Actual polygon separation, not AABB overlap alone, determines whether a rotated plot fits. Sidewalk, driveway and approach patches join actual road-edge samples; independent bay widths and the central pedestrian connector are checked for overlaps with each other, other plots and road envelopes. A building recipe still uses its original local coordinates and minimum usable dimensions. Its shell, composed furniture, doors, use positions and collision all inherit the same arbitrary orthonormal frame. No duplication of recipes or textures. Future editor can preview this exact placement by modifying source records and calling the same validator; preserve stable IDs and reject invalid edits. When a road is reshaped, the editor must deliberately maintain or migrate frontage station references; the compiler will not invent new locations to cover an invalid edit.

## Implementation and runtime separation

- `src/shared/road-path.js` constructs a bounded, adaptively sampled centerline and interpolates its tangents. All offset strips use the same station samples and continuous offset edge interpolation, including at intermediate lot/paint anchors. Only the curve's interior has dense samples; straight lead-ins and existing straight streets retain cheap linear geometry. Lane offset paths have their own cumulative physical distance so a vehicle does not take the chord through grass or use an incorrect speed during the bend.
- `src/shared/planar.js` supplies exact convex polygon containment, segment clipping, fit/overlap, oriented rectangles and radius padding, with AABBs for broad phase. Legacy cardinal rectangles remain compact and preserve their exact fast arithmetic. The shared street compiler consumes this geometry for road envelopes, lane center paths, pedestrian links, lot accesses and turn attachments. Vehicle body outlines with safety padding are checked along each curved lane at compile time for both car and bus profiles. Sharp turns fail early. Rotated junctions reuse the prevalidated local conflict templates in their own frames.
- `src/shared/mobility.js` connects sidewalk tessellation anchors into the real pedestrian graph with oriented safe corridors; short pieces are not authoring nodes or junctions. Doorway/interior links are transformed with the building. Existing sweep, progress, recovery, driver rules, crossing grants, reservations, speed/spacing and free-walking policy remain; rotated crossing reservation regions are tested against their actual convex geometry. Ordinary straight lane poses stay constant-time; curved lane poses use a binary search of static distances. Runtime never generates road or building geometry.
- `src/shared/surface-relief.js` consumes the same exact strips and footprint polygons. Kerbs, verges, lane paint, ramp mouths, lot connectors, building foundations, ground camera heights, lamps and night pools follow the actual shape. New ramps at the curved driveway use continuous shared stations, not a floating rectangle across the curve. Both the browser and the headless server consume the same authored map and compile identical geometry. The client still batches terrain by its existing materials and instances lamp geometry. No new assets, shader passes, packet fields or per-frame curve tessellation.
- `src/server/traffic.js` consumes offset lane motions and rotated junction transforms using existing traffic state and collision geometry. Its cold obstruction probes follow the actual curved lane rather than a long straight chord. The normal approaching-vehicle anticipation still uses local heading, while the actual per-step swept-body check follows the sampled path. No new priority or deadlock-clearing behaviour.

## Validation and bounded scope

Seed 42, normal 1 km city with 600 buildings and 550 vehicles, straight vs curved generator:

| Metric | Straight | Curved |
| --- | ---: | ---: |
| Authored roads / junctions | 144 / 81 | 144 / 81 |
| Curved roads / lanes | 0 / 0 | 2 / 4 |
| Lots | 1,019 | 1,021 |
| Buildings / rotated | 600 / 0 | 600 / 14 |
| Pedestrian links | 8,950 | 9,212 |
| Terrain/street submitted mesh triangles (including instances) | 408,788 | 417,824 |
| Potential street mesh draws | 15 | 15 |
| Final mixed-city clearance check (600 ticks) | Pass | Pass |
| Vehicle turns in short replay | 46 | 51 |

~2.2% more street triangles, no extra street mesh draws or texture assets. The building kit is unchanged. These are cold CPU-side mesh counts, not GPU frame timing. Short raw replays passed, but development-host step timings varied during concurrent test load; no Colossus throughput claim or meaningful performance A/B. The old straight configuration reproduces the exact pre-curve 600-tick digest `af10aa427542f13171c550dcfdcdf651d786d72848ad924726b797965cb410d1`. The curved map changes trip locations and replay by design. Real browser review and user observation on Colossus/Thinker remain pending.

Regression tests include deterministic map round-trip/reordering, real convex footprints and clearance, arbitrary absolute lot angle, walking a complete curved-sidewalk route into a rotated building, a bus traversing the curved lane, two differently rotated junction frames connected by cubic spans and actual turn reservations/rear clearance, malformed and too-tight controls, continuous driveway elevation, total surface coverage and mesh raycasts. All 174 project tests passed, including the six new curve regressions. Twenty-four additional curved generator/compiler combinations passed across 400, 500 and 1,000 m maps and eight seeds each. The existing full-size worker reset/reconnect exercise also uses the new default. Run `node --test test/curved-streets.test.js test/city-start.test.js` or `npm test`; no long soak needed just to inspect the curve appearance.

**Subsequently implemented:** skewed relative-arm junctions and degree-one terminals (see [irregular streets](IRREGULAR_STREETS.md)). **Not yet implemented:** five-way or very acute junctions, roundabouts, nonrectangular lot outlines, arbitrary rear/side or kinked driveway routes, parking manoeuvres, raised grades, and an interactive map editor. These are deliberate separate follow-up geometry/validation tasks. The local junction frame/template is separate from the centerline and exact polygon/footprint representation, so additional junction types need not duplicate the road, lot, rendering or vehicle controller. Do not tessellate a bend into lots of fake junctions, hard-code editor-specific geometry, or use AABB-only collision for rotated objects.
