# Historical home material and finish palettes (2026-12-26)

For the eight contemporary homes see [current exteriors](HOME_SHELL_FINISHES.md) and [window coverings](WINDOWS_AND_CURTAINS.md).

The user accepted the [hybrid level 3/4 homes](HOME_VISUAL_DETAIL.md) and requested a little more realism and house-to-house variety, **without more geometry**. This slice upgrades only the existing brick bungalow and Cape Cod cottage. The grocery remains the old-style control. Existing floor plans, solid walls, open door apertures, window sizes/IDs, curtains, parking, furniture, interactions and navigation are unchanged. No live repaint action or editor UI yet. The subsequent [exterior shell colour extension](HOME_SHELL_FINISHES.md) independently varies brick, siding and shingles, using the same textures and geometry. The later [interior finish system](HOME_INTERIORS.md) adds independent room-level wall/floor finish overrides and a separate interior atlas; the count table below is the historical trim-only comparison.

## Geometry, surface, finish

- **Geometry:** catalogue part dimensions, local transform, connection and collision data in `src/shared/houses.js`. Existing wooden frame, shutter and door-jamb modules carry semantic `finishRole` and (for window modules) `windowPart` tags. The original pane ID associates glazing, frame/mullion, shutter and sill; no mesh identity or array order is used for authored finish selection. The supplemental sill, lintel and jamb geometry comes from the existing client roof/trim recipe, not a new model.
- **Surface:** reusable colour/normal texture tile and metre UV scale. `home-wood` is a neutral, subtly grained wood surface, `home-stone` a fine limestone surface. The pre-existing brick, siding, shingle and concrete tile data are unchanged. Shell colours are supplied independently by the [shell finish catalogue](HOME_SHELL_FINISHES.md). Gutter metal remains the existing simple material.
- **Finish:** a stable ID in the renderer-independent `HOME_FINISHES` catalogue (`src/shared/home-finishes.js`), mapping to a surface ID and an sRGB colour tint. White and cream paint, forest-green paint, oak and walnut stain all use *one* wood surface. Limestone has its own surface and pale warm tint. It is an art description, not a physical friction/collision material.

Five default palettes (both house designs can use any of these):

| Palette ID | Window frame/lintel/jamb | Sill | Door frame | Fascia/rake | Shutters (where present) |
| --- | --- | --- | --- | --- | --- |
| traditional | paint-white | limestone | paint-white | paint-white | paint-green |
| natural | stain-oak | stain-oak | stain-oak | paint-cream | stain-oak |
| classic | stain-walnut | limestone | stain-walnut | stain-walnut | stain-walnut |
| cottage | paint-green | paint-cream | paint-green | paint-cream | paint-green |
| suburban | paint-cream | paint-cream | paint-cream | paint-white | paint-cream |

A house's palette is chosen once at world compilation using the world seed and stable building ID with a separate visual hash suffix (`:home-finish-v1`). No calls to the simulation RNG and no per-tick decisions. Identical seed/IDs yield identical finishes independent of placement traversal order, browser and reset. A different seed can select different palettes. Curtains retain their separate unit-level fabric hash. Palette IDs and their insertion order are part of the current generator contract; preserve the order or explicitly version the choice algorithm if extending it.

## Editor-compatible authored overrides

Existing schema-v2 home placements accept an optional `appearance` object. Old placements without it remain valid. Example fields to add to an existing compatible home placement:

```json
{
  "appearance": {
    "palette": "natural",
    "shell": {"brick": "brick-buff", "siding": "siding-blue", "roof": "roof-brown"},
    "roles": {
      "door": "paint-green",
      "fascia": "paint-white"
    },
    "windows": {
      "front-glass-0": {
        "frame": "stain-walnut",
        "sill": "limestone"
      }
    }
  }
}
```

