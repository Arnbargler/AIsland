# Local visual theme packs (2026-12-26)

User likes the existing modular buildings but is not committed to a 1950s look. They approved three client-selectable visual packs without needing concept approval first. The initial [1950s architectural direction](VISUAL_DIRECTION.md) remains a useful geometry reference, not a mandatory visual era. The **G → Visual theme** selector changes presentation immediately after the requested textures load; no reset, no simulation pause, no network control command. Each viewer can choose independently; browser local storage remembers the last successfully loaded pack. New browsers default to the original 1950s theme.

| Pack | Exterior / street / shop | Interior and furnishing |
| --- | --- | --- |
| 1950s · Traditional | Original brick/clapboard, shingles, red brick verge, dark green grocer, traditional sign and lamps | Original wallpaper, wood, carpet, vinyl, fabrics, trim and pastel appliance palettes |
| 1980s · Suburban | Narrow aluminium-look laps, granular shingle courses, brown/buff masonry, warmer pavers and tan trim, brown shopfront/sign | Dusty rose/sage/cream wallpaper, geometric patterns, honey-toned wood, vinyl and speckled laminate, tweed/plaid/linen, coordinated enamel and curtains |
| Modern · Contemporary | Broader fibre-cement-look courses, charcoal/grey and neutral brick/siding, asphalt roof, grey pavers, clean cool shop facade and borderless sign | Neutral plaster and subtle patterns, light wide-plank flooring, cooler tile, restrained cloth, quartz-look laminate, dark/light trim and neutral appliances |

These are original **material reinterpretations**, not a rebuilding of the city or exact period recreations. Bungalow/Cape Cod/store shapes, roof pitch, acorn lamp geometry, road/crosswalk layout, cars/buses, furniture dimensions and the existing photographed produce/cold-stock packaging remain as they were. Older house forms can look renovated. No new meshes, collision, per-Sim state, movement policies or simulation tick work. Mixed era per building or asset-specific theme overrides are possible future features, not implemented here.

## Registry and authored data

`src/shared/visual-themes.js` is the single registry of IDs, display names, finish-colour reinterpretations, untextured material colours and the eight curtain style colours/patterns. Original style and finish IDs selected by the existing shared compiler are **unchanged**. The themed colour for an existing finish is looked up by that ID and falls back to its original colour. This keeps building variation deterministic without consuming RNG, changing authored placements, or reassigning furniture. Curtain style index and open/closed state stay the same; the pack changes how a particular fabric is represented. Explicit authored finishes are viewed through the selected theme, so switching back reveals their original finish. Server imports only the registry/allowlisted file names for static asset routes. The selector populates directly from registry entries.

## Texture composition

The 1950s pack is the unchanged canonical set in `assets/textures/{street,buildings,homes,interiors,curtains}`, including the existing home normal atlas. No duplicated original 1950s pack files.

`npm run theme-textures` generates the two alternatives under `assets/textures/themes/<id>/`. Each pack contains a manifest, a padded 1152 × 864 overlay sheet (ten 256² surface/normal slots), a padded 576 × 576 sheet (fifteen 128² interior slots) and eight original themed curtain fabrics in a 512 × 256 atlas. The 256² patches include siding/shingle colour and corresponding derived normal tiles, shop brick/stone/floor/sign, street brick verge/concrete. Actual alternate interior textures replace the old patterns with era-appropriate geometry-free designs. The wood and brick photos retain their fine grain/mortar detail; the existing selective pigment/luminance shaders apply the theme's new seeded tint. All patches use the same original metre scales, semantic material IDs, wrapped gutters, and sign readability/LOD policy. Curtains keep matching atlas slot dimensions and clamp gutters.

The browser `theme-loader.js` loads canonical images, validates a pack's declared sheet dimensions and destination slots against the original manifest, then composes replacement **padded cells** into CPU canvases of the existing atlas dimensions. Unchanged texels (including photographed produce and refrigerated stock) remain untouched. Only the composed original-size maps are used by materials; the two overlay sheets are never uploaded as GPU textures. One active pack owns the six shared atlas texture objects: street, building, home colour and normal, interior and curtain. The old pack is disposed after a successful swap. During loading the current theme stays installed, and a failed load retains it. A generation counter discards late completions from rapid changes. A new world revision automatically uses the active pack. All six atlases are prepared together for a street-layout client, even when that particular test world has few or no buildings; unused maps are not sampled/uploaded. No theme assets are needed by the headless server.

## In-place presentation change

`building-view.js` retains compact ranges of stable finish IDs and vertex ranges, and per-furniture batch finish IDs. Theme changes rewrite just the existing static colour attribute and instance-colour buffers; the old exact shade formula and underlying surface batches are preserved. Window geometry, pick IDs, per-pane curtain flags and visibility stay in place, updating only the curtain texture and per-pane fallback tint. Roof hiding, street debug, shadow toggles, camera mode (including first person), current snapshot, traffic and all authoritative state are unchanged. Textured material objects are reused; their cached Three.js shader programs/uniforms are released on atlas identity change so they rebind the correct tile means and brick pigment stats. Shared texture ownership stays in the theme pack. B JSON exports record active local visual theme ID.

## Resource estimates and validation

Seed 42, 500 homes + 100 shops headless building geometry, all three themes:

| Measurement | Each pack |
| --- | ---: |
| Building/furniture/window triangles | 1,360,600 |
| Regional material/instance batches | 612 |
| GPU geometry/index/instance attributes | 96.21 MiB |
| Added GPU polygons, attributes or materials | 0 |
| Runtime colour+normal atlas dimensions/count | Unchanged (six maps) |
| Estimated decoded RGBA8 atlas mip chains | ~13.75 MiB |
| Alternate pack disk/one-time overlay download | ~1.0 MiB each |

CPU cost of one in-place tint/material apply in a headless full-city construction smoke, excluding image download, composition, WebGL texture upload and shader compilation: **~29–47 ms** on development host (single sample per theme, not a real FPS measurement). Retained cold tint ranges and instance ID metadata have a small additional JS heap cost, no added GPU geometry. No new per-frame theme work. Temporary image/canvas memory during a switch is expected; steady-state atlas dimensions and batch counts remain identical. Actual WebGL switch feel and FPS on Thinker need review. Local Chromium launcher lacks its actual binary; browser-independent Canvas2D composition and shader preparation tests cover the data path, but do not substitute for live WebGL testing.

All 158 automated tests passed. Tests cover exact original generator regressions, deterministic new overlays, wrapped gutters and validated dimensions; real composition code with a minimal RGB canvas test harness; unchanged original tiles and stock photography; texture and uniform rebind, stable mesh/geometry/instance/color-buffer identities, retained curtain/roof state, restored original tints, race and failed download disposal, registered HTTP paths. No additional soak requested for a presentation-only slice.

## Adding a future pack

1. Add a registry entry with a stable ID/name, mappings for the finish IDs that need new colours, optional plain material colours and eight curtain styles (same IDs/order).
2. Extend the offline pack recipe in `tools/theme-textures.js` for that era using the established surface slots. A new look may reuse any untouched legacy tiles. If changing a normal-mapped surface's relief, produce its corresponding normal patch too; preserve atlas tile scale and dimensions.
3. Run `npm run theme-textures`, review the generated sheets, check in the generated manifest/PNGs. The allowlisted routes and G choices derive from the registry automatically. Verify all pack tests and a LAN visual switch; add actual new geometry only as a separate building-design task.

No new paid assets, runtime image generation, external sources or framework dependencies.
