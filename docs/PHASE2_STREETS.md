# Phase 2A — first street geometry and visual preview (historical baseline)

User approved the generated original street-material previews on 2026-12-25. This records the original 2A build at commit 68d71fe; the newer street mobility implementation is documented in [Phase 2B](PHASE2_MOBILITY.md). The visual slice is accepted by the user; the full Phase 2 mobility gate is separate.

## Start and review

```sh
cd ~/AIsland
git pull
npm test
HOST=0.0.0.0 PORT=8091 npm start -- --layout=streets
```

Open the established LAN URL (or server IP) and refresh. Starts near a central intersection at physical mover scale with grid hidden. **G → Sky and sunlight → Night** changes only local appearance; **Street close-up** and **Fit map** return to the two useful inspection scales. Orbit, pan, scroll, WASD and Q/E still work. The street atlas status in G distinguishes successful loading from a coloured fallback. B shows the usual server/network/client stats plus GPU texture count. The G host-authorized reset can select either layout. No new npm dependencies.

Normal `npm start` remains the exact Phase 1 primitive fixture; `--layout=streets` selects the new world (or use `LAYOUT=streets`). Existing benchmark defaults/config and simulation movement rules have not changed. Street maps allow 120–2000 m; default 1000 m. Other simulation settings remain available.

## What is built

- Authored schema v2 adds `streets:{profile,nodes,edges,lots}` to the existing flat world fields; v1 remains unchanged. IDs are explicit and stable within the generated layout and through manual edits; seed generation uses the existing salted world random stream. Edges reference two orthogonal node IDs; authoring can choose either endpoint ordering. Lot records reference the edge, signed transverse side, start distance from its authored A endpoint, frontage width and depth. No generated mesh data or per-frame geometry is stored in the authored map.
- The common pure `src/shared/streets.js` compiler builds immutable derived bounds, junction surfaces, asphalt, continuous paving, curb strips, two right-hand lane centrelines, crossing areas and paint, clear sidewalk strips, lamp anchors, lots/footprints and entrance/sidewalk ports. Both kernel and browser call it. Hand-authored corner/T-junction fixtures and generated four-way grids compile identically. Limits and validation reject unknown fields/IDs, nonorthogonal links, dead ends (not supported yet), disconnected networks, illegal intersections, road/lot overlap, out-of-bounds envelopes and missing frontage clearance. No curves or raised grades in this slice.
- Provisional single street profile: two 3.5 m lanes (7 m carriageway), 0.22 m visual curb strip, 0.8 m pole verge and 2.2 m clear sidewalk per side (13.44 m total right-of-way). All are flat, with thin render offsets and polygon offset only to avoid fighting between layers. Crossings and stop lines are tied to real connected approach geometry, not arbitrary paint. Centre lines are dashed. Lots are compact rectangular parcels with a nominal 2 m inset footprint and a sidewalk connection. Generated road spacing is about 115 m; nominal lot depth 18 m. Corners deliberately have generous reserved empty space pending corner-lot profiles and swept vehicle turn tests. Outlines and flat pads indicate the lots, not physical buildings.
- Shared brick/asphalt/curb/grass atlas uses metre-scale UVs. The shader wraps locally in each region using derivatives from unwrapped coordinates, bounds the mip footprint to gutter-safe levels, and fades to the tile's measured linear-light average before deep atlas mip bleeding. One atlas GPU texture, four batched surface meshes. No individual brick polygons. Three.js resources are rebuilt only on world revision; shared atlas loaded lazily and reused.
- Low-poly dark iron tapered poles, acorn globes and caps are three instanced meshes with shared geometry/material. About 4.5 m high, nominal ~24 m spacing adjusted to fit each road. In night mode a warm emissive globe, instanced translucent additive ground pool and one distant point batch suggest lit streets. **No per-lamp dynamic lights or shadow maps.** Night mode is a local preview switch, not a clock or NPC-driven lighting. Lamp bodies, curb strips and lot pads are not collision obstacles yet.

