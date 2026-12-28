# Visual direction

AIsland uses a [warm contemporary palette](VISUAL_THEMES.md) with original modular low-poly architecture. The four approved small homes are Cedar, Sage, Clay and Twin Gables. Keep each silhouette and footprint distinct. Use honey wood, natural green, terracotta, warm cream and rust to distinguish façades, with vivid door and trim accents.

Include [working exterior doors](EXTERIOR_DOORS.md) on new buildings and keep interior passages open. Reserve a clear swing and leave the porch switch accessible from inside.

Plan from the furniture outward. Reserve actual space for circulation, separate double-bed approaches, lamps and wall switches. Design light and window positions at the same time as the room layout. Preserve common geometry and controls across procedural and future editor placements.

| Housing | Bed spaces | Storeys | Parking | Garage |
|---|---:|---:|---:|---|
| Small | 3 | 1 | 0 | None |
| [Medium](MEDIUM_HOUSES.md) | 4–6 | 1–2 | 1 | Optional |
| Large (planned) | 7+ | 2+ | 2+ | Optional |

## Street-level character

- Simple at-grade asphalt roads, ordinary curbs, continuous sidewalks, conventional surface intersections, crosswalks and practical roadside parking/driveway access where warranted. No elevated roads, grade-separated interchanges or subways.
- Keep downtown buildings close to their frontage, with compact lots, recognizable entrances, legible shopfronts and restrained street furniture, lamp posts and signs. Use variety in façades and materials rather than adding street-system complexity.
- Use muted brick reds, warm creams, beige stone, charcoal, modest painted storefront colours and understated blue/green glass. These are initial art choices, not a fixed palette.
- Streets, sidewalks, lots and buildings must obey [the geometry contracts](DESIGN_STANDARDS.md); visual style cannot shrink a clear sidewalk, obstruct a doorway or invalidate a turning envelope.

### Approved street kit (2026-12-25)

The user chose a hybrid from the separate day/night street concept comparisons (these numbers refer to the street concepts, not the building options above): **Brick & Stone (#4) red-brick sidewalks with grey stone/concrete curbs, and Main Street (#1) traditional dark tapered single-acorn streetlamp fixtures.** Roads remain simple matte asphalt with conventional markings and compact lots. Use a shared signage texture atlas and shared sidewalk material atlas with repeatable brick texture; avoid modelling individual letters, bricks or paving seams as geometry. Keep a clear pedestrian zone, place poles in the roadside furnishing zone, and derive curb/crosswalk/lot geometry from the common compiler. At night keep warm white/yellow emissive lamp heads visible at distance, with bounded local light spill near the viewer. Final dimensions, spacing and appearance detail are not fixed by the illustrations. The first actual [procedural street material draft and tiled preview](TEXTURES.md) are available for review, before building road geometry. This selection is for visual presentation, not additional road or terrain features.

**Street-kit refinement (2026-12-26):** retain the original brick material on the lamp verge, use grey square concrete slabs on the designated walking strip and add chamfered paved grass corners with matching walk space. See [corner pockets](CORNER_POCKETS.md). Lamp, road and curb designs remain unchanged.

## Equal-cost design target

Keep rendering costs comparable for plans of similar size and functional capacity. Measure with representative city scenes.

- A common set of walls, windows, doorway/storefront modules, floors, roof/parapet sections, corner pieces, bands/trim and simple facade panels. Reuse dimensions, connector planes, materials, geometry and collision contracts; use recipe and colour changes for variety. Curves use a modest number of segments; ornament is simplified, not individually sculpted.
- Repeated windows and curtain-wall grids should be instanced, spatially batched or baked into appropriately shared low-detail façade representations. Avoid modelling every remote frame, moulding or pane as its own draw call. Use shared materials and economical opaque/faux glass at distance rather than expensive transparency or real-time reflections everywhere.
- Architectural details, signs and store displays are simplified with distance; LOD changes only render detail, never building access, collision, activity or capacity.
- Reuse street and furniture modules across designs; maintain a bounded lighting budget. Use simple signs and emissive surfaces where appropriate, with local light spill only when useful. Avoid excessive unique geometry, textures, materials, lighting and shadows.
- Use a common prototype scene and equivalent camera routes/occupancy to compare triangle count, draw calls, client CPU/GPU frame time and memory across building designs. Profile nearby and distant views; do not claim equal performance without measuring.

## Prior references

The [original city concepts](assets/1950s-metropolis-concepts.png) and [grocery prototype](PHASE3_SHOP.md) document earlier design work. The [Bakery and Willow Foods](SMALL_SHOPS.md) replace the original grocery in all new towns. The former house recipes remain available for authored regression fixtures. Procedural homes use four small and four medium contemporary designs.

Keep designs original to AIsland. The browser uses Three.js and the server uses the shared headless layout compiler. See [Roadmap](ROADMAP.md), [Asset pipeline](ASSET_PIPELINE.md) and [World/editor](WORLD_EDITOR.md).
