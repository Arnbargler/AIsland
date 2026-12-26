# Canonical world model and future island editor

**Agreed:** editor-ready from the beginning; editor UI much later. This design is renderer-independent and applies equally to generated and authored worlds. Do not recreate the legacy editor or use its JSON format.

## Separate authored, compiled, live and rendered state

- **Authored WorldDefinition:** schema version, stable world ID, revision, seed/config + generator version, bounds, terrain definition/edits, road graph with profiles/control points/connectivity, plot polygons/road frontage references, building/module placement IDs with model IDs/versions and transforms, static objects/lighting, crossing/signal authoring overrides and later bus route/stop references. Record catalogue version/hash. Store source data, not scene graphs or meshes. Terrain samples may be immutable referenced compact data; avoid duplicating large arrays in every edit.
- **CompiledWorld:** derived revision-tagged height/mesh indices, asphalt/sidewalk/curb polygons, lane centre paths and connectors, crosswalks, plot support and driveways, collision and walkable volumes/surfaces, portals/graph/indexes, static interaction slots, render instance descriptions, metadata/capacity counts and validation diagnostics. Rebuildable cache, not a competing editable truth.
- **LiveState:** dynamic actor poses, traffic, claims, occupancy, door/light/fixture state, time and activity; separate from the map file. An editor blueprint export is not a full savegame.
- **Client presentation:** mesh instances, transforms, selection, debug labels and render settings; never the map authority.

IDs are stable strings (or equivalent persistent IDs) for authored nodes, segments, lots, placed designs, nested modules, slots, stops and routes. Internal dense numeric indices are compiled/revision-scoped only. A moved object retains its ID. Duplicates get new IDs and internal reference remapping. Avoid IDs derived solely from coordinates or placement index. Scoped floor/unit/module IDs are explicit. Maintain references when splitting/merging roads, editing lots or replacing a module; incompatible changes must be clearly rejected or deliberately migrated, not silently orphaned.

## Roads before buildings, and one shared compiler

Proposed ordered stages:
1. Normalize versioned terrain + road graph, explicit at-grade intersections (e.g. T and four-way), straight or curved logical segments and connection topology. Tessellation points are not logical intersections. Validate geometry and bounds, no zero-length links.
2. Compile shared road profiles into lane/curb/sidewalk polygons and complete junction joins. Use consistent curve tangents and bounded miters/bevels; avoid cracks, overlaps, inverted or sharp impossible turns. Derive crossings and painted stop lines only from nodes with three or more occupied ports; internal hold points and turning paths still exist at road continuations. Recompile on port edits ([road continuation rule](ROAD_CONTINUATIONS.md)). Derive roadside service zones.
3. Validate grading/terrain support, water exclusion and slope constraints using the exact terrain triangle sampling. Reserve full road/junction envelopes before lots.
4. Reserve plot envelopes along proven continuous frontage (including offsets and both approach corridors). Validate rotated footprints against road polygons and other lots, terrain, access and visibility/clearance. Keep intersections/driveways/boarding clear. Honor manual placements exactly or reject with useful reasons; don't silently substitute/prune them.
5. Compile placed catalogue modules, floors and walkable surfaces, door/stair/elevator links, collision and region classifications, semantic slots/anchors, capacities and coverage. Assert each required doorway/slot is physically reachable.
6. Compile traffic and pedestrian graph/indexes, validate connectivity/turn feasibility, signals and route/stop access. A stand-alone road ring legitimately has two separated sidewalk circuits; report unavailable required trips rather than inventing a crossing. Place scenery only after reservations; no trees/lamp posts in doors, sidewalks, driveways or boarding areas.
7. Publish immutable versioned results and render instance records atomically. Generate terrain, graph and layout using separate salted seeded streams; changing a decorative random draw should not reshuffle roads, homes or names.

Generator creates WorldDefinition from a seed/preferences; a future editor creates/modifies the same definition. Both call **the same compiler** for preview, capacity, validation and final install. No hidden generator-only allowances or different editor collision geometry. Use deterministic seeds, independent streams, canonical ordering and stable generator/catalogue versioning; test same seed+version reproducibility. Show requested vs actual population/housing/job/placement capacity (not fabricated capacity for failed placements).

## Editor API design (deferred UI)

The shared library should expose pure validation/compile functions and serializable errors with affected object IDs and coordinates. Operations are declarative commands (add/move/rotate/delete/split road, place/duplicate module/plot, set terrain/control points, assign signal or route) against a specific base revision. Preview/commit/reject transaction; support reversible operations and undo/redo without rolling back simulation state. Use bounded versioned JSON import/export with schema validation, limits, explicit unknown-field/version handling and migration policy; no eval. Large previews/compiles run off the simulation thread; cancel stale preview requests. Avoid recomputing full static data every UI drag; incremental dirty-region compilation can wait until a full compile is measured.

Future UI: north-up top-down plan, grid/magnetic snapping of actual endpoints/frontage before free placement, optional freeform curves, road/lot/building/transport palettes and contextual thumbnails derived from true original asset definitions. Select/move/rotate/delete, undo/redo, import/export, host validation and an atomic apply to a new world revision. Visualize setback, plot and footprint separately, entrances, driveway, parking and pedestrian approach, crossing/corner/turning envelope, bus route loop and stops, signal approach orientation, rejected placements and capacity. Route authoring follows actual graph edges (not arbitrary straight lines), permits streets with no stops and closed loops, and preserves IDs on graph changes or reports invalid references. Support procedural generation independently and optional mixing of authored and generated zones. No editor implementation until requested.

## First milestone's minimal schema

