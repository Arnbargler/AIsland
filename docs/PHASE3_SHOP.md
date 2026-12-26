# Phase 3A — first modular shop and real entrance

The current glazing/curtain implementation is documented in [Windows and curtains](WINDOWS_AND_CURTAINS.md); it supersedes any earlier opaque test-pane rendering.

The user confirmed normal pedestrian entry/exit on Colossus. [Phase 3B](PHASE3_FURNISHING.md) supersedes this prototype for newly generated shops with front parking and furniture; the original v1 recipe remains supported. The dimensions and measurements below describe the original Phase 3A slice.

**Design selected by the user 2026-12-25: option 1, red brick / cream limestone trim / dark green shopfront, a period-inspired GROCER sign.** The concept is a visual target, not a runtime asset or a promise of identical geometry.

![Four initial storefront concepts; only upper-left option 1 is approved](assets/shop-concepts.jpg)

## Run the prototype

```sh
HOST=0.0.0.0 PORT=8091 npm start -- --layout=streets --shops=6
```

Explicit street-only and Phase 1 layouts remain unchanged (zero shops); bare startup now uses the [city preset](CITY_START.md). Choose 0–100 test shops in G and reset, subject to compatible lot supply; the default six-shop test uses seed 42, a 1 km map, 1,000 walkers, 16 cars and 4 buses. G provides Shop close-up, Hide shop roofs (inspection), night, walk/vehicle overlays and clearance check. B reports shops/inside, initial test visits, actual center crossings (entries/exits) and the existing server/client/traffic counters. Sign atlas regenerates offline with `npm run building-textures`; checked-in atlas is served directly, no runtime texture generation.

## Implemented slice

- Versioned catalogue recipe `main-street-shop-v1`, shell 8 × 12 m, 3.3 m walls and 0.13 m flat roof slab. Existing nominal small lot 12 × 18 m, at-grade 2 m front setback, local +Z faces the street. Same wall, frame, glass, sill/lintel, trim, floor, roof and sign primitives assemble the same recipe in all four orientations; use it as the seed for further reusable recipe/module extraction, not as a new shop-specific runtime class.
- 1.70 m clear open doorway (widened from proposed 1.20 m to allow two 0.70 m diameter agents to pass), 2.36 m clear height. No active door leaf yet. Actual solid parts determine horizontal wall rectangles; compiler rejects any center-safe walking rectangle intersecting a radius-expanded wall. Separate shop approach, doorway and central interior walk strip extend the same connected pedestrian graph. This is not yet general room/floor navigation. Windows are solid opaque cheap panes. No terrain changes, road changes, new lights or per-tick wall scan.
- Schema v2 optional `streets.buildings` array, each placement exactly `{id,lot,recipe}`. Shared compiler derives origin/front/right from the actual lot frontage, validates fit, uniqueness and referenced recipe, and produces transformed render/collision/navigation data. Authored and generated maps use identical code. Unoccupied lots retain placeholders. Six seeded placements near map center are for inspection, not a commercial zoning algorithm.
- Four 256² original procedural material tiles (wall brick, cream stone, floor, GROCER lettering), padded 576² atlas with metre-scale manifest and shared tile-safe shader. Sign face is one quad (4.7 × 0.6 m), no modeled letters, no brick geometry. Static indexed face batches by material, roof visibility and 256 m region. Same materials/atlas across placements; opaque glazing has a cheap night emissive tint, no separate lights/shadows. Roof inspection changes only visibility.
- Up to three existing nearby pedestrians per shop receive explicit initial interior destinations; they walk normally, not respawned or repositioned. After arrival they resume local trips, with a slightly stronger chance of exploring a shop approach when encountered. There is no purchase, staffing, occupancy capacity, forced arrival/replan, teleport, timeout or watchdog. Entries/exits count actual threshold crossings; inside is a current population count.

## Development verification

