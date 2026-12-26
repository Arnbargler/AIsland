# Irregular street network and dead ends (2026-12-26)

The user asked for a less chessboard-like city and proof that angled intersections and dead ends work before the map editor. The default 1 km city now includes offset blocks, diagonal streets, omitted connections, short residential spurs and cubic bends. All are ordinary authored roads and junctions — no cosmetic fake roads and no graph routing special cases for the generator.

## Review and comparison

**Current two-arm design:** [Continuous road ribbons](CONTINUOUS_ROADS.md) uses a tangent fillet with the ordinary constant-width profile and validated individual lanes. True intersections and terminals retain compact sizing.

**Current sizing:** [Compact junctions](COMPACT_JUNCTIONS.md) replaces the oversized proof-of-concept with angle/body/guide-validated adaptive reach and removes dead-end crosswalks. The original release measurements below are historical; see the new matched geometry measurements.

**Startup hotfix:** the original release omitted the public HTTP allowlist entry for the new transitive `/shared/junctions.js` ES module. The [crossing preferences patch](CROSSING_PREFERENCES.md#browser-startup-regression) adds it and checks the full client import graph. This fixes the reported HTML-only, no-connection startup; the world generator itself passed the worker tests.

`npm start` uses the full 1,000-resident, 550-vehicle, 500-home, 100-shop preset with both **Irregular street layout** and **Curved-road district** on. In G, **Fit map**, **Angled junction**, **Dead end**, and **Curved street** focus the relevant geometry. The two generator checkboxes can be independently changed and applied on reset; different seeds produce different layouts. Smaller maps with fewer than four grid nodes along an axis retain the small test grid.

- Previous curved city: `npm start -- --irregular-roads=0`
- Original straight city: `npm start -- --irregular-roads=0 --curved-roads=0`
- Irregular city with straight edges only: `npm start -- --curved-roads=0`

Explicit test layouts and benchmark defaults remain unchanged. To benchmark the irregular layout, pass `--layout=streets --irregular-roads=1 --curved-roads=1` to `npm run bench -- ...`, along with the desired fleet, population and building counts.

## Editor contract

Schema v2 adds an optional `headings` array to each node. For example, a Y junction could have `{"id":"junction-a","x":0,"z":0,"headings":[0,2.2,4.1]}`. These are radians from +X toward +Z, relative to the optional node `angle` (zero by default). Edge `ports` index these headings instead of the old four cardinal slots. Each authored heading must have exactly one connected edge, with at least 55° separation between any pair. Straight edges infer their appropriate port by tangent, and curves can specify their ports explicitly. Up to four connected arms are supported. Nodes without headings retain the old rotated orthogonal template, except an actual one-edge node is now a terminal. An isolated node remains invalid.

The degree-one terminal gets a rounded turnaround bulb with one approach, a continuous sidewalk around its end (no crosswalk after the compact-junction update). Its inbound lane connects to the opposite outbound lane of the same road by a forward-driving U-turn. This also applies to an authored cardinal one-arm node without a headings array. No reversals, despawns, teleports or fake replacement junctions. A degree-two junction with non-opposite headings is an unmarked road continuation, not a substitute for an authored cubic road. [Road continuations](ROAD_CONTINUATIONS.md) use the real turn connector and continuous pavement without crossing or stop paint, and allow rolling entry when clear. Only T/Y/X junctions have marked crossings.

The original generic junctions reserved 18 m along each occupied port (14 m core plus 4 m throat). That proved visually excessive. The [compact sizing compiler](COMPACT_JUNCTIONS.md) now resolves actual occupied ports first, computes the angle-based full-width throat bound, and accepts the smallest quarter-metre core that passes full car/bus and pedestrian guide checks. The selected reach controls road leads, curves, stops, taper, lamps, markings and plot stations. Legacy nodes retain their 6.72 m reach. The shared compiler rejects bad tangent alignment, invalid angles, overlapping envelopes, disconnected roads, impossible turns and incompatible access/lot fits. No per-map editor-only fields are necessary.

## Derived geometry and movement

- `src/shared/junctions.js` creates the convex asphalt core from approach mouths and a central disk, straight throat rectangles, clipped offset curb and sidewalk bands, actual crossing regions, and continuous pavement perimeter paths. It emits disjoint convex surface pieces with the existing materials. The same pavement geometry supplies bounds checks, crossing protection, walking geometry and the relief renderer. The old road-facing corner bevel is not applied to these already angular/rounded outlines.
- `road-path.js` resolves the real ports and separate endpoint reaches. Curved/straight lanes, station offsets, frontage and driveway approaches reuse its existing path math. Lot shapes remain exactly rotated rectangles, with independent width, depth, angle and setback. The generator accepts actual fitting polygons; authored invalid placements still fail rather than silently moving or discarding them.
- `mobility.js` links the road sidewalk endpoints to both sides of each throat crossing and around the offset core perimeter (the only strict path around terminal caps). A non-crossing corridor must fit outside the actual asphalt with pedestrian radius included. At angular joins the centre-safe guide can narrow from 2.2 m to the largest validated width (minimum 1 m), but free-walking Sims can still use the full physical paving and other permitted terrain. Crosswalk IDs retain the existing mapping to traffic reservations.
- Generic vehicle turns use tangent line / circular arc / tangent line paths with existing turn radii; a dead end uses a gradual lateral shift, 4.5 m radius 180° arc, and the opposite shift into the outbound lane. Both car and bus padded body outlines are sampled and checked against the actual union of road core/throats/approaches. The terminal arc and its lane shift share a continuous heading. Conservative raster overlap identifies incompatible swept bus paths, and body overlap identifies additional affected crossing areas. Immutable per-junction templates are generated only at map compile. The old orthogonal mask templates remain shared. Existing Traffic consumes these paths, conflicts and crossing sets, physically clears the rear before releasing reservations, and still uses actual body collisions. Neither traffic priority, pedestrian personality nor recovery was changed.
- `surface-relief.js` and `street-view.js` render the same geometry with existing raised concrete sidewalks, lowered crossing curbs, brick verges/driveway ramps, road paint, and lamps; no new textures or material passes. Debug paths come from the real graph/turn templates. Client and server reconstruct the immutable geometry from the same authored JSON, not serialized triangle or path arrays.

The generator perturbs a seeded subset of interior nodes; chooses up to three non-overlapping diagonal connections by removing four adjacent block-side roads only if the network stays connected; then removes a seeded subset of non-bridge links and adds up to five terminal spurs. Other removed links can leave naturally terminating perimeter roads. It computes the actual approach headings from the retained road chords, chooses two eligible bends when enabled, then proposes frontage slots and checks real polygon fits before placing the ordinary house/shop recipes. Every generated road/lot ultimately goes through the same compiler as an editor-authored map. Changing a seed is reproducible, but is not a promise that every map size fits 600 buildings.

## Original irregular-release verification (historical)

Seed 42, default 1 km full city, compared to the preceding curved layout:

| Metric | Previous curved grid | Irregular |
| --- | ---: | ---: |
| Roads | 144 | 125 |
| Junctions | 81 | 86 |
| Angled/generic non-terminal junctions | 0 | 53 |
| Diagonal connections / terminal junctions | 0 / 0 | 3 / 6 |
| Curved edges | 2 | 2 |
| Lots | 1,021 | 1,332 |
| Buildings / non-cardinal buildings | 600 / 14 | 600 / 384 |
| Pedestrian links | 9,212 | 11,165 |
| Vehicle lanes | 288 | 250 |
| Streetlights | 1,199 | 818 |
| Street mesh triangles (all potential mesh draws incl. instances) | 417,824 | 337,719 |
| Street mesh draws | 15 | 15 |

Fewer street mesh triangles and lamps are a result of the changed map, not an optimization of identical geometry or a measured FPS gain. The generic junctions do more one-time turn/clearance compilation and generate a larger pedestrian graph; the full-size compile took roughly 6 s alone on the development host, longer under concurrent tests. Client-side street mesh construction including compile took ~11 s during another seed sweep. Colossus/Thinker real startup/reset and runtime timing/visual review remain pending.

178/178 automated tests passed, including the full worker city reset/large-world/reconnect test and four new regressions: exact skewed road and sidewalk surfaces, ordered JSON round trip, invalid heading rejection, live bus U-turn and real crossing release, bounded motion and live pedestrian trip, deterministic seed and diagonal/curve/terminal mix. 54 additional irregular configurations compiled successfully (sizes 410, 500, 600 and 1,000 m, 14 tested cases at 500/1,000 including 5 full cities, plus 40 smaller seeds). A 600-tick mixed-city replay at default counts passed all sampled and final clearance checks; 17 turns completed during the initial ten simulated seconds. No simulated resident arrivals in this short default-population startup interval; the specific route tests establish actual movement. It is not a throughput or long-duration congestion acceptance test. Original straight grid retains exact prior 600-tick digest `af10aa427542f13171c550dcfdcdf651d786d72848ad924726b797965cb410d1`; new irregular replay digest `beb75f2b8305196d8a9f84e84cb5a9b397ac5a5d3f251426112ba4499bfe3335`. No long soak requested.

Still deferred: tight/skewed arms below 55°, five-way or larger junctions, roundabouts, unsignalled parking manoeuvres, authored intermediate access paths, nonrectangular lot outlines, road height/grades and the editor UI. Generic geometry and default city are proof of concept, not final art or permanent road-design constraints.
