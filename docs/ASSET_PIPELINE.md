# Original modular asset pipeline

**Home visual update:** [Hybrid home visual detail](HOME_VISUAL_DETAIL.md) records the approved level 3/4 photographic texture/normal atlas and render-only modular trim, gutter, roof and optional bounded shadow implementation for the two existing home designs. Grocery and furniture art are unchanged for comparison. [Home material and finish system](HOME_FINISHES.md) separates geometry, surface tile and tint; palette and per-window overrides compile from the canonical home placement, then static vertex colours preserve regional surface batches. [Exterior shell colours](HOME_SHELL_FINISHES.md) extend this with independent surface-family finish IDs, photo luminance recolouring and brick-only pigment classification from the same colour sample (no new textures/masks). [Procedural interiors](HOME_INTERIORS.md) partition existing faces into independently finished room surfaces and use one small shared colour atlas plus a roof-visibility ceiling quad. [Furniture finishes](FURNITURE_FINISHES.md) reuse that atlas and home wood with per-instance tint, four additional procedural fabrics/laminate tiles, no added geometry. [Local visual theme packs](VISUAL_THEMES.md) use the same surface/finish IDs, original-size composed atlases and in-place colour buffers for 1950s, 1980s and Modern art. New themes require no simulation or geometry changes.

The current glazing/curtain implementation is documented in [Windows and curtains](WINDOWS_AND_CURTAINS.md); it supersedes any earlier opaque test-pane rendering.

The new world should look like one coherent place, but should not require making every building (or every window) from scratch. The first artwork milestone is a single original kit, not an entire city.

## One catalogue, many consumers

Each versioned definition declares a stable ID, category, compatibility with lot profiles, local bounds, pivot, connector points, geometry/material recipes, collision primitives, access portals, navigation surfaces, occupancy regions and interaction slots as relevant. Optional capabilities describe what it does (e.g. bed, seat, work station, door, light switch, public waiting area); they are not bespoke lists of type names repeated in the engine. A building recipe composes module instances with local transforms and stable IDs. Compile this same data for rendering, physical geometry, nav, occupancy, capacity, lighting, picking and future editor previews. A new validated house variant should need a new recipe, not ten changes to core logic.

| Kit | Reusable pieces |
|---|---|
| Construction | foundations, floors, wall segments with openings, interior partitions, window frames/glass, functional door/frame, roof pieces, stairs/rails |
| Furniture | single/double beds, chairs, 2/3-seat benches, tables, desks, counters, shelves, work equipment |
| Street | road profiles/curbs, sidewalks, corner transitions, crosswalks, stop/sign/pole/light modules, trees |
| Vehicle | common seats, doors, wheels, lamp modules, original car and compact bus bodies |
| Character | original humanoid skeleton/mesh variants, palette/hair/clothing, reusable animation tracks, separate animal rigs when needed |

Specify opening width/height and thickness, connector plane/orientation, usable clearance and semantic anchors. Match modules with exact transforms and verify contact; avoid stretched doors or double geometry. Material/colour/profile changes generate variety without multiplying shader/material count. Exterior style follows the [approved 1950s metropolis direction](VISUAL_DIRECTION.md): Streamline Moderne, traditional commercial Main Street and International Style, assembled from the same reusable kit whenever practical. Aim for comparable render cost at equivalent size and functional capacity across styles; validate with measured fixtures.

## Collision and affordances

Simplified colliders need not match every decorative triangle, but must never block an intended opening or permit movement through a wall. Compile queryable walk surfaces and explicit stair/door/elevator transitions. Every slot ID carries approach, facing, contact and exit, reservation/capacity and required state. Support occupied, rotated or moved furniture and validate access using the actual agent radius. Public seating is not by itself a whole-building indoor classification. Distinguish enclosed rooms, sheltered off-road waiting and open yards.

Catalogue tests: module joins, transformed bounds, duplicate IDs, door aperture/hinge states, floor/stair connections, bench access with neighbours occupied, bed exit, light occlusion, clearance, matching lots and round-tripped editor placements. Test multiple rotations and valid module variants. The generator may choose only validated templates.

## Cheap art from the beginning

Keep the material palette small and use indexed/instanced meshes where appropriate; batch by material and spatial region instead of a whole island mesh with no useful culling. Use shared geometry for repeated components, static transforms/caches, texture reuse/atlases when justified, building and character LOD without changing collision. Profile triangles, draw calls, upload bytes, CPU/GPU frame percentiles, and memory. Avoid assuming all batching strategies improve all cameras.