47/47 local automated tests passed (existing 40 plus seven new tests). The unchanged zero-shop primitive 1,800-tick and mixed street 7,200-tick digests match the previous baselines (`bd690988…` and `9a60c3d6…`). Existing regression suite plus tests of authored placement rejection/round trip, four orientations, actual bidirectional walk-in/out and window-target rejection, opposed doorway pass, occupied threshold, mixed traffic, atlas regeneration, mesh/material/triangle counts and roof/night toggles, worker serving and reset validation.

Raw headless run on development host, seed 42, 7,200 ticks (120 simulated seconds, mixed default fleet):

| Metric | Result |
|---|---:|
| Final clearance/identity | Pass |
| Pedestrian arrivals / failed plans | 5,571 / 0 |
| Final moving walkers | 1,000 |
| Doorway entries / exits | 22 / 21 |
| Initial planned visits / final indoors | 18 / 1 |
| Maximum continuous pedestrian stop | 6.8 s |
| Completed turns / crossing clears | 80 / 79 |
| Vehicle grants / collision stops | 84 / 0 |
| Maximum vehicle wait | 40.92 s |

The headless test confirms physical movement and continued traffic, not a measured LAN/render capacity. The two-way fixture is a controlled passing case, not proof of doorway capacity or fairness under a crowd. Existing outdoor traffic stress acceptance remains unchanged. No actual WebGL browser was available for visual verification on the development host; the CPU-side geometry/material tests and static HTTP delivery passed. Confirm appearance, day/night texture atlas, roof toggle, visible pedestrian crossings and G clearance on Colossus; a short B export is sufficient. No long soak for this visual/entrance change.

## Colossus test portability follow-up

On Node 22.22.1, the original seven-test building subprocess was killed by SIGKILL after ~20 seconds both in the complete suite (40 previous tests passed) and when run separately. The server itself started. The new atlas test compared compressed PNG bytes, unlike the existing street tests that compare decoded pixels. Node/zlib builds can produce different deflate streams for identical pixels; a mismatch could cause a very large binary assertion report. This is the likely trigger, not a confirmed kernel OOM diagnosis.

The test now shares the generated PNG decoder with the street tests and compares dimensions and decoded RGB SHA-256, plus the exact manifest text, rather than compressed bytes. Large geometry equality checks report a short message instead of a potentially enormous diff. A development-host replay using the exact same PNG scanlines re-compressed with a different zlib configuration passed the atlas regression; restored the original committed asset afterward. No simulation or asset change. **Colossus confirmed the fix (Node 22.22.1): 47/47 passed, zero failures/cancellations/skips/todos, total 5,923.12 ms.** The particular reason for SIGKILL was not independently verified at the OS level; the corrected regression suite now passes on both tested Node versions.

## Next gate

Review the actual prototype visually and physically on Colossus. Address any genuine route/portal or appearance issue before adding dynamic doors, occupancy/queues, full interior nav, varied storefront recipes, furniture, slots, work schedules, stairs, parking or resident capacity. Keep the kit reusable; don't write special movement code for each shop.


## Readable sign LOD — 2026-12-25

User requested the GROCER lettering retain full texture contrast for about one city block, with the existing food texture fade unchanged. For the seed 42 1 km city, intersection-centre distances range 107.79–128.39 m (mean 117.82 m). The reusable atlas material helper now accepts an optional distance detail range. Only the grocer sign opts in: clamp its sampled mip footprint to two texels (or the existing tile-safe limit, whichever is lower); preserve full texture contrast through 130 m camera distance, smoothly blend to tile mean by 170 m. Other materials preserve the original derivative-driven minification. One shared texture, one sample per fragment and unchanged sign quad/batch counts; separate sign shader program. No server state, collision, geometry, atlas or network changes. High-frequency texture retained at distance can alias/shimmer; actual lettering readability depends on projected pixel size, lighting and viewing angle. The 4.7 × 0.6 m physical sign remains unchanged (at one block it may project to only a few pixels high). Verify visually on Thinker; if needed revisit sign proportions or typography instead of adding per-letter geometry or artificial floating labels.
