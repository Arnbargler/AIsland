# Geometry, roads, lots and building standards

These are design contracts for original assets and geometry, not an attempt to freeze dimensions before the road/asset feasibility tests. The notation is metres; Y up, X/Z horizontal, local building origin on a declared ground/slab datum; define local frontage direction (+Z proposed) and pivot once and document transformations/rotation. All geometry, collision, slots and anchors use the same local-to-world transform (including rotations, offsets and resizing).

## Choose road profiles with vehicle envelope FIRST

Agreed scope: simple at-grade roads and sidewalks with conventional surface intersections. No elevated roads, grade-separated interchanges or subway system. Preserve curb and sidewalk continuity, physical clearance and one shared compiler; the [1950s metropolis visual direction](VISUAL_DIRECTION.md) does not require new road types.

Old 6 m roads and long buses caused right-turn/same-corner deadlocks; narrowing/shortening buses and chamfering helped. Do not design a bus that only fits rendered straight lanes. Proposed starting experiment: two right-hand-running lanes, test 3.0/3.25/3.5 m lane widths, continuous ~1.5 m or wider **clear** sidewalks plus a separate pole/furniture verge where needed. Select the narrowest practical profile that passes mixed-vehicle turning and passing tests. Profile values, curb height, corner radii, slopes, driveway openings, stop line offsets, signal/furniture clearance and allowable vehicle envelopes live in one data schema. No scattered offsets or per-model exceptions. Validate curves, short bends, T intersections, four-way, acute angles and turnarounds using actual vehicle dimensions, wheelbase, overhang and swept oriented body. Require at least oncoming cars and buses to pass on straights and compatible turns without entering inappropriate opposing lanes. Drawn asphalt/curbs and physical travel surface must match.

[Continuous road ribbons](CONTINUOUS_ROADS.md) keep exactly the same asphalt/curb/verge/sidewalk cross-section through bends and straight continuations; actual lanes and frontage must pass the shared geometry validation. Crosswalks and stop paint only at three- or four-arm junctions, inline with corner sidewalk connections; no painted or reserved crossing at a bend, straight two-arm connection or dead end. Use the actual vehicle front envelope, not centre, for the internal hold location. Clear road continuations permit rolling entry; real blockers still require a stop. See [road continuations](ROAD_CONTINUATIONS.md). Signals near-side facing the incoming lane, outside usable sidewalk clear width and asphalt, derived from real geometry; include T junctions. Avoid lamp/tree/stop conflicts and inaccessible corners. Signals, lanes and sidewalk graphs are built from the same compiler. See [Navigation](NAVIGATION.md).

The user-approved street appearance is brick-pattern sidewalks with simple grey curbs and Main Street acorn-style lamps. Use tileable atlas surface detail for paving and shared signage textures, not individual brick meshes. These material and fixture choices do not alter clear-width/turning requirements or the physical/compiler contracts.

## Lot and frontage contract

Define each lot type with a compact polygon/envelope, footprint of shell(s), permitted height/slope, front/back/side clearances and explicit ports. Do not use a huge bounding circle or decorative empty tarmac as the lot. Allow a catalogue of small/medium/large lot profiles compatible with several buildings, corner plots and side parking where needed. A model declares its minimum usable frontage width/depth; generator/editor choose the same compatible lot, not arbitrary scaling or silent collision tolerance.

Per-placement metadata (conceptual; schema to implement when needed):
- ground datum, local pivot/front vector, full legal plot bounds, actual shell bounds including protrusions, outdoor yard/parking/pad/driveway and separate approach corridors;
- pedestrian entrance portal(s) and exterior sidewalk port(s), slope/reachable path, driveway/parking port(s) and continuous curb support; turn/pull-in clearance;
- crosswalk exclusion area and required roadside clear buffer; bus shelter boarding alignment/accessible forecourt;
- enclosed room/storey volumes and public/private/secure/sheltered/outdoor regions distinct from plot bounds;
- capacity derived from validated seat/bed/work/student slots, not the building category label.

Keep houses/shops close to the road without wasting land; setbacks determined per profile, not one arbitrary large empty pad. Test frontage along curves/chords; ensure support along the whole driveway edge. Corner plots respect junction clearance. Larger civic lots can have explicit parking or apparatus lanes, not a single fake footprint. Map editor displays all envelopes before confirming placements. Reject or revise invalid lots early; no residents spawn at unreachable doorsteps.