Define only version, world ID/revision, seed, bounds, flat terrain/default walking surface, optional fixture obstacles and stable placement IDs. A serializer + validator + simple compiler is enough. Prove generated and tiny authored fixtures compile through the same path. Design extensibility rather than implementing unused roads/buildings/terrain edits now.

## Phase 2A implemented subset

Schema v1 remains the Phase 1 fixture. Schema v2 adds a single flat orthogonal road graph and edge-relative lots, compiled by the same renderer-independent module for generated and hand-authored maps. See [Phase 2A](PHASE2_STREETS.md) for fields, validated constraints and deferred curves, turning paths, placed assets and editor UI.

## Phase 2B implemented subset

Street profile `main-street-v2` now derives junction apron and taper surfaces, validated directed vehicle connectors, conservative turn conflict tables, clear pedestrian corridor graph and connected standard lot approaches from the same authored nodes/edges/lots. No extra editable copies or per-tick mesh data. See [Phase 2B](PHASE2_MOBILITY.md); [Phase 2C](PHASE2_TRAFFIC.md) uses these compiled connectors and crossing areas directly for a live mixed test fleet. General asset placements and editor UI remain deferred.

## Phase 3A implemented subset

Schema v2 optionally authors `streets.buildings` as an array of `{id,lot,recipe}` records. The shared compiler validates one compatible catalogue placement per lot, derives the orthogonal front transform, wall rectangles, render parts and radius-safe doorway/interior links from the recipe and frontage. No editable redundant transform or separate wall model; the future editor places the same recipe on a lot. Legacy zero-shop definitions remain valid. See [Phase 3A](PHASE3_SHOP.md).

## Phase 3B implemented subset

The new shop recipe adds optional explicit authored `furniture` per building placement, with stable local ID, versioned model, local X/Z pose, quarter-turn rotation and permitted stock variation. Shared catalogue and compiler derive transformed render instances, solid footprints and use positions, reject overlaps and require the positions to remain on reachable aisles. Valid pose edits round trip under the existing world definition. Parking bay and driveway geometry derives from lot/frontage and recipe. No live move command or editor UI yet; the future editor uses the same validation. See [Phase 3B](PHASE3_FURNISHING.md).


### Residential compatibility (Phase 3D)

The same building placement schema now supports two home recipes and their independently posed furniture. A home declares its minimum physical plot envelope, not a required named lot profile. The editor must accept fractional and larger suitable plots and validate clearance/approach/parking in the shared compiler. Procedural generation may shrink selected vacant envelopes to varied compact residential dimensions without moving street frontage midpoints. Shop and home placements share the same one-per-lot rule and collision/navigation/render pipeline. See [Phase 3D](PHASE3_HOMES.md).

Optional home placement `appearance` records a stable palette ID, building-role trim overrides, independent brick/siding/roof shell finish overrides, and per-window overrides keyed by local pane part ID. The shared compiler validates and resolves the same choices in generator/editor/browser/server without changing physical parts, and old definitions can omit it. See [Home finish system](HOME_FINISHES.md). Optional `appearance.rooms` maps stable local finish-zone IDs to wall/floor finish IDs validated by role; [interior zones](HOME_INTERIORS.md) are visual only and are not navigation rooms.

Optional per-furniture placement `appearance` maps existing model material roles to stable finish IDs from [furniture finishes](FURNITURE_FINISHES.md). It stays with that independent object, is validated by role, and never changes the collision footprint or use slots.

The [at-grade surface relief](SURFACE_RELIEF.md) is derived by the shared pure `compileSurfaceRelief(compiledStreets, bounds)` from the same authored layout and its validated road/driveway/lot/door shapes. Editor preview should reuse this compiler and its height sampler, not author a second terrain mesh or change planar navigation.

## Curved road and rotated lot foundation

[Curved streets and rotated lots](CURVED_STREETS.md) supersedes the original orthogonal-only geometry restriction. Schema v2 now accepts independent junction orientation, explicit local road ports, cubic centerline controls, road-relative lot frontage stations, arbitrary absolute lot front angles and setbacks. Exact convex footprints and shared path sampling drive the existing renderer, terrain relief, navigation and safety systems. Both hand-authored and generated examples use the same compiler. Default city has two demonstration bends; no additional logical junctions are created by tessellation. The subsequent [irregular-street compiler](IRREGULAR_STREETS.md) adds explicit local headings, non-orthogonal relative ports, connected Y/skewed T/X junctions (up to four arms, 55° minimum separation), and degree-one terminal turnaround bulbs. Both real swept vehicle turns and continuous perimeter sidewalks are compiled from the same geometry. The default seeded city now has diagonal and dead-end roads as well as curves. Freeform plot outlines, tighter and larger junctions, indirect driveway connections and editor UI remain separate milestones; see the linked documentation for limits and transfer/migration of references. The [compact junction compiler](COMPACT_JUNCTIONS.md) derives the smallest validated approach reach before building road frames: the editor uses the same port headings, curve controls and exact car/bus/pedestrian clearance tests. Degree-one termini have continuous perimeter sidewalks and no crossing links/regions; derived dimensions need not be authored.

**Continuous road geometry:** see [continuous road ribbons](CONTINUOUS_ROADS.md). Treat degree-two nodes as design knots with tangent fillets; the immutable compiled ribbons samples describe real centreline spans for editor previews and geometry validation. Only degree ≥3 nodes render intersection geometry, terminals use separate bulbs. Keep authored edges/ports/lot references stable; recompilation revalidates widths, swept-lane clearance, tangent leads and plot fits. Explicit cubic edges provide frontage along authored curves; generated fillets are not editable secondary roads.
