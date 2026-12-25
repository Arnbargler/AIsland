# Phase 2B — connected street mobility and modular lots

The user approved the 2A visual results and requested the benchmark summary, physical road/sidewalk work and a frame limiter toggle. See [the measured 2A baseline](PHASE2_STREETS.md#colossus-lan-daynight-results--2026-12-25). This builds the geometry and first live pedestrian slice, not a production vehicle controller.

## Run

```sh
cd ~/AIsland
git pull
npm test
HOST=0.0.0.0 PORT=8091 npm start -- --layout=streets
```

Refresh the browser. Street-mode movers now spawn on and walk along legal sidewalks and crosswalks rather than across grass and roads. G has optional green pedestrian-route and amber vehicle-turn-path overlays; these are debug geometry only, off by default. Lot entrances have short concrete paths. G → Check clearance invariants (host token) checks physical clearance, identity and route state. B reports pedestrian nodes/links and rendering mode. Plain start remains the original unrestricted Phase 1 fixture, with identical physics and config/digest format (verified identical default 1,800-tick state digest before/after the change).

## Road/vehicle geometry

- Still 7 m straight carriageway, two right-hand 3.5 m lanes; 0.22 m curb, 0.8 m furnishing verge and 2.2 m clear walking strip on each side (13.44 m overall). Actual rectangular vehicle sweep testing demonstrated that unmodified square corners cannot accommodate the compact bus safely. A 0.8 m local **junction-only apron** uses the furniture verge, keeps the full clear sidewalk, and flares back to the 7 m road over a 1.5 m taper. Asphalt, curb geometry, crosswalk widths, lane entry/exit and stop-line positions derive from the same profile. No geometry elevation or tunnels.
- Authored schema remains v2, street profile ID advances to `main-street-v2`; previous draft profile IDs are rejected explicitly rather than silently reinterpreted. Generated road IDs/coordinates remain stable for the same seed; default lot dimensions and IDs/counts can change. No existing editor saves or migration machinery. Very small 120 m street layouts may contain no lots if the standard frontage cannot fit.
- Provisional rear-axle test vehicle profiles (metres): car width 1.85, wheelbase 2.55, front from axle 3.35, rear 0.9, minimum rear-axle turn radius 3.1; compact shuttle bus width 2.3, wheelbase 3.1, front 4.1, rear 1.0, minimum radius 3.6. These are feasibility envelopes, not final assets or a promise that full-size buses fit. Straight connectors and analytic quarter-circle rear-axle paths (right radius 3.6 m, left 5.08 m) are tested using padded oriented body polygons; path samples are at most 0.08 m apart and 0.12 m padding bounds between-sample translation and rotation. The validator conservatively treats the transition to the narrower road as immediate at the junction boundary (the rendered taper adds space).
- All 11 supported orthogonal combinations of two, three or four arms validate both vehicles on every legal non-U-turn connector. Directed connectors refer to real incoming/outgoing lane IDs. Vehicle front-stop points derived from actual front overhang plus a 0.2 m buffer. Conservative 0.25 m occupancy-cell conflict tables are compiled once per arm topology, using padded bus rectangles; AABBs can report false positives but do not grant unsafe movements. Oncoming straights and opposing right turns are compatible; crossing straights conflict. Mixed car/bus moving-body regressions cover compatible pairs. No autonomous cars/buses, dynamic reservations, vehicle/pedestrian yielding or traffic signals yet; do not mistake a debug turn line for an actual vehicle. Dead ends, U-turns, curves and other road profiles are deferred.

## Pedestrian graph and live movement

- Graph is compiled from the same road nodes, corner pockets, centre of clear pedestrian strip, actual crossing region and lot frontage. A corner connects its two adjacent sidewalks; present arms require crosswalk links, absent arms are ordinary connected paving. Each lot's sidewalk node connects to a 2 m approach ending at the future front entrance boundary. Every link has a physical rectangle and a centre-safe rectangle inset by the exact kernel radius (0.35 m). Corner and branch pockets overlap; the walk graph must be connected.
- Street-mode spawn samples sidewalk lengths, rejecting occupied starts. Local trips choose a bounded walk along adjacent graph links; explicit target requests use a shortest-path search joining reachable links, rejecting nonwalkable targets. Route decisions occur at arrival/command, not every tick. Cold per-slot routes and dense link/cursor fields move with dense slot removal. Each swept move stays entirely within the active convex safe corridor and is also checked against the existing spatial-grid swept circle collision. Transfer only when the actor physically fits the next shared pocket, never through an illegal corner cut. Right-hand steering bias, no teleporting/watchdogs/forced expirations. The old unrestricted kernel is retained only for the primitive fixture.
- Standard generated lot classes: 12×18 m small, 16×18 m medium, 24×18 m large; nominal 2 m setbacks on all sides give 8×14, 12×14 and 20×14 m footprint envelopes. Custom valid authored dimensions still compile. Reusable classes are provisional until actual building designs; clear frontage spacing and whole lot collision validation remain. Actual doors, accessible interior thresholds, driveways/curb openings, parking and large civic/corner parcels need the later catalogue; no occupied building exists now.

## Default world and development verification

| Seed 42, 1 km | Count |
|---|---:|
| Road segments / logical intersections | 144 / 81 |
| Directed lanes / crossing areas | 288 / 288 |
| Valid vehicle turn connectors | 764 |
| Pedestrian nodes / links | 2,362 / 2,650 |
| Small / medium / large lots | 418 / 348 / 253 |
| Total lots / lamps | 1,019 / 1,278 |

CPU-side geometry (excludes movers/grid, debug hidden): 12 day draw batches, 294,056 triangles; 14 night batches, 296,612 triangles and 1,278 points. One shared atlas remains. This is a geometry count, not measured GPU performance.

Five minutes of simulated time in a raw local replay of production kernel, 1,000 walkers, seed 42, 60 Hz / 18,000 ticks: **14,662 arrivals**, zero failed plans, 397 blocked entity-steps, maximum continuous stopped time 1.95 s, minimum 998 moving in a step, final 1,000 moving and zero blocked. Verified clearance/identity every 1,800 ticks and final state passed. Approximate raw wall time per step 0.442 ms including periodic checks on the development host; not a Colossus benchmark or a paced soak. The 30-test suite covers old regressions plus all junction types, swept footprints and mixed compatible movement, derived stop points, connected pedestrian graph and lot profiles, live lot-to-lot crossing and rejected road target, 1k deterministic route/collision progress, debug toggles and render scheduler.

## Uncap rendering setting

Default local renderer still uses requestAnimationFrame/display sync. G → **Uncap rendering (benchmark)** switches to exactly one continuously scheduled MessageChannel task at a time, yielding between submissions; no application refresh cap, no change to physics/publication cadence. The top bar reads Render/s instead of FPS in this mode. Hidden tabs fall back to display-synchronised scheduling. Browser scheduling, compositor refresh, GPU queue/driver limits still apply, and submissions are not guaranteed completed GPU frames or higher displayed FPS. Uncapped mode may use substantially more CPU/GPU; turn it off for ordinary observation. B and export record rendering mode, camera position/target and night flag per window.

The local Chromium executable remains unavailable, so **2B live WebGL appearance, debug overlay and actual uncapped client performance await user browser verification**. Recommended next check: normal display-sync mode, observe crossings and lot approaches for a minute and run G clearance check; optionally turn on the two route overlays, then try uncapped mode briefly and export B JSON in both modes. No hour-long soak. Before live traffic, test reservation/commitment, mixed vehicle-pedestrian crossing occupancy and vehicle collision/exit capacity; actual building models must honour the compiled frontage and entrance ports.