## Default seed 42 / 1 km measurements

| Compiled content | Count |
|---|---:|
| Logical intersections/corners | 81 |
| Road segments | 144 |
| Lane centrelines / crosswalk areas | 288 / 288 |
| Lots / lamps | 972 / 1,278 |
| Authored JSON | 112,879 bytes |

CPU-side render-object inspection (before frustum culling, excludes movers/grid and UI): 12 opaque draw batches and 288,020 submitted static triangle instances in daylight; night adds one instanced light-pool mesh (2,556 triangles) and one 1,278-point batch. These are geometry counts, **not measured GPU performance**. All static city geometry is compiled once per revision and no new work runs per server simulation tick. Whole-city batching deliberately avoids per-fixture scene objects; measure actual browser costs before adding spatial chunks/LOD. Road textures are original PNGs from the approved generator.

## Verification and limitations

At the 2A commit, 24 automated tests passed locally. The development Chromium executable was unavailable, but the user subsequently deployed the actual WebGL app on Colossus and confirmed the street appearance looked good. The four real client JSON exports below validate runtime atlas loading and observed delivery; the separate newer 2B build has its own geometry/routing regressions.

At this historical commit the movers were still unrestricted on the flat map. The lane lines/sidewalk ports were geometry metadata, not pathfinding. See Phase 2B for live pedestrians, vehicle-envelope tests and lot connections. No detailed buildings, vehicles, editor UI or changed AI behaviour in 2A.

## Colossus LAN day/night results — 2026-12-25

User-supplied rolling-window exports: `streetday.json`, `streetnight.json`, `fitday.json`, `fitnight.json`. Build `68d71fe`, Node v22.22.1, simulation worker; 1,000 movers, seed 42, 1 km, 60 Hz physics, 30 Hz publication; physical markers, interpolation and antialiasing on, grid off, pixel ratio 1. User confirmed the visual result. Raw files remain external to the repository.

| Metric (mean of matching 1 s windows) | Street day | Street night | City day | City night |
|---|---:|---:|---:|---:|
| Matching windows | 60 | 60 | 28 | 60 |
| Render FPS | 60.01 | 60.01 | 60.00 | 60.03 |
| Frame p95 (mean of window p95s), ms | 16.76 | 16.78 | 16.76 | 16.76 |
| Draw calls | 13 | 15 | 13 | 15 |
| Submitted triangles incl. 1k movers | 396,020 | 398,576 | 396,020 | 398,576 |
| GPU textures | 1 | 1 | 1 | 1 |
| Server mean step, ms | 0.584 | 0.585 | 0.582 | 0.585 |
| Browser receive Hz | 30.02 | 30.01 | 30.02 | 30.01 |
| Server tick Hz | 60.04 | 60.02 | 60.03 | 60.04 |

The 60-window city-day history included 32 preceding night windows (15 draws), excluded from its day column. The four rolling histories overlap: 220 unique timestamps (77 day, 143 night), not 240 independent windows. Camera position and lighting were not recorded per window in this build; names reflect the user's view selection, and matching draw counts distinguish lighting, not view position. Across all unique windows: mean 60.02 render FPS, maximum sampled frame 17.2 ms, mean server step 0.584 ms, worst sampled step 1.334 ms, mean step duty 3.51%, zero late ticks, client gaps, owner/client skips, blocked steps or failed movement plans. Final cumulative counter 22,872 arrivals at tick 26,085.

Night adds **two draws, 2,556 triangles (+0.65% of submitted triangles) and 1,278 points**, no additional GPU texture. Observed performance stayed at the approximately 60 Hz display-synchronised ceiling; this does not quantify uncapped execution or GPU headroom. No observed slowdown, but not evidence of zero GPU cost. User approved continued work; no long repeated soak for visual changes.
