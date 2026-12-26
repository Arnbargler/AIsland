# Procedural furniture finishes (2026-12-26)

The user approved the room material system and requested the same variation for furniture without additional polygons. Existing residential furniture models, physical footprints, stable IDs, poses, interaction slots and movable property are unchanged. Grocery furniture and stock retain their existing appearance by default.

## Shared finish catalogue and authored edits

`src/shared/furniture-finishes.js` defines a stable finish ID, the existing model material role, reusable texture surface ID, and a target sRGB tint. The shared compiler resolves `furniture.appearance` once per world compilation. It chooses from the following original options:

| Existing part role | Seeded visual choices |
| --- | --- |
| furniture-wood | Oak, walnut, mahogany, blonde wood, painted white |
| upholstery | Teal/rust/olive woven fabric, grey/gold tweed, blue/rose plaid |
| bed-linen | Cream, blue, green, rose, plaid |
| bed-pillow | White, cream, pale blue |
| counter-cream | Cream, mint, rose or grey speckled laminate |
| appliance | White, mint, blue or butter enamel |
| porcelain | White, ivory, mint or pink enamel |

The selection uses a separate `:furniture-finish-v1:` hash, world seed, stable building ID and role. The household's wood stain is coordinated across beds, table, chairs and kitchen cabinet; its bathroom porcelain also matches. The sofa and each bed's linen/pillow can vary independently by local placement ID. No random stream consumption, no coupling with paint/wallpaper, roof, curtain or NPC state.

The future editor can use the same model/placement/role contract. Existing map placements without appearance remain valid, and explicit per-placement overrides may use any valid finish of the model's actual material role. Optional `appearance` belongs to the **individual furniture placement**, not the building's room or trim override:

```json
{
  "id": "bed-left",
  "model": "bed-v1",
  "x": -2.5,
  "z": -9.3,
  "rotation": 0,
  "appearance": {
    "furniture-wood": "wood-mahogany",
    "bed-linen": "linen-plaid",
    "bed-pillow": "pillow-cream"
  }
}
```

Wrong-role finishes, absent roles, unknown names and malformed overrides reject. Shops only get these finishes if explicitly opted in via authored placement overrides. The compiler leaves the original parts and physical checks alone. Finishes are cold visual data; changing one doesn't create a different model or path. A future live furniture editor can keep the finish with the independent object ID; it may change RGB within an instance batch or move an instance to the batch for a new surface. No live painting/relocation or new server protocol in this slice.

## Rendering and resource use

Existing wood grain and relief use the *same* home wood colour/normal atlas and wood material. Four neutral 128 x 128 procedural tiles (woven fabric, tweed, plaid, speckled laminate) extend the existing interior atlas from 576 x 432 to 576 x 576; the original eleven material records and RGB hashes remain identical. The same atlas loader and tile-safe metre UV/LOD shader normalize luminance for tinting. Fridge and bath fixtures use a plain shared enamel material, no new texture. See [actual expanded atlas](../assets/textures/interiors/interior-atlas.png). `npm run interior-textures` reproduces it offline; the generated image and manifest are checked in.

Models remain instanced by region, model, original material role and selected surface. Existing geometry/instance transforms and stable furniture ID index are retained. Tints live in Three.js instance-colour buffers, **not** per-colour textures or mesh/material copies. Different material roles that share a surface (e.g. pillow/linen) retain independent colours. A different fabric pattern can require a distinct surface batch, so report the added batches honestly. Wood grain follows existing long-axis face mapping. All original parts and triangle counts are unchanged.

Headless Three.js geometry build, seed 42 (before culling; values include shell, windows and furniture):

| Configuration | Triangles before/after | Batches before/after | Raw attribute MiB before/after |
| --- | ---: | ---: | ---: |
| 50 shops + 64 homes | 216,044 / 216,044 | 240 / 252 | 13.12 / 13.19 |
| 100 shops + 500 homes | 1,360,600 / 1,360,600 | 576 / 612 | 95.94 / 96.21 |

Full-city furniture contributes 329,200 triangles (unchanged). The atlas grows by 144 pixels in height, ~0.42 MiB additional decoded RGBA8 with full mip chains, and ~78 KiB compressed download. These are construction costs, not measured FPS/working set. No new texture object for the four new patterns, no new polygons, no per-tick simulation work.

All 152 automated tests passed. Verification includes deterministic seeds and coordinated/independent selections, physical equality under authored override, exact original atlas tile records, instanced triangle count and RGB values, shared map and material reuse, unchanged grocery instances and HTTP module/atlas routes. See [first-person observer](WALK_CAMERA.md) for the related visual inspection mode. Real WebGL review on Thinker pending, no extended soak.
