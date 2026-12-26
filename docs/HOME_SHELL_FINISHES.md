# Procedural home exterior colours (2026-12-26)

The user requested more variation in the brick bungalow and Cape Cod cottage without more textures, including selective brick recolouring and **no aesthetic compatibility restrictions** between walls, roof, trim and curtains. Grocery appearance remains the unchanged control. The selected house recipe, floor plan, wall/roof shape, windows, furnishings, physical materials, parking, navigation, traffic and Sim behaviours are unchanged.

## Choices and generation

`src/shared/home-finishes.js` is the sole catalogue of finish IDs, surface IDs and target sRGB albedos. These new finishes reference the existing photo tiles:

| Surface | Finish IDs |
| --- | --- |
| Brick, `home-brick` | brick-red, brick-brown, brick-burgundy, brick-copper, brick-buff |
| Clapboard, `home-siding-photo` | siding-white, siding-cream, siding-sage, siding-blue, siding-yellow, siding-grey |
| Shingles, `home-shingles` | roof-charcoal, roof-grey, roof-brown, roof-slate-green |

Each role uses `windowHash(seed, buildingId + ':home-shell-v1:' + role) % choices.length`. No use of the simulation RNG, no conditionals or weights to enforce tasteful combinations, no dependence on order of placement, no changes to the existing trim palette or curtain hashes. Every home has a resolved `appearance.shell` record; only the wall surface used by its recipe is rendered. Trim still uses its previously established five internally coordinated palettes; curtains use the eight existing unit-level fabrics. Thus there are 5 × 4 × 5 × 8 = 800 brick-bungalow combinations and 6 × 4 × 5 × 8 = 960 clapboard-cottage combinations, or **1,760** theoretical recipe/finish/fabric combinations before individual authored overrides. This is not a uniqueness guarantee: random duplicates are expected, and curtains only visibly contribute when closed. Roof shade choice and house wall choice are independent, including any unfortunate aesthetic pairings.

The existing optional home placement `appearance` contract accepts e.g.:

```json
{
  "appearance": {
    "shell": {
      "brick": "brick-buff",
      "siding": "siding-blue",
      "roof": "roof-brown"
    }
  }
}
```

Each field is optional; unspecified roles use the seeded choices. The shared compiler validates that each finish exists within the appropriate surface family; unknown keys, wrong families, or shell finishes used as trim/window overrides are errors. The compiled record does not modify the authored world. Existing maps remain valid; rebuilding them adds the new seeded colours while preserving previous trim and curtain choices. A future editor can expose these IDs as paint selectors without needing per-colour models or textures. No live repaint/editor UI in this slice.

## Rendering

- `homeAppearance` resolves each existing wall, gable end and roof to its physical texture surface and selected tint. The existing vertex RGB attribute stores the target colour in linear-light space; siding/roof retain the existing contact shading multiplier, while brick stores the target separately from shading.
- `homeAtlasMaterial` uses the existing padded metre-UV atlas and normal map, and the same texture sample and derivative-based LOD. Siding and shingles multiply target colour by the sampled photo luminance divided by the original tile's mean luminance. This keeps grain, shadows, seams and normal relief while permitting lighter colours and different hues rather than darkening the source photo only. Distant LOD transitions to the target albedo.
- **Selective brick tint:** the original photograph has relatively saturated warm clay and much less saturated grey-beige mortar. The mask is `smoothstep(.40, .60, (r-g)/max(r,.001))` in linear RGB. It blends only the detected pigment toward its chosen colour, preserving luminance variation relative to the mean pigment luminance. Pixels classified as mortar retain their source RGB, not a colour-multiplied mortar. Smooth transitions avoid hard edges. This is a photo-specific approximate colour classifier: reddish pixels at the joints may be partially tinted, and changing the source brick image may require retuning the thresholds in `home-material.js`.
- On the one-time canvas tile read, compute the coverage, pigment-weighted mean luminance and unmasked RGB contribution. The distant LOD is the mathematically matched average of the recoloured tile: `mortarMean + targetRGB * pigmentCoverage`. The brick contact shade is calculated using the same position/normal rule as the original geometry builder, in the vertex shader, and interpolated as one extra scalar varying. No new mask texture, texture layer, UV set or extra sample. Existing normal detail fade is unaffected. The standard grocery/street atlas path is unchanged.
- Regional batches are still keyed by surface and existing roof visibility, **not** by finish ID, so differently coloured homes share the same materials/meshes. The shader has separate brick and shell program variants; it adds small fragment arithmetic and a one-off 256² tile analysis rather than per-house or per-tick work. This is not a claim of literally zero GPU cost. Before atlas loading, the same target vertex colours provide a flat fallback.

To add/change colours, edit the relevant entries in `HOME_FINISHES`. Keep catalogue order stable if preserving seeded appearance matters; append intentionally or version the salt if a new distribution is wanted. The old trim palette mechanism is described in [Home finishes](HOME_FINISHES.md). The two houses can continue sharing the same window, roof, door and other modular geometry.

## Cost / verification

Using the normal seed-42, 1 km default startup (500 homes, 100 shops), before frustum culling:

| Measurement | Before shell variation | After |
| --- | ---: | ---: |
| Building/furniture/window triangles | 1,282,600 | 1,282,600 |
| Regional mesh/instance batches | 444 | 444 |
| Raw geometry/index/instance attribute buffers | 87.79 MiB | 87.79 MiB |
| Home colour/normal atlas dimensions (each) | 864 × 576 | 864 × 576 |
| Estimated decoded RGBA8 atlas pair incl. mipmaps | 5.06 MiB | 5.06 MiB |

All original texture asset bytes are unchanged. In the 500-home seed-42 city the 250 brick houses have 37 red, 53 brown, 60 burgundy, 55 copper and 45 buff; the 250 siding houses have 39 white, 45 cream, 42 sage, 36 blue, 38 yellow and 50 grey. All homes together have 128 charcoal, 134 grey, 124 brown and 114 slate-green roofs. All eight curtain fabrics occur; there are 439 distinct recipe/visible-wall/roof/trim-palette/curtain-fabric combinations among the 500 homes. All choices occur in shared mesh buffers; no extra triangles or regional batches from colour variation.

All 136 automated tests passed, including eight focused home-appearance tests. The focused automated tests check deterministic selection, override validation, palette/curtain independence, all shell colours in the existing geometry batches, texture identity, shader hook structure, real-source mask and matched near/far pigment averages. See `test/home-appearance.test.js`. These are headless geometry/shader-source checks; actual browser shader compilation, appearance and FPS must still be checked on Thinker (no working local browser executable). No extended soak required: this is a compile-time/renderer-only change.

Pull/restart on Colossus with the usual `npm start`; fly along residential streets and use G → Home design / Home close-up for both home recipes. Try daytime and night, near and far, and compare to Shop close-up. No extra asset-generation command or new setting is required.
