# Home visual detail — hybrid levels 3/4 (2026-12-26)

User selected the hybrid level 3/4 visual direction for **homes only**. **Follow-up:** [Home finish palettes](HOME_FINISHES.md) now add neutral wood/limestone textures, seeded coordinated finishes and per-window authored overrides; this document records the original hybrid baseline. The newer atlas dimensions and geometry-batch counts are in the follow-up. Keep the grocery at the old style until the user views the comparison and decides to expand. The two existing recipes, brick bungalow and Cape Cod cottage, keep exactly the same authoritative layouts, lot footprint/setback, parking, door apertures, windows/curtain IDs, beds, furniture and movement/traffic behaviour. No building, world schema, resident, traffic, or navigation change.

![Concept comparison of four detail levels, existing bungalow](assets/home-detail-concepts.jpg)

The concept shows desired finishes and silhouette details, not a literal render or dimensional authority. Existing compiled floor plans, windows and parking remain authoritative. Level 3 materials and layered trim plus inexpensive level 4 gutters, downspouts, roof edges and optional nearby daylight shadows are the implementation target.

## See the result

After pulling and restarting Colossus, use G → Home design → Home close-up, and select either Brick bungalow or Cape Cod cottage. **Shop close-up** remains the old grocery baseline. G → **Nearby sun shadows (daytime)** controls the local sun pass (now on by default); [Lighting quality](LIGHTING.md) also provides real nearby fixture/window shadows. No reset is necessary for this checkbox. It automatically suspends when zoomed out, at night or when roofs are hidden. Window curtains and Home interior continue working. B reports actual draw calls, rendered triangles and texture count; export includes the shadow checkbox and effective active state.

Example:

```sh
HOST=0.0.0.0 PORT=8091 npm start -- --layout=streets --homes=64 --shops=50 --residents=1 --activities=1 --free-walking=1
```

## Material pipeline

Original generated photographed materials: red brick, cream clapboard, charcoal asphalt shingles, concrete foundation. The source sheet is normalized to four 256² RGB tiles, cropped to whole material courses where practical, and is stored at `assets/textures/sources/home-material-photo-sheet.png`. `npm run home-textures` regenerates `assets/textures/homes/home-atlas.png`, the aligned tangent-space `home-normal.png` and manifest using the existing offline PNG/atlas helpers. Narrow wrap-blended edges and 16-pixel wrapped gutters, metre UVs, per-tile colour mean and derivative LOD prevent sampling unrelated atlas tiles. The normal atlas is generated offline from subtle luminance-derived relief, not a photogrammetric capture or physically measured height map. It is sampled as non-colour data at the same padded atlas coordinates. Detail smoothly fades between 28–75 m and with pixel footprint; ordinary flat normals remain at distance. Both roofs use slope-aligned shingle UVs.

The 576² colour and 576² normal atlas are shared across the whole city. Approximately 3.38 MiB combined decoded texture memory assuming RGBA8 and full mip chains, separate from browser overhead and existing maps. Only the new home materials use rough, non-metallic standard shading (gutter material has a little metallic response); the existing grocery and furniture materials, original building/food atlas and window/curtain atlas are unchanged. No new runtime dependency or runtime-generated texture. The original image generator source and provenance are included in the normalized sheet/manifest workflow.

## Modular geometry

`src/client/home-appearance.js` derives rendering-only modules from the compiled recipe, window records and roof axis:
- Extended roof slopes, fascia and angled rake trim; two gutter runs per home, elbow and two close-to-wall downspouts.
- Concrete foundation band segmented around the doorway, projecting window sills, lintels, jambs and open-door architrave. No threshold or step blocks the door, no new solid decorative parts.
- Lightweight static vertex shading on exterior surfaces (darker at foundation contact and undersides); this is an inexpensive approximation, not a full baked AO lightmap.

The client keeps indexed regional batches; each box or sloped beam costs twelve triangles, rather than creating a mesh per brick or detail. Original roof gable ends and visual roof trim follow inspection visibility; the vertical downspouts stay attached to the walls. Window ray picking and curtain toggling continue using the original glass and physical source geometry. Render-only trim stays around, not through, the original openings. No change to simulation geometry or world compiler; future editor layouts remain based on the original modular recipe. The current treatment targets the two existing single-storey rectangular roof recipes.

Historical initial home-detail implementation (superseded by [building lighting quality](LIGHTING.md)): the optional static near-home shadow map used the existing directional sun, 1024² depth, a bounded approximately 84 m orthographic width and an 8 m quantized camera target. Only home exterior batches cast/receive shadows with ground/paved street surfaces receiving; the grocery is not a new shadow caster/receiver. Sun direction is unchanged. The shadow map is refreshed when the local region, world or roof visibility changes (not per Sim/frame). G defaults off, at night or zoomed out it is inactive, and hidden-roof inspection suspends it. Expected extra depth-map allocation is on the order of 4 MiB plus GPU overhead if activated; actual GPU working set and shadow cost must be measured in a browser.

## Geometry budget and verification

Headless construction count of existing renderer for seed 42, 50 shops, 64 homes:

| Measurement | Previous | Hybrid home upgrade |
| --- | ---: | ---: |
| All building/furniture/window triangles (before frustum culling) | 161,516 | 206,060 |
| Regional mesh/instance batches (before frustum culling) | 168 | 192 |
| Raw geometry/index/instance attribute buffers | 6.61 MiB | 12.04 MiB |

Additional 44,544 triangles = 696 per home. No extra server-side per-actor processing. This headless buffer count does not measure actual frame rate, GPU allocations, issued draw calls or rendered shadow triangles. Colour/normal atlas memory is additional to the geometry numbers. Both legacy and new shell buffers include furniture and glass. The grocery remains unchanged and serves as the control in the same scene; any overall frame-rate change reflects the upgraded homes and optional client shadow pass.

Automated verification: all 129 tests passed, including original home and shop navigation; window ray-picking and curtain updates; original grocery material/atlas regeneration; added pure render recipe does not alter authoritative state/digest, both roof axes and open entrance; exact regenerated colour/normal pixels, shared shader maps and LOD, roof/curtain separation, shadow flags, and LAN asset routes. Actual WebGL rendering is not verified here: the local Chromium launcher exists but the browser executable is missing. User to visually inspect both homes and the grocery on Thinker. In B compare actual draw calls, triangles and FPS with home shadows off/on. No long soak required for visual art; no movement change authorized.