## Modular building geometry

Start with an original small set of wall/window/door/roof/floor/stair/foundation modules. Propose a practical modular grid (e.g. 0.25 or 0.5 m horizontal, nominal 3 m storey) to be ratified by the first prototype kit; permit architectural variety and exact dimensions from a coherent shared scale. Standard module connector planes, wall thickness, openings and supported spans, floor/ceiling/roof junctions and stair step height/rise/run; avoid z-fighting, visual gaps, light leaks, inaccessible stair surfaces and overlapping geometry. Wall openings and window/glass collision should follow the visual assembly. Model render surfaces with correct faces/normals; classify opaque/translucent and emissive parts. Prefer data-configured variants using the same construction modules rather than one building class per design.

## Furniture, people and public service envelopes

Interaction slots are explicit stable IDs with contact anchor, facing/pose, body clearance, approach/exit positions and actions. A 3-seat bench means three independent reservations and clear approaches; a bed's get-up foot exit must be physically reachable. Verify aisle width, multiple occupied seats, door open/swing, movable furnishings and all floor transitions using real collision and route planner. Only assign homes from actual usable bed slots; capacity counts include children/employment/shelter rules separately. See [Assets](ASSET_PIPELINE.md).

Bus stop: compact road-facing footprint with a safe boarding port on the served curb, sign, benches (two three-seat benches as a useful design goal), real standing/waiting area and unobstructed aisle. Shelter waiting counts as safe off-road occupancy, not a person blocking an intersection (boarding and actual roadway still detected). Bus design: small single-door shuttle, drive and turn envelope first; driver seat and compact passenger layout (nine is a useful initial goal, not a binding dimension). Prefer real walking into/out of bus using the same interaction/portal system where affordable; passenger state relative to vehicle while aboard. Decide final seating after clearance tests.

No detailed art until moving-entity milestone passes. Then use simple placeholder geometry to validate roads and lots; first detailed original models only after geometry contracts stabilize.

## Implemented Phase 2B profile

See [Phase 2B](PHASE2_MOBILITY.md) for measured/validated geometry: 7 m straight road, junction-only 0.8 m apron, clear 2.2 m walkway, compact car/shuttle rear-axle swept turns, standard 12/16/24 m frontage ×18 m deep lots and 2 m entrance approaches. These are provisional tested envelopes, not final building or bus designs.

## Exterior openings

Include [working exterior doors](EXTERIOR_DOORS.md) at every pedestrian entrance on new buildings. House doors swing inward. Preserve the full navigation clearance with the panels open, keep the swing clear of furniture and switch approaches, and leave interior openings clear.

## First tested shop

[Phase 3A](PHASE3_SHOP.md) uses an 8 × 12 m shell, 3.3 m walls, at-grade 1.70 m clear doorway and 2.36 m clear height on standard lots. Initial walking corridor has 1.6 m width leaving margin for the 0.35 m agent radius; actual solid wall parts and the compiled center-safe graph are validated together. These are prototype dimensions, not a universal door or building standard.

## Compact front parking prototype

[Phase 3B](PHASE3_FURNISHING.md) uses the same nominal 12 × 18 m lot, now 8 × 10.5 m shop shell at 5.5 m front setback, two 2.9 × 5.2 m parking bays and a separate central 2 m pedestrian approach. Derive at-grade driveway ports, curb cuts, preserved brick pedestrian crossing, bay targets and visual markings from the same lot transform. No drive-through traffic is permitted until swept maneuvers, pedestrian arbitration and capacity reservations have their own tests. Future building recipes should accommodate compact parking where physically compatible; no fake ornamental spaces.


## First residential lot compatibility

User explicitly prefers flexible plot dimensions over universal standard lots. [Small houses](PHASE3_HOMES.md) each use their own footprint with a 3 m front setback, 0.38 m minimum side clearance, 0.8 m rear clearance and no driveway. Any larger compatible authored plot is allowed, including fractional dimensions. Generated homes use varied compact plots while retaining road frontage midpoints; the shop-specific 12 × 18 m prototype does not define an island-wide standard. Maintain independent driveway and walkway geometry and reject physical fit failures rather than shrinking a building or parking space to force a placement.