**Approved initial street material direction:** Brick & Stone sidewalk paving and Main Street acorn fixtures. Use a shared, repeating brick material drawn from a sidewalk texture atlas, plus shared signage atlas regions on simple signboard geometry. For atlas-based repeating surfaces, preserve tile-local UV wrapping and mipmap padding so filtering does not sample adjacent tiles; a repeating surface cannot simply wrap an entire packed atlas. Reuse a small number of textures/materials and batch geographically; verify texture memory and draw calls. Individual brick and letter geometry is unnecessary for ordinary paving and signs. Exceptional dimensional landmark lettering can be considered later. 

The first user-approved offline generator and four original street material draft textures are now available; see [Texture library and actual preview](TEXTURES.md). Keep recipes and physical UV scale canonical; do not bind art to simulation logic. Street runtime now uses the shared atlas (see [Phase 2B](PHASE2_MOBILITY.md)); the first specific building prototype now uses a distinct shared original masonry, floor and signage atlas (see [Phase 3A](PHASE3_SHOP.md)).

Use animation based on actual velocity and distance travelled, lifted feet, natural stride and body motion, not a walk cycle on stationary people. Client animation detail can fall with distance/offscreen status; logical movement cannot. Nearby characters retain meaningful joint motion and interaction poses; distant avatars use cheap representations.

At night, visible warm whitish-yellow streetlamp points should remain visible from the sky; local light spill fades in smoothly near the viewer. Reduce distant porch/shop ground spill, not the point sources. Prefer inexpensive emissive geometry/point impostors and bounded local light budgets over individual shadowed lights. Building interior visibility must preserve visible windows, doors and nearby floors/objects. Lighting uses authored fixtures and occupancy events, not a full per-frame building scan.

Start with primitive placeholders. No legacy assets are copied. The overall visual direction is agreed; final dimensions and individual designs are chosen after the movement and world-geometry milestones.

## First modular-building slice: approved and implemented

The user accepted the outdoor traffic stress test and asked what to build first. Initial recommendation: a single-storey neighbourhood commercial Main Street shop, using an existing small 12 × 18 m lot (8 × 14 m maximum shell envelope, nominal 2 m setbacks). Proposed 8 × 10–12 m shell, simple flat roof/parapet, brick masonry, repeating upper wall/trim, glazed shopfront and a centered, physically traversable entrance at the compiled approach endpoint. The initial draft proposed a 1.2 m clear opening and at-grade threshold (test actual 0.70 m pedestrian diameter and turning/queue clearance), one unobstructed main room, an interior target/exit, and no furniture until passage works. The user selected option 1 (red brick, cream trim, green GROCER storefront); the implemented 8 × 12 m shell and 1.70 m clear open doorway are documented in [Phase 3A](PHASE3_SHOP.md).

First kit: wall segments (solid/window/door openings), compatible window and door modules, storefront glazing, corner and trim pieces, floor/foundation, flat roof/parapet, simple sign plane. Use common physical scale and connectors and original shared masonry/plaster/glazing/sign materials; bake/instance regionally, avoid per-brick/per-letter mesh objects. Produce contrasting facades as recipes with comparable material and geometry costs, without separate building code. Derive rendered openings, collision, interior walkable region, portal alignment and target from one catalogue and local transform. Existing compiled lot approach must physically connect, rather than teleporting onto an invented interior waypoint.

Test one shop and a small mixed row across orientations, route from sidewalk to interior and back, wall/door clearance and occupied doorway behaviour, editor-compatible authored round trip and day/night rendering cost. Start with an open doorway and simple interior; functional door swing and furniture/slots follow when the route contract works. A roof-hide/cutaway inspection view can aid testing without affecting simulation. Later use the same modules for a small house, then two-storey shops/apartments and offices (stairs/vertical transitions before housing capacity). No NPC schedules, elevators, full hospital, multi-storey skyscraper or mass city population before those contracts work. The first slice is now implemented; see [Phase 3A](PHASE3_SHOP.md) for the actual catalogue, route tests and outstanding Colossus visual review.

## First furnished recipe

[Phase 3B](PHASE3_FURNISHING.md) implements separate versioned produce display, checkout and cold-case models with authored transforms, stable IDs, geometric footprints, usage slots, and movable metadata. Renderer builds separate shared instance batches with persistent ID-to-transform indexing. Movable objects must eventually use authoritative LiveState and revise affected nav/slots safely; this slice only supports compile-time pose edits. Photorealistic produce tiles (user-approved) and refrigerated dairy package textures share the existing building atlas. The original generated normalized sources are checked in and regenerated offline with 16-pixel edge blending; no new runtime maps, materials, or draw calls.


**Sign detail policy:** important signage may opt into a separate distance-based texture LOD range while sharing the atlas. First storefront keeps contrast through 130 m and fades to tile mean by 170 m; ordinary building/street/food textures retain their original footprint-based LOD. Preserve geometry and simulation independence. This is a readability target, not a guarantee at every projected size or angle.
