# Compact angled junctions and crosswalk-free dead ends (2026-12-26)

**Subsequent geometry refactor:** [continuous road ribbons](CONTINUOUS_ROADS.md) now replaces the two-arm core/throat geometry with tangent fillets; compact sizing remains the compiler for true angled and terminal junctions.

**Subsequent correction:** [road continuations](ROAD_CONTINUATIONS.md) also remove crossings/stop paint from two-arm connections and stop paint from terminals; clear low-degree connectors permit rolling entry. The geometry comparisons below describe the compact sizing milestone before that policy change.

## Why

After the irregular city went live (parent `59e2e2f`), the user reported that intersections had become huge. The initial proof-of-concept used 18 m from every generic junction centre to each road mouth (36 m nominal opposite-mouth span), with a 14 m convex asphalt core and 4 m straight throat. This was much larger than the original 6.72 m legacy approach and not a permanent design requirement.

User approved the compact redesign: keep angled/curved roads, real bus turns and pedestrian connections, retain existing collision and behaviour, shrink to the smallest validated size within the current geometry family, and remove physical crosswalks from dead ends. The normal walk graph should go around the turnaround; free walkers can still elect to enter unmarked asphalt using the existing rules.

## Compiler contract

No new authored fields, protocol messages, textures, world heights, or live movement policies.

1. `streets.js:prepareJunctions` resolves actual occupied ports using `road-path.js:roadPorts`, before making any road frames. It uses the same procedure for generated and editor-authored definitions. Legacy non-terminal nodes without authored headings retain the original 6.72 m geometry and original crossing/turn templates. Headed nodes and all degree-one nodes use the adaptive geometry; no per-generator traffic exceptions.
2. `mobility.js:sizeJunction` calculates an initial core using actual adjacent approach separation. With paved half-width R = 6.72 m and smaller angular separation θ, the non-overlapping full-width throat lower bound is R / tan(θ/2), plus 0.01 m numerical margin. Use the largest such bound and a 4.5 m small central disk (road apron half-width 4.3 m plus 0.2 m to avoid degenerate tangent offsets). The crossing fits on a 2.2 m straight throat rather than the former 4 m throat. For opposite arms θ = 180°, the angle term tends to zero. These are geometry bounds, not a uniform clearance radius stopping actors.
3. Round the core up to the next 0.25 m increment. Build exact convex core/offset paving/throat shapes with `junctions.js:junctionGeometry`. Test the actual throat and perimeter guide segments using the same radius-safe maximum-width predicate as the final pedestrian compiler (walking pavement profile 2.2 m, existing safe guide minimum 1 m). Test every legal car and bus connector using the original tangent/arc/straight paths, original right radius 3.6 m and left radius 5.08 m, body sampling up to 0.08 m spacing and original 0.12 m body padding. Coverage checks include adjoining straight lane pieces for physical overhang. An invalid candidate is enlarged by 0.25 m and retried, never given a tighter vehicle radius or narrower physical sidewalk. Accept the first valid candidate within the 18 m maximum reach; otherwise reject the map. This is the smallest verified size in this fixed convex-core, full-width-throat, 0.25 m design family, not a proof of global geometric optimality for all possible intersection shapes.
4. Reuse those validated sampled paths in the template compiler. Swept-bus conflict raster and actual affected crossing regions are still derived from the same paths. The existing traffic controller, driver priorities, local steering, pedestrian personalities, swept collision, free-walking preference gates, speed and reservation ownership are unchanged. Only compiled geometry and the resulting locations/lengths of paths and protected areas change. There is no sizing computation at simulation tick time.
5. The selected reach determines lane endpoints, road shoulders, stops, sidewalks, curves (reach + 8 m lead), lamp/driveway/lot stations and generated lot clearance. Generated curve controls use the actual selected endpoint leads; placement ranking reuses those road frames. Saved/authored headings, ports, curve controls and lot definitions are still canonical schema v2; the derived sizes and sampled paths are not serialized into authored JSON. The shared compiler reconstructs them on both server and client. Previous absolute curve controls/very near lots are revalidated against the new geometry instead of silently shifted; an old incompatible map would need an explicit editor correction. A generated reset naturally refits lots/building placement.

A wider intersection is appropriate when approach headings are close together. The 55° minimum heading separation, maximum four arms, shared road profile and no five-way/roundabout design remain unchanged. The eventual editor can expose safe configurable sizing when that feature is designed; it currently needs only correctly connected ports.

## Dead ends

