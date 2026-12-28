# Phase 3B — first furnished market and compact front parking

**Archived prototype.** See [small shops](SMALL_SHOPS.md) for the current designs and parking.

2026-12-25: the user confirmed pedestrians were walking into and out of the Phase 3A shops normally on Colossus, then requested one or two parking spaces per building, original corner produce-market furnishings, a checkout with worker space and a cold section at the back. Furniture must be reusable in future buildings and editor, and eventually movable by Sims. The implementation is an original mid-century neighbourhood grocery, not a recreation of a particular television set.

## Run and inspect

```sh
HOST=0.0.0.0 PORT=8091 npm start -- --layout=streets --shops=6
```

G: **Shop close-up** shows the storefront and two front bays; **Shop interior** hides the roof and frames its contents. Roof visibility is client-only. Existing walk overlay, night toggle and clearance check still work. B shows shop entries/exits, furniture count, parking spaces and interaction position count. A short B export and visual inspection are enough for this slice.

## Lot and parking contract

The new versioned `main-street-shop-v2` fits the existing compact lot (12 × 18 m). Keep the original facade width, 3.3 m walls and 1.70 m entrance; shorten the shell from 12 to 10.5 m depth and shift the front setback from 2 to 5.5 m, retaining 2 m behind it. Place two 2.9 × 5.2 m perpendicular bays, one on each side of the 2 m central pedestrian approach. The shared compiler derives the stall footprint, parking centre, facing, compact car rear-axle target, road port, driveway crossover/pedestrian crossing and painted asphalt geometry from the same local transform and lot frontage. The compact car envelope including 0.15 m padding fits each bay, tested in four orientations. Preserve the sidewalk width and graph; the original flush asphalt apron is now visually superseded by the [lowered curb and continuous sloped brick verge](SURFACE_RELIEF.md), keeping clear concrete sidewalk across each driveway. Omit a lamp if its base conflicts with a curb cut. No road lane, lot boundary, intersection turning policy or junction crossing changed.

These are genuinely allocated, accessible parking footprints, not occupied slots or a completed parking controller. Test cars still drive only on existing lanes; actual entry/reverse maneuvers, reservations, driveway pedestrian priority, parking dwell and pedestrian exits from cars require separate tests before activating parking. Do not create fake parked cars as decorations or allow vehicles across the sidewalk without the traffic contract.

The previous explicit `main-street-shop-v1` recipe remains valid with its original un-furnished shell, setback and no parking for old authored fixtures. New generated shops use v2. Normal zero-shop definitions and baselines are unchanged.

## Reusable furniture catalogue

| Model | Dimensions / count per shop | Physical use positions |
|---|---|---|
| `produce-bin-v1` | 1.6 × 1.1 m, four units | one browse position per bin |
| `checkout-v1` | 2 × 0.7 m, one unit with cash register | distinct customer and worker points, reachable rear service aisle |
| `cold-case-v1` | 2.6 × 0.85 m, two cases against rear wall | one browse position per case |

Produce bins originally showed apples, oranges, leafy vegetables and carrots via original shaded tiled textures (now replaced with photorealistic original image textures by user approval), rather than individual fruit polygons. Cold-case shelves show original photorealistic period-inspired dairy and cheese package textures. Each unit is an independent catalogue model and local transform, not a part of the shell or a bespoke shop controller. Every generated building carries explicit furniture placements, stable local ID + versioned model + local X/Z metre pose + quarter-turn rotation (+ allowed stock material for produce models); compiler combines them with building orientation into globally unique instance IDs. Optional authored `furniture` overrides the recipe defaults. It validates model, fields, floor/walls, object-object overlap, physical aisle clearance and every interaction position before publishing the world. Slots carry IDs, role, position and facing; they are not yet occupancy or live reservation state.

The v2 recipe declares a connected orthogonal aisle graph (2.2 m main aisle where feasible, 1.6 m branches), aligned to the doorway and the counter, side displays and back cases. The compiler proves radius-expanded furniture colliders cannot intersect any allowed centre-safe corridor. Walkers can route from the sidewalk to every position and back. Three initial nearby test walkers per shop receive distinct browsing destinations (rather than one common rear target); normal local trips resume afterward. No buying, selling, worker assignment or timed behaviour yet. No per-tick furniture scan or scripted teleports. This is an authored aisle graph, not a generalized dynamic room pathfinder.

Furniture is instanced by model/material/256 m region, with an ID→instance-transform index; the shell remains separately batched. This preserves a path to per-object updates without rebaking the whole town or treating a mesh ID as identity. A future movable-furniture system must own poses in authoritative LiveState, validate swept move/placement, invalidate/recompile affected nav, account for occupied positions and publish transforms transactionally. At present a valid pose edit can be authored and compiled; objects do not yet move during live simulation. Edits that obstruct fixed aisles or strand a use position are rejected. General editor UI, arbitrary interior route generation, floor changes and interaction reservations remain deferred.

