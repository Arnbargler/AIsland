# Original modular asset pipeline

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

The first user-approved offline generator and four original street material draft textures are now available; see [Texture library and actual preview](TEXTURES.md). Keep recipes and physical UV scale canonical; do not bind art to simulation logic. No roads or runtime texture loading yet. Signage and building textures will be added at the appropriate milestones, not speculatively.

Use animation based on actual velocity and distance travelled, lifted feet, natural stride and body motion, not a walk cycle on stationary people. Client animation detail can fall with distance/offscreen status; logical movement cannot. Nearby characters retain meaningful joint motion and interaction poses; distant avatars use cheap representations.

At night, visible warm whitish-yellow streetlamp points should remain visible from the sky; local light spill fades in smoothly near the viewer. Reduce distant porch/shop ground spill, not the point sources. Prefer inexpensive emissive geometry/point impostors and bounded local light budgets over individual shadowed lights. Building interior visibility must preserve visible windows, doors and nearby floors/objects. Lighting uses authored fixtures and occupancy events, not a full per-frame building scan.

Start with primitive placeholders. No legacy assets are copied. The overall visual direction is agreed; final dimensions and individual designs are chosen after the movement and world-geometry milestones.
