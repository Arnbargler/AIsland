# Procedural home interiors (2026-12-26)

The user spotted exterior clapboard on the inside of the Cape Cod house ("Faraday cage") and approved separate interior wall surfaces, seeded room finishes and a simple ceiling. Both existing houses share these improvements; the grocer remains the visual comparison baseline. The subsequent [furniture finish update](FURNITURE_FINISHES.md) expands this atlas to 15 tiles with unchanged original tile hashes and adds no triangles. Counts below are the original interior-only comparison. Subsequent [lighting work](LIGHTING.md) adds real client shadows and seals exposed corner and ceiling joins. No physical shell, openings, furniture, parking, lot, resident, curtain or movement changes. No new collision bodies, lights, server tick work or per-Sim data.

## Room and finish contract

`src/shared/home-interiors.js` defines six stable local rectangular finish zones for the shared bungalow/Cape Cod floor plan. Both recipes reference these zones. Coordinates are in metres, with the front door at local Z=0, the two bedroom zones at the rear and the open kitchen/dining zone on the front right. Zone bounds meet at partition centre lines or open thresholds and together cover the original 8 x 10.5 m floor. These are *visual finish zones*, not room occupancy or portal constraints. They are compiled into `building.rooms`; a future layout recipe can define different zones without changing navigation or furniture. A room assignment is resolved once from world seed, building ID, room ID and role hashed with `:home-interior-v1:`. No use of the simulation RNG; trim, curtains, siding, brick, roof, room wall and floor selections are independent.

| Zone | Default wall family | Default floor family |
| --- | --- | --- |
| Living | Five plaster hues, four wallpaper patterns, wood paneling | Hardwood or one of three carpet colours |
| Bedrooms | Plaster or wallpaper | Hardwood or carpet |
| Hall | Plaster, stripe wallpaper or wood paneling | Hardwood (weighted) or beige carpet |
| Open kitchen/dining | Plaster, diamond/atomic wallpaper | Check or speckled linoleum, hardwood |
| Bath | Plaster | Ceramic tile (weighted), check or speckled linoleum |

The original 1950s-inspired patterns are floral, stripe, diamond and atomic. Neutral plaster is recoloured cream, off-white, sage, peach or blue; neutral carpet is beige, green or rose. The bath has ceramic floor tile, not a special bath-wall overlay. A simple fixed white plaster ceiling extends between the inner wall faces. Window reveals have a neutral painted finish, and the inside sill uses that window's existing wood/stone sill finish.

Old schema-v2 placements still compile. Editor-compatible optional overrides on an existing home placement:

```json
{
  "appearance": {
    "rooms": {
      "living": {"wall": "wood-paneling", "floor": "hardwood"},
      "bed-left": {"wall": "wallpaper-floral", "floor": "carpet-rose"},
      "bath": {"floor": "ceramic-tile"}
    }
  }
}
```

Omitted roles use the seeded selection. Any known wall or floor finish of the correct role is valid as an explicit edit; the generated room-family preferences are not restrictions on the editor. Unknown room IDs, fields, wrong-role IDs and null values reject. Room edits don't affect shell, trim or fabric selections, or physical geometry. This is compile-time static art, not a live painting/decorating system. Keep existing IDs, option order and salts stable, or version them deliberately.

## Rendering

`src/client/home-interior-view.js` works exclusively on existing local recipe boxes (tagged exterior panel direction; partition material; floor). It emits the exterior face unchanged into its previous shell texture batch. The inward face is emitted with the adjacent room's finish; a wall face crossing a zone boundary is split only where necessary. Partitions use the same room lookup from each side. Exposed inner reveal surfaces get painted plaster, with the horizontal inner glass sill using the existing window's sill finish. Hidden caps aren't needlessly split. The existing floor top is replaced with six adjoining rectangles; the rest of the floor box remains the same. There is no overlapping floor layer. The original flat ceiling used one down-facing quad; the current [lighting quality correction](LIGHTING.md) replaces it with six room-zoned undersides clipped into the inner walls and a closed opaque ceiling cap, with no collision. It is grouped with the roofs so G → **Hide roofs and ceilings (inspection)** hides both. Rooms retain the current open apertures, no doors or additional furniture. The roof remains the pitched roof from the earlier hybrid design.

The offline `npm run interior-textures` utility creates eleven original 128 x 128 RGB periodic tiles, eight-pixel wrapped gutters, one 576 x 432 colour atlas and manifest under `assets/textures/interiors/`. The art is procedural, not imported photographic assets; patterns, wood grain, fine carpet fibres, lino flecks and grout are texture detail, not polygons. See [actual atlas](../assets/textures/interiors/interior-atlas.png). No new normal map: the shared atlas samples and static vertex contact shading are sufficient for this pass. Plaster and carpet use target vertex colour times normalized source luminance; other surfaces preserve their baked pattern colours. The existing atlas sampler retains metre UV wrapping, tile-safe filtering and footprint fade to tile mean. Material fallback stays coloured. Batches share surface ID and geographic region, and ceilings use the existing roof visibility flag. No material per colour, room or house. Existing exterior atlases and grocery assets are not regenerated. The new files are checked in, so bare startup works.

## Cost and validation

Headless Three.js geometry build for seed 42, counting all building, furniture and window meshes before frustum culling:

| Configuration | Previous triangles | Interior triangles | Previous batches | Interior batches | Raw attributes before/after |
| --- | ---: | ---: | ---: | ---: | ---: |
| 50 shops + 64 homes | 206,060 | 216,044 | 196 | 240 | 12.08 / 13.12 MiB |
| 100 shops + 500 homes | 1,282,600 | 1,360,600 | 444 | 576 | 87.79 / 95.94 MiB |

Adds 156 triangles per home including two ceiling triangles and ten extra floor triangles. One 576 x 432 atlas adds ~1.27 MiB estimated decoded RGBA8 with full mip chain. The most relevant rendering tradeoff is regional surface batch count (+132 in full city before culling); actual GPU draw calls, frame time and memory depend on view. No claim of measured live FPS. If interior batches become expensive, per-region single-atlas material indexing or visibility culling can be profiled later instead of adding per-room meshes or altering the simulation.

All 144 automated tests passed. Regression coverage: deterministic texture regeneration and gutters, exact floor coverage, role validation and round trip, unchanged physical/curtain/grocery data, correct inward and outward wall faces and reveal finish, separate visible roof/ceiling flag, finite attributes, common atlas and material reuse, HTTP assets, mixed-city mesh counts. Real WebGL presentation needs visual review on Thinker; local browser binary unavailable. Use G → Home close-up for outside, Home interior for cutaway; uncheck Hide roofs and ceilings and fly inside to inspect ceiling, or check it for a top-down floor plan. Compare both house designs and the untouched grocer. Proportional visual and unit testing only, no extended soak.