The terminal uses a separate physical sizing rule rather than an intersection crossing throat. Keep the original forward-only 4.5 m radius semicircular U-turn and cubic lane shifts. Size the circular core to the outer bus-front corner sweep (including pad and 24-sided disk chord margin); round up to 0.25 m. Ensure the lane-shift reach is at least sqrt(6 × lateral shift × largest minimum vehicle radius), from the cubic's maximum curvature. Test both vehicle footprints and the continuous perimeter as above, with a 1 m throat. Seed 42 chooses 7.25 m core and 8.25 m approach reach for every terminal; the bulb extends behind the junction centre and its actual envelope is not a 16.5 m square.

A terminal has **no crossing markings, crossing regions, ramps, graph crossing links, or crossing locks**. Both sidewalk mouth links connect continuously around the offset bulb perimeter. A driver's turn still acquires and releases its normal junction grant and remains subject to actual vehicle and pedestrian clearance, including unmarked-road braking. No special driving or forced pedestrian path behaviour is introduced; free walking can still take a physically valid shortcut depending on its existing preferences and conditions. Ordinary strict graph walking uses the sidewalk around the bulb.

## Measured default-city geometry

Exact parent and new code compared at seed 42, 1 km, 600 buildings, irregular + curved roads enabled. Here span = 2 × reach (comparison of approach distances, not a claim that every multi-angle junction has opposite arms). Footprints are summed compiled core/throat pavement envelopes, including road plus sidewalk.

| Metric | Before | Compact |
| --- | ---: | ---: |
| Generic non-terminal junctions | 53 | 53 |
| Mean approach reach (m) | 18.00 | 9.43 |
| Nominal mean span (m) | 36.00 | 18.85 |
| Minimum / maximum reach (m) | 18 / 18 | 6.70 / 10.95 |
| Total generic junction footprint (m²) | 40,760.48 | 16,147.85 |
| Terminal approach reach (m) | 18.00 | 8.25 |
| Terminal total footprint (m²) | 2,968.52 | 1,713.62 |
| Total rendered asphalt area (m²) | 125,313.51 | 116,047.72 |
| Roads / curves / total junctions | 125 / 2 / 86 | 125 / 2 / 86 |
| Total crosswalks / dead-end crosswalks | 250 / 6 | 244 / 0 |
| Narrowest angular guide width (m) | 1.30 | 1.30 |
| Mean angular guide width (m; link counts differ) | 1.92 | 1.92 |
| Lots / actual buildings | 1,332 / 600 | 1,480 / 600 |
| Streetlights / pedestrian links | 818 / 11,165 | 950 / 11,435 |
| Relief total coverage (m²) | 1,000,000 | 1,000,000 |

The generic footprint decreased about 60.4%; street lamps/lots are regenerated because more frontage is available. Surface complexity and route lengths change accordingly. On this shared development environment, one generation/compile pair took 187/6,369 ms before and 679/3,794 ms after (generation now prevalidates junctions as well; shorter turn paths reduce work in the main compiler). These are uncontrolled single samples, not a Colossus timing guarantee.

## Verification

- **184/184 full automated tests passed** (Node v24.24.0), including actual HTTP module graph and full worker reset/world/frame/roster/reconnect. Independent bare startup also returned the junction HTTP module, first default-world/WebSocket frame with 1,000 residents, 550 vehicles, 600 buildings and a server clearance pass.
- 41 varied seed/size combinations compiled (410, 500, 600 and 1,000 m; five full 600-building cities). Every terminal had zero crosswalk regions/locks.
- Matched parent/new 600-tick irregular city live kernel replay: 1,000 residents, 550 vehicles, 17 → 28 completed turns, both zero failed plans/collision stops, both clearance passed at each sampled second and at end. This is a short startup geometry smoke, not an established throughput improvement. Raw mean step samples 12.50 → 14.41 ms on uncontrolled development host (not a matched performance claim).
- Original straight-grid full-city 600-tick replay matches parent exactly: both 45 turns, clearance pass, identical digest `6f9e42cbefe807c19e3aca9e51d574a1de8c8538a46339d7fe430a8444ab2177`. No legacy grid motion change.
- Exact skewed Y and 55° authored junction fixtures verify compact-vs-wider adaptive reach, all legal continuations, unchanged minimum curve radii, padded bus body corners on actual rendered asphalt, shared resolved lane endpoints, and geometric surface/sidewalk alignment.
- Strict graph walker reaches the opposite terminal mouth entirely through the bulb perimeter; physical bus drives around the terminal and releases its normal grant without a single crossing lock. No phantom painted stripe or crossing node at a dead end. Existing curvature, rotated building, doorway, traffic, crossing-preference and renderer relief regressions are part of the full suite.
- Actual Colossus/Thinker visual review remains pending. Review with G **Angled junction**, **Dead end** and **Curved street**. No extended soak requested.
