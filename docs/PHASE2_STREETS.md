# Phase 2A — first street geometry and visual preview

User approved the generated original street-material previews on 2026-12-25. This is a small, runnable street slice, **not the completed Phase 2 mobility gate**.

## Start and review

```sh
cd ~/AIsland
git pull
npm test
HOST=0.0.0.0 PORT=8091 npm start -- --layout=streets
```

Open the established LAN URL (or server IP) and refresh. Starts near a central intersection at physical mover scale with grid hidden. **G → Night preview** changes only local appearance; **Street close-up** and **Fit map** return to the two useful inspection scales. Orbit, pan, scroll, WASD and Q/E still work. The street atlas status in G distinguishes successful loading from a coloured fallback. B shows the usual server/network/client stats plus GPU texture count. The G host-authorized reset can select either layout. No new npm dependencies.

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

24 automated tests in the local suite (19 existing plus five new) cover deterministic generation and canonical order, max/min size fixtures, manual corners and T, rejected edits, lane/crossing placement, lot/port/lamp clearances, immutable output, 1k mover validity, worker static-file serving and layout resets, and CPU-side Three.js scene batching/atlas shader insertion/night toggle/disposal. Run `npm test` to repeat. The development environment's Chromium wrapper lacked its executable; actual WebGL shader compilation, day/night visual quality and client FPS are **not yet verified**. Colossus/Thinker browser review is the next acceptance step. No extended soak is warranted for this visual slice.

The primitive movers still move freely over the flat map, not on the sidewalk/road network. The lane lines/sidewalk ports are geometry metadata, not pathfinding. Actual vehicle swept turning envelopes, compatible turns, crossing rules, collision against placed assets, corner lot/driveway details and authoritative pedestrian routing remain open; do not mark Phase 2 accepted on appearance alone. No detailed buildings, vehicle simulation, editor UI or changed AI behaviour.
