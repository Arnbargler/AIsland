# Visual direction — initial 1950s North American metropolis

**2026-12-26 update:** User likes existing modular buildings but wants interchangeable [1950s, 1980s and Modern texture packs](VISUAL_THEMES.md). The following approved concepts are the original architectural references, not a restriction on selectable visual era.

**Agreed 2026-12-25.** AIsland's approximately 1 km × 1 km city should evoke a mid-century North American metropolis using a coherent mix of three selected architectural styles. The emphasis is on the character of the buildings and streets, not a prescribed city layout or a photorealistic period reconstruction. Design original, modular low-poly assets from scratch.

![Four 1950s North American metropolis concept options; selected: 1, 2 and 4](assets/1950s-metropolis-concepts.png)

The original four-option concept sheet is retained unchanged as the visual reference. **Only panels 1, 2 and 4 are approved directions.** Panel 3 (Googie City) is not selected; it is present solely because it is part of the original sheet.

## Approved mix

| Reference | Architectural language | Suggested use |
|---|---|---|
| 1 — Streamline Moderne | Art Deco-influenced, rounded corners, horizontal bands, stepped massing, restrained geometric decoration, warm cream and muted masonry tones | Landmark buildings, department stores, theatres, hotels, civic buildings and prominent corner shops |
| 2 — Commercial Main Street | Traditional brick and masonry street walls, regularly spaced windows, flat roofs, storefront glazing, simple awnings and shop signs | Everyday mixed-use blocks, local shops, restaurants, pubs and apartments above commercial floors |
| 4 — International Style | Postwar rectilinear forms, repeated glass/metal window grids, clean flat rooflines, light stone or concrete and minimal ornament | Offices, taller apartments, institutions and other modern buildings |

Mix the three within the same neighbourhoods so the city looks like it developed over time rather than three isolated themed districts. The suggestions above are not mandatory category assignments; choose individual building designs with the user during asset development. No fixed style percentages, heights, density or layout are agreed yet.

## Street-level character

- Simple at-grade asphalt roads, ordinary curbs, continuous sidewalks, conventional surface intersections, crosswalks and practical roadside parking/driveway access where warranted. No elevated roads, grade-separated interchanges or subways.
- Keep downtown buildings close to their frontage, with compact lots, recognizable entrances, legible shopfronts and restrained period-inspired street furniture, lamp posts and signs. Use variety in façades and materials rather than adding street-system complexity.
- Use muted brick reds, warm creams, beige stone, charcoal, modest painted storefront colours and understated blue/green glass. These are initial art choices, not a fixed palette.
- Streets, sidewalks, lots and buildings must obey [the geometry contracts](DESIGN_STANDARDS.md); visual style cannot shrink a clear sidewalk, obstruct a doorway or invalidate a turning envelope.

### Approved street kit (2026-12-25)

The user chose a hybrid from the separate day/night street concept comparisons (these numbers refer to the street concepts, not the building options above): **Brick & Stone (#4) red-brick sidewalks with grey stone/concrete curbs, and Main Street (#1) traditional dark tapered single-acorn streetlamp fixtures.** Roads remain simple matte asphalt with conventional markings and compact lots. Use a shared signage texture atlas and shared sidewalk material atlas with repeatable brick texture; avoid modelling individual letters, bricks or paving seams as geometry. Keep a clear pedestrian zone, place poles in the roadside furnishing zone, and derive curb/crosswalk/lot geometry from the common compiler. At night keep warm white/yellow emissive lamp heads visible at distance, with bounded local light spill near the viewer. Final dimensions, spacing and appearance detail are not fixed by the illustrations. The first actual [procedural street material draft and tiled preview](TEXTURES.md) are available for review, before building road geometry. This selection is for visual presentation, not additional road or terrain features.

**Street-kit refinement (2026-12-26):** retain the original brick material on the lamp verge, use grey square concrete slabs on the designated walking strip and add chamfered paved grass corners with matching walk space. See [corner pockets](CORNER_POCKETS.md). Lamp, road and curb designs remain unchanged.

## Equal-cost design target

All three architectural families should use comparable render resources for comparable building size and functional capacity. Streamline Moderne and International Style should not become expensive special-case render paths. Actual budgets are established through the Phase 4 kit benchmarks, not inferred from the concept art.

- A common set of walls, windows, doorway/storefront modules, floors, roof/parapet sections, corner pieces, bands/trim and simple facade panels. Reuse dimensions, connector planes, materials, geometry and collision contracts; use recipe and colour changes for variety. Curves use a modest number of segments; ornament is simplified, not individually sculpted.
- Repeated windows and curtain-wall grids should be instanced, spatially batched or baked into appropriately shared low-detail façade representations. Avoid modelling every remote frame, moulding or pane as its own draw call. Use shared materials and economical opaque/faux glass at distance rather than expensive transparency or real-time reflections everywhere.
- Architectural details, signs and store displays are simplified with distance; LOD changes only render detail, never building access, collision, activity or capacity.
- Reuse street and furniture modules across styles; maintain a bounded lighting budget. Use simple period-inspired signs and emissive surfaces where appropriate, with local light spill only when useful. Avoid excessive unique geometry, textures, materials, lighting and shadows.
- Use a common prototype scene and equivalent camera routes/occupancy to compare triangle count, draw calls, client CPU/GPU frame time and memory across all three styles. Profile nearby and distant views; do not claim equal performance without measuring.

## Scope and implementation order

This establishes **visual design only**, not an exact historical simulation or a gameplay change. Vehicle/prop designs and individual buildings will be chosen later. Do not import AIworld artwork, recreate a particular real-world block or treat the concept sheet as a finished asset. It is documentation, not a runtime texture.

The project remains browser-first with Node.js and Three.js. Phase 1 has been accepted; Phase 2 establishes simple roads and lots with placeholders, and Phase 3 validates navigation and access. Build the original modular art kit in Phase 4 only after those contracts are proven. See [Roadmap](ROADMAP.md), [Asset pipeline](ASSET_PIPELINE.md) and [World/editor](WORLD_EDITOR.md).

## First shop design (approved)

User chose option 1 from the [four storefront concepts](PHASE3_SHOP.md): red brick masonry, cream stone trim and dark green GROCER storefront. The initial low-poly prototype implements these materials, a simple open entrance and textured sign; the concept sheet is a reference only.


## First home designs (approved)

User selected original 1950s brick bungalow (#1) and Cape Cod cottage (#2) with a shared single-storey two-bedroom floor plan. See [Phase 3D](PHASE3_HOMES.md). Simple pitched roofs, brick or cream siding, restrained trim/green shutters, one at-grade driveway and a separate path. Keep compatible lots compact and flexible, rather than standardizing the entire city on one lot dimension. Concept references are not literal construction plans; implementation adapts the room layout to safe measured apertures, eliminates entrance steps, and uses reusable original mesh parts.
