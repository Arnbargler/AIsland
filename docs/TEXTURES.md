# Original texture library — first street kit

**Approved initial material set, 2026-12-25.** The user approved programmatic offline texture generation and the first four road/lot materials. Colour, contrast and detailed appearance remain adjustable after visual review. The approved street style uses Brick & Stone/ Main Street acorn lamps. On 2026-12-26 the user refined this to a brick streetlight verge and grey concrete slab walking strip; see [corner pockets](CORNER_POCKETS.md). The texture utility itself is offline; the first runtime street slice now uses these textures (see [Phase 2A](PHASE2_STREETS.md)).

![Actual repeating material preview: asphalt, brick verge, curb concrete, grass, concrete sidewalk slabs](../assets/textures/street/preview.png)

Each panel shows a 2 × 2 repeat of the actual 256 × 256 albedo tile at the labelled physical coverage (3.2 × 3.2 m for original tiles, 4.4 × 4.4 m for the slab tile). It is an unlit texture comparison, not a rendered road screenshot. The images are authored by the included generator, not derived from external art or photoreal assets.

## Contents

| Stable material ID | Surface | Tile dimensions | Details |
|---|---|---|---|
| asphalt | Charcoal-grey asphalt | 1.6 × 1.6 m | Low-contrast periodic multi-scale grain |
| sidewalk-brick | Warm red-brown running-bond paving | 1.6 × 1.6 m | Nominal 0.20 × 0.10 m units, 6 mm joints, subtle brick variation |
| curb-concrete | Warm grey concrete | 1.6 × 1.6 m | Restrained mottling; actual curb profile is geometry |
| grass | Muted green lot/terrain surface | 1.6 × 1.6 m | Seamless multi-scale mottling, no individual blades |
| sidewalk-concrete | Grey walking strip, corner pockets | 2.2 × 2.2 m | Aligned 1.1 m square slabs, 18 mm joints, subtle texture |

- [Source tiles, manifest, atlas and preview](../assets/textures/street/): five 256² RGB PNG files, an 864 × 576 packed RGB street atlas with 16 texels of wrapped padding on each side of every tile, and a preview sheet. Asset directory is under 1 MiB on disk, including preview; PNG compressed file sizes are not GPU memory costs.
- [Recipe source](../tools/texture-recipes.json): size, padding, seed, stable IDs, labels, physical tile sizes, base RGB values, periodic noise frequencies/strengths, and brick/mortar/variation dimensions. Versioned, checked-in recipes are the source of truth.
- [Material manifest](../assets/textures/street/manifest.json): generated scale, stable material IDs, PNG filenames, pixel rectangles with top-left origin, sRGB, atlas sampling contract and canonical decoded RGB SHA-256. PNG encoding bytes can differ across Node/zlib versions while decoded pixels remain identical.
- [Generator](../tools/textures.js): original Node.js ES module using only built-in APIs. Seeded periodic value noise and periodic brick identity produce repeating tiles without collapsing edges or duplicating endpoint pixels. Staggered brick bonds require an even number of rows; aligned slab bonds do not stagger rows. PNG writer includes sRGB and uses lossless filtering and compression.

## Regenerate or experiment

From the repository root (Node 22+):

```sh
npm run textures
npm run textures -- --seed=123 --out=./bench-results/texture-experiment
npm run textures -- --recipes=./tools/texture-recipes.json --seed=42 --out=./bench-results/texture-check
node --test test/textures.test.js
```

The default command writes the checked-in street art directory from the recipe, seed 42. Edit JSON to tune colours, contrast/weathering appearance, physical brick size and mortar dimensions. Use a separate output directory when trying another seed or alternate recipe, then review the generated preview before replacing the checked-in selection. No random texture generation in the simulation loop, no image package or extra application dependency.

## Renderer integration

Treat this material set as presentation data only; collision and lot/road geometry derive from the canonical world compiler. Use metres-to-tile UV scale rather than stretching a texture over an arbitrarily sized lot. Compute brick bond and curb continuity relative to road/sidewalk coordinates, including joins and rotations; visually inspect intersections before approving the first roads.

Atlas regions are top-left pixel rectangles; handle texture coordinate orientation explicitly. A tile must repeat **within its own region**, not across the entire packed atlas. The atlas has opposite-edge wrapped gutters to support filtering around tile borders. Deep global mip levels can still blend unrelated regions; use tile-safe mip sampling (e.g. per-tile mip chain or explicit valid LODs) or the supplied standalone repeat textures when needed. Do not assume the atlas automatically reduces draw calls: material grouping, spatial culling, upload volume and measured GPU/CPU cost determine the useful batching strategy. The Phase 2A renderer uses one shared atlas, unwrapped UV derivatives, gutter-safe sampling and a distant per-tile mean colour fade. The user approved 2A actual WebGL appearance and the B exports confirmed one GPU texture at both lighting modes; see [Phase 2A measured baseline](PHASE2_STREETS.md).

Opaque albedo textures only for this set; no normal/displacement maps, individual brick meshes, extra grass blade geometry or texture-specific pathfinding. Ordinary future signage will use a dedicated atlas on simple signboards, not the repeating street-surface atlas. Building wall materials can use the same generator at the relevant asset milestone; real windows/doors/openings and prominent structural forms remain geometry.

## Verification

Five texture regression tests cover validated recipes/brick bonds and reserved IDs, deterministic and seed-varying pixels, exact atlas tile plus wrapped-gutter contents, lossless PNG scanlines, and regeneration of the committed four tiles, atlas, preview and manifest using canonical pixel comparisons. PNGs were also independently decoded/verified as RGB files in development. All 19 automated project tests passed locally after adding the texture utility. No Colossus or browser rendering measurements claimed for the standalone texture tests; the user approved the preview and the first street runtime is now available separately in Phase 2A.

The [visual theme packs](VISUAL_THEMES.md) preserve this original street atlas for 1950s and optionally compose alternate brick-verge/concrete tile cells for 1980s and Modern. Geometry and metre scales are unchanged.