- Optional `shell` overrides the seeded shell finish for each named surface (`brick`, `siding`, `roof`); only the correct family of finish IDs is accepted. The recipe determines which wall family is visible. See [shell finishes](HOME_SHELL_FINISHES.md).
- Optional explicit `palette` replaces the seeded choice. Optional `roles` overrides the palette's building-wide `windowFrame`, `windowSill`, `door`, `fascia`, `shutter`.
- Optional `windows` maps stable **local pane part IDs** (e.g. `front-glass-0`, not generated full window IDs or array indices) to any subset of `frame`, `sill`, `shutter`, using the six trim finishes (paint/stain/limestone). An individual window override wins over the building-wide role. Frame covers the original frame/mullion and outer lintel/jamb; sill covers the projecting sill. Shutter applies only where there are shutters.
- The shared compiler validates names, known finish IDs, existing windows and allowed keys. Unknown palette, role, pane, finish, or a shop appearance edit is rejected. `compileHomeFinishes` supplies resolved `b.appearance.palette`, `b.appearance.roles`, `b.appearance.shell` and each compiled window's `w.finish` object, without mutating source placements or geometry. Both clients and server derive from the same authored definition. No finish state is added to binary mover snapshots or the hot kernel state.
- The future editor can present those stable IDs as selectors and serialize the authored override, then compile/rebuild the world with the usual validated path. The current operation is compile-time only; changing the finish of a live house without rebuilding a static regional mesh is deferred. This is deliberately a small applicable contract, not a general paint/wear or furniture editor.

## Rendering and reproducible textures

`npm run home-textures` now generates two additional 256x256 neutral periodic texture tiles and their subtle aligned derivative normal maps, using the existing deterministic offline generator. Wood uses wrapped nonuniform elongated fibres; stone uses several grain scales. Painted wood keeps subtle grain, stained wood uses the same grain with a darker hue. No external images, per-colour texture copies, additional texture objects or runtime texture generation. The existing four photographic material tile hashes are unchanged; they are repacked into the six-tile atlases with the same 16-pixel wrapped gutters. The manifest supplies each tile's new coordinates, so no hardcoded old layout.

`homeAppearance` resolves each part's finish to its shared surface and colour. The client groups parts using existing **region / surface / roof visibility** keys, not the finish ID or building ID. For trim, it multiplies the linear-light paint/stain colour by the previously authored contact shade and stores the result in the existing vertex-colour attribute. Shell finishes reuse that attribute with luminance-based recolouring and selective brick pigment tint; see the separate [shell implementation](HOME_SHELL_FINISHES.md). Wood grain is oriented along the longer axis of box faces (vertical jambs and horizontal headers/sills, etc.) and along sloped fascia/rake beams. Metre-scale atlas sampling, colour LOD, normal relief LOD, near-home shadow setting and untextured tint fallback use the existing home material pipeline. Grocery materials/texture assets and furniture stay unchanged.

## Cost and verification

Same seed-42 mixed city, **50 shops + 64 homes**, headless geometry build before frustum culling:

| Measurement | Previous hybrid | With finishes |
| --- | ---: | ---: |
| Building/furniture/window triangles | 206,060 | 206,060 |
| Regional mesh/instance batches | 192 | 196 |
| Raw geometry/index/instance attribute buffers | 12.04 MiB | 12.08 MiB |
| Both colour/normal atlas dimensions (each) | 576 x 576 | 864 x 576 |
| Estimated decoded RGBA8 atlas pair, full mip chains | 3.38 MiB | 5.06 MiB |

Four extra batches come from distinct limestone trim across the occupied regions; all five stained/painted wood colours use the same underlying wood material. Cottage shutters now follow their house finish rather than the old green shop material; their vertices also use the existing home colour shading. No extra geometry. These are construction counts/estimated texture memory, **not measured GPU working set or observed FPS**. The 64 homes contain 8 traditional, 14 natural, 14 classic, 19 cottage and 9 suburban palettes. No new movement/time/snapshot work.

Verification: all 132 automated tests passed, including 26 focused home/shop/window/material tests passed, including exact atlas regeneration, deterministic coordination, authored overrides and rejection, identical geometry/portals/curtain state, all five palettes sharing material batches and unchanged triangle count. See `test/home-appearance.test.js`. A matched 600-tick/10-s raw replay before and after the finish change (seed 42, 1,000 Sims, 50 shops, 64 homes, 100 cars + 20 buses, residents/activities/free walking/recovery enabled, distributed traffic) passed clearance in both versions and produced the identical kernel digest `4b7fe6c95b5bdb4f90cb88c14ac99e5984eea7fbf5b2dfac10277c89922b92c6`.

After pulling/restarting on Colossus, use G → Home design → Home close-up, or fly down the adjacent residential streets to compare different house palettes; choose Shop close-up to check the old art baseline. No new controls required. The browser executable is unavailable locally, so visual appearance and real client FPS need inspection on Thinker. No prolonged soak needed for a materials-only update.
