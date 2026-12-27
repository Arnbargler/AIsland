# Contemporary home exteriors

Choose a design in **G → Home design**. **Home close-up** shows the nearest example to the island centre. **Next home** visits another placement of that design and keeps the exterior, floor or garden view. The counter gives the current index, number of examples and main cladding. The button appears when there are at least two examples. Changing the view leaves the shared world untouched.

## Generation

All four small and four medium plans can use every scheme in `HOME_EXTERIORS` in `src/shared/home-finishes.js`. The first eight schemes preserve the catalogue colour combinations. Each row chooses the main wall, accent, entry and a matching set of joinery colours. The house plan determines where each role appears.

| Primary surface | Schemes |
|---|---|
| Brick | Canyon, Sandstone, Orchard, Copper, Espresso, Merlot |
| Vertical siding | Cedar, Sage, Twin, Tern, Woodland |
| Horizontal siding | Harvest, Estuary, Fern, Coastal |
| Render or stone | Clay, Juniper, Driftwood, Dune, Lagoon |

The shared compiler hashes the world seed and stable placement ID with a separate key for each decision. The default main scheme is an equal choice among the 20 rows. Frames, sills and fascia share a finish. Doors, exterior timber and garage panels draw from coordinated alternatives. Gable and hip roofs can use shingles or standing seams. Shed and flat roofs use the seam finishes. The flat roof surface is separate from the parapet, so brick stays on the vertical faces. Each [home or apartment unit gets one window covering style and colour](WINDOWS_AND_CURTAINS.md) independently of the exterior.

Rebuilding the same definition repeats the choices. Previously unpinned homes get the new appearance on compilation. These choices consume no simulation or layout random numbers. They leave room finishes, furnishings, yard, navigation, collision, lighting, door behaviour and capacities alone.

## Authored placements

A placement can pin a complete scheme by name, even one originally associated with a different house size. Any of the following fields can also be used on their own. Omitting the palette keeps the seeded choices for all unspecified roles.

```json
{
  "appearance": {
    "palette": "orchard",
    "shell": { "cladding": "brick-copper", "accent": "siding-cream", "cover": "spruce-seam" },
    "roles": { "door": "deep-teal", "garage": "stain-walnut" }
  }
}
```

Use finish IDs from `HOME_FINISHES`. Wall roles are `cladding`, `accent` and `entry`. The `cover` role accepts seam or shingle finishes. The compiler also supports individual trim, window and [room overrides](HOME_INTERIORS.md). The [earlier prototype homes](HOME_FINISHES.md) retain their own palette and shell keys. The G inspector has no live repaint control.

## Rendering and cost

The client resolves each role to an existing surface tile and vertex tint. Horizontal and vertical siding use different texture coordinates on the same tile. Interior wall coordinates are independent. Shingle rows follow each eave, with spacing measured along the actual roof slope. The brick shader tints the clay using the red and green channels of the source photograph and preserves the mortar. The far colour uses the measured pigment coverage and mortar contribution. Changing the source brick photograph may require retuning the thresholds in `src/client/home-material.js`.

Meshes are grouped by surface, 256 m region and roof visibility. Paint colours share a batch. Additional materials within a region can add batches. The following counts compare the seed 42 default with 500 homes and 100 shops against commit `8f85082`. The counts cover the building view before culling and include instanced triangles.

| Measurement | Previous | Current |
|---|---:|---:|
| Building view mesh count | 916 | 931 |
| Exterior meshes | 93 | 108 |
| Window meshes | 12 | 12 |
| Building view triangles | 2,298,332 | 2,298,332 |
| Window triangles | 9,220 | 9,220 |

The blind and curtain atlas grew from 512 × 256 to 512 × 512. The home colour and normal atlases are unchanged. Measure frame rate separately on the target hardware. Run `node --test test/contemporary-finishes.test.js test/windows.test.js test/building-controls.test.js` for the focused generation, geometry, window and inspection checks.