The [furniture finish extension](FURNITURE_FINISHES.md) adds independent visual finish metadata to already compiled furnishings, shared atlas surfaces and per-instance colour; the model and collision/data contract remain unchanged.

## Materials and render budget

`npm run building-textures` regenerates the shared 864 × 864 RGB atlas: original previous four material tiles plus four produce materials and one refrigerated stock tile, 256² per tile with 16 px wrapped gutters. RGB hash tests compare decoded pixels to avoid compressed-byte portability errors. The original stylized atlas was about 468 KiB on disk; the photographic produce version was about 821 KiB and the photographic refrigerated stock update is about 897 KiB, with the same dimensions and GPU texture allocation; no additional runtime dependency or individual fruit texture. The six-shop fixture contains 42 furniture objects, 48 reachable use positions, 12 bays and 12 driveways; CPU-side render compilation reports 80 potential meshes (48 furniture instance batches), 6,876 submitted triangles if all six shops/batches are visible, 18 shared materials and one building atlas. These are geometry counts, not measured GPU frame time. No WebGL browser visual confirmation on the development host; Colossus/Thinker review next.

### Photorealistic produce update

The user liked the furnished shop on Thinker and approved the generated realistic apples, oranges, greens and carrots sheet. The [normalized original source sheet](../assets/textures/sources/produce-photo-sheet.png) is retained at 512 × 512 RGB (four 256² crops, with an inset to avoid quadrant boundaries); original AI-generated concept was 1254². Offline tool decodes the canonical lossless RGB8 source PNG, preserves the interior of each crop and smoothly blends opposing edge strips across a 16-pixel border, so both axes repeat without a hard pixel discontinuity. Atlas gutter behavior is unchanged. The edge blending can introduce a subtle repeated/mixed pattern at close range; inspect it on Thinker before deciding whether to refine it.

The four tile IDs, metre scale, exact atlas regions, 864² resolution, vertex geometry, draw batches, materials, furniture, movement and simulation are unchanged. The five non-produce tiles retain their exact decoded RGB hashes. File size changed from 479,053 to 841,089 bytes (~354 KiB additional one-time transfer); GPU texture memory remains unchanged at the same format and mip chain. No additional runtime texture, normal map, shader, mesh or dependency. The offline source is not part of the runtime download. No additional soak necessary for a texture-only change.

### Refrigerated stock update

2026-12-25: user confirmed the photorealistic produce looks much better and requested the same treatment for the cold section. Original generated mid-century-inspired milk cartons, glass bottles, butter and cheese packages replace the previous procedural stock in the [normalized 256² RGB source](../assets/textures/sources/cold-stock-photo.png). Offline generation uses the same 16-pixel wrap blend as the produce tiles. Both existing front and upper stock planes reuse this single tile (not independently photographed top views). All other eight material RGB hashes are unchanged. Atlas dimensions, gutters, UV scale, geometry, draw calls, shader and GPU texture allocation are unchanged; PNG grew by 77,552 bytes (~76 KiB) for a one-time transfer. Regression checks cover interior-pixel preservation, exact repeat edges and unchanged tile layout. Visual review on Thinker still required; no long soak for this cosmetic change.

## Development verification

50/50 tests pass, including parking fit and driveway clearance, authored move round trip and rejection of blocked aisle, routes to all 48 customer/worker/browse positions and back out, previous door tests, instanced geometry/atlas, worker network and the prior system suite. 64 shops compiled at three 1 km seeds (0, 42, 99): 128 bays and 448 furniture instances in each. Previous no-shop digests unchanged at 1,800 primitive ticks (`bd690988…`) and 7,200 mixed-street ticks (`9a60c3d6…`).

Six shops, seed 42, 1,000 walkers, 16 cars and 4 buses, 7,200 ticks (120 simulated seconds), raw development-host replay:

| Metric | Result |
|---|---:|
| Clearance/identity | Pass |
| Pedestrian arrivals / failed plans | 5,655 / 0 |
| Final moving walkers | 1,000 |
| Door entries / exits | 23 / 19 |
| Initial visits / final inside | 18 / 4 |
| Maximum pedestrian stop | 6.8 s |
| Completed turns / crossing clears | 80 / 80 |
| Vehicle grants / collision stops | 86 / 0 |
| Maximum vehicle wait | 40.92 s |

This test does not establish traffic into/out of parking bays or worker/shopping logic. Confirm appearance, inspect the interior and movement on Colossus, run G clearance, and send a short B stats export before adding further gameplay. No long soak for this asset slice.
