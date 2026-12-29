# AIsland

A browser-first living island simulation, built from a clean slate with Node.js and Three.js.

AIsland is AIworld's successor, not a fork. AIworld taught us how to simulate a town; this project is our opportunity to design the engine, world and assets together. The [original project](https://github.com/Arnbargler/AIworld) remains the playable prototype and historical reference. **No old implementation code, models or textures are being imported.** The user expressly authorized reuse of the old name lists only.


**Graphics target:** 1920×1080 at a sustained 60 FPS on Thinker. The browser preserves viewport aspect ratio and native device pixels up to a hard 1920×1080 drawing-buffer cap; uncapped submission remains available for benchmarks. B reports the actual drawing-buffer size. Shadow-map quality is independent of this cap.

## Reproduce an incident

Open **B**, **N** or **V** and click **Replay incident**. Select a Sim or vehicle first to follow it in the report. The downloaded JSON contains the inputs for the whole island since reset. Run `npm run replay -- /path/to/incident.json` in a separate terminal to check for **MATCH**. The island keeps running. [Capture and playback instructions](docs/REPLAY.md) · [Current seven milestones](docs/ROADMAP.md#current-seven-milestones)

## Phase 1 complete — moving-entity testbed

The first original implementation is runnable: a deterministic authoritative Node.js simulation, minimal authored flat map, swept collision and local avoidance, binary full snapshots, and a Three.js browser viewer. It starts with **1,000 independently moving entities**; 5,000 and 10,000 are stress presets. No old code or assets were imported.

Phase 1 implementation and Colossus automated benchmarks are complete: **11/11 regression tests, 36/36 valid final benchmark states and no recorded late ticks or sequence gaps in the final 27 paced runs**. Short LAN results and 30-minute loopback soak are recorded. Repeated dense stress revealed a long-duration crowd blockage despite valid clearance; random destination reflection now corrects the demonstrated artificial corner bias, with 14/14 updated tests passing locally and on Colossus. The earlier Colossus benchmarks are the pre-fix baseline. Post-reflection extended LAN and preliminary concurrent GPT-OSS conversation tests meet timing/delivery/render targets in observed windows. User confirmed the live G clearance/identity check passed (`15a990c59d62`). Phase 1 acceptance complete; The first Phase 2 street slice was visually accepted; the second slice adds a connected live pedestrian network and validated vehicle envelopes. Phase 2B clearance passed on Colossus; Phase 2C adds a live test fleet and two-way pedestrian crossing arbitration. See [Phase 1 results](docs/PHASE1.md).

### Run on Colossus (trusted LAN)

Requires Node.js 22 or newer and npm. From a fresh clone:

```sh
git clone https://github.com/Arnbargler/AIsland.git
cd AIsland
npm ci
npm test
npm start
```

Open `http://colossus.local:8091/` from a LAN browser (or use the server IP). Port 8091 avoids the earlier AIworld port 8090. Bare startup now selects the [full city preset](docs/CITY_START.md): 1,000 named residents, 500 homes, 100 shops, 500 cars, 50 buses, distributed traffic, active shops and free walking, worker 60/30 Hz. It binds to 0.0.0.0:8091 for the trusted Colossus LAN by user request. Use `HOST=127.0.0.1 npm start` for loopback only. Do not expose it to the internet. **G** changes population, rates, seed, map size and fleet counts, resets the simulation and checks clearance without a token by default. All connected trusted-LAN clients can use these controls; optionally set `AISLAND_HOST_TOKEN` at server startup to require a token again. **B** opens the stats panel and JSON export. Its optional **Detailed timing** checkbox adds [step phase, CPU, sampling and GC diagnostics](docs/STEP_DIAGNOSTICS.md) without resetting the simulation or changing its timing policy. Drag to orbit, right-drag to pan, scroll to zoom, WASD to move and Q/E for elevation. Click **First person** (F) to drop to ground level and walk with WASD, Shift to run, move the mouse to look, Esc releases the cursor (click the scene to capture again), F returns to orbit. This [local observer](docs/WALK_CAMERA.md) respects static solids without becoming a Sim.

To view the street slice with brick paving, marked crossings, standard empty lots, acorn lamps and live sidewalk walkers, start with `HOST=0.0.0.0 PORT=8091 npm start -- --layout=streets`. G provides time preview, street close-up, route overlays and an uncapped render-submission benchmark toggle; Fit map shows the whole island. The explicit street test layout defaults to 16 cars and 4 compact buses; adjust counts in G (up to 1,000 cars and 1,000 buses independently, a stress setting) or use `--cars=0 --buses=0` for walkers alone. G also offers **Traffic distribution**: Centralized (original congestion stress test, default) or Distributed (citywide lane spawning and unbiased legal turns). Apply with Reset simulation, or start with `--traffic-distribution=distributed`. B shows the selected mode and count within 220 m of the city center. Press **V** or click a test vehicle to inspect current/longest waits and blockers, center the camera, or export diagnostics. The original benchmark remains available with `npm start -- --layout=primitive`; explicit layouts retain their previous test defaults. [Continuous road ribbons](docs/CONTINUOUS_ROADS.md) share one curve/straight profile with constant width around bends; G → Road bend focuses this geometry. [Road continuations](docs/ROAD_CONTINUATIONS.md) only paint and protect crossings at three- or four-arm junctions; dead ends permit rolling U-turn entry when clear. [Bend queueing](docs/BEND_QUEUEING.md) makes two-arm connections normal driving lanes that support multiple queued vehicles without a turn grant. See [Phase 2 traffic](docs/PHASE2_TRAFFIC.md), [Phase 2 mobility](docs/PHASE2_MOBILITY.md) and the [Phase 2A visual benchmark](docs/PHASE2_STREETS.md).

The [small shops](docs/SMALL_SHOPS.md) are a walk-up **Bakery**, **Willow Foods** with two parking spaces, **Roast King** with a service counter and café seating, and walk-up **Quick Mart**. The medium shops are **Maple Table** (four parking bays, 20 dining seats and a separate kitchen) **Burger World** (12 dining seats, a compact terracotta pavilion and a functioning private drive-through lane), and **Fuel Box** (a container-style kiosk and a two-pump fuel forecourt). All shops use one shared textured cash register design. Use **G → Shop design** to pick one, then **Shop close-up** or **Shop interior**. **B → Buildings** shows the mix, doorway crossings, parking spaces and use positions. For a small test use `npm start -- --layout=streets --shops=4 --medium-shops=3`. Add `--activities=1` (or enable Live shop activities in G and reset) to test autonomous browsing, wandering, café seat use, restaurant dining, scripted social encounters and departures. **N** opens the read-only Sim inspector. See [Phase 3C activities](docs/PHASE3_ACTIVITIES.md). Enable **Improved pedestrian steering/recovery** in G and reset (or add `--pedestrian-recovery=1`) to experiment with local progress-aware yielding/backtracking. [Design, controls and reversibility](docs/PEDESTRIAN_RECOVERY.md). The same option includes [short-term navigation memory and optional destination reconsideration](docs/NAVIGATION_MEMORY.md), with B and N diagnostics.

Enable **Free outdoor walking (experimental)** in G and reset (or add `--free-walking=1`) to try local detours outside preferred sidewalks and crosswalks, 80% grass walking speed, personality-dependent unmarked-road choices and traffic yielding to actual pedestrians. It includes improved recovery and preserves solid obstacles and protected doorways. [Expanded outdoor recovery](docs/OUTDOOR_OBSTACLE_RECOVERY.md) adds progressive 4/6/10 m bounded detours, shape-aware obstacle memory and cooperative physical escape from a mutually blocked committed vehicle, with B/N/V diagnostics. The [vehicle corner clearance fix](docs/VEHICLE_CORNER_CLEARANCE.md) corrects the circular walker sweep at vehicle corners without adding recovery behaviour. B and N show the new measurements. [Marked crossing preferences](docs/CROSSING_PREFERENCES.md) align road-facing chamfer perception to rendered asphalt, allow personality-based normal waits and prefer marked crossing over discretionary road entry without altering collision checks; B/N report why Sims enter unmarked asphalt. See [Free outdoor walking](docs/FREE_WALKING.md). Off by default in explicit test layouts for direct comparisons; enabled in bare city startup. [Colossus free-walking population benchmarks](docs/COLOSSUS_FREE_WALKING_2026-12-26.md) passed clearance at 1k, 2.5k, 5k and 10k with 550 vehicles. User accepts the movement baseline and wants to pause movement changes; the intended finished city is roughly 1,000–2,000 residents with natural demographic fluctuation and a few hundred cars, not a hard cap.

In **G → Buildings on reset**, use sliders or exact numbers for **Small houses**, **Medium houses**, **Small apartments**, **Medium apartments**, **Small shops** and **Medium shops**. Up to 500 houses, 100 small and 50 medium apartment buildings, 100 small shops and 50 medium shops share the island, subject to compatible land. The default 100-shop mix is 90 small and 10 medium. The standard city starts with 350 [small houses](docs/PHASE3_HOMES.md) and 150 [medium houses](docs/MEDIUM_HOUSES.md). Try 4 small and 4 medium for one of each design on the default map. Use **Home design** to inspect the exterior or individual floors. **Next home** cycles through real examples of that design and shows the main wall material. Each medium house has one parking space and a [backyard](docs/MEDIUM_HOUSES.md#backyards). Select a medium design and click **Backyard** in **G** to inspect its back door, planting, fence and terrace. Some yards are open and some have chairs or benches. With **Needs and domestic activities** enabled, residents explore their own yard, garden and relax outside. Watch them in **N** and check garden counts under **B → Buildings**. **Show lot outlines** restores the boundary and vacant plot overlays. **B** shows the actual design mix and bed count.

[Small apartments](docs/SMALL_APARTMENTS.md) include **The Kiln**, a limestone walk-up with six single-bed studios, and **The Cove**, a four-storey ivory building with one double-bed apartment per floor. Both have numbered private doors. The Cove's upper three apartments have sliding glass doors and two chairs on each balcony. Residents can sit there together during the day. In the default city set **Small apartments** to 2 and reset, or append `--small-apartments=2` at startup, to try both. The default is zero. Select a building in **G → Home design** to inspect its floors and trim.

[Medium apartments](docs/MEDIUM_APARTMENTS.md) add **Solana** (seven storeys, 14 studios) and **The Beacon** (eight storeys, eight double-bed suites). Set **G → Buildings on reset → Medium apartments** to **2** for one of each, or use `--medium-apartments=2`. Both have five parking bays, furnished balconies, stairs and a shared four-person elevator. In first person, call the car, step inside and click the panel or press the floor number. **1** is street level. **B → Buildings** tracks trips, passengers and waits. Worlds taller than four storeys use centimetre-precision snapshots.

[At-grade surface relief](docs/SURFACE_RELIEF.md) adds real curb faces, raised sidewalks and lawns, continuous brick driveway ramps, lowered crossings and slope-aware display/camera heights without changing navigation or snapshot data. All eight house plans draw from 20 [coordinated exterior schemes](docs/HOME_SHELL_FINISHES.md). A world seed and placement ID choose brick, horizontal or vertical siding, or render and stone, with matching trim, doors, accents and suitable roof finishes. [Procedural home interiors](docs/HOME_INTERIORS.md) add separate indoor wall faces, seeded room wall/floor finishes, painted reveals, wood/stone inner sills and a flat ceiling that hides with the roof; one shared interior atlas. [Procedural furniture finishes](docs/FURNITURE_FINISHES.md) reuse the home wood and interior atlases, with seeded upholstery/linen/laminate and enamel colours on the existing instanced models, no extra triangles.

For a [lighting comparison on Thinker](docs/LIGHTING_CHECKS.md), keep High · 16 selected in G. **G → Local view → Instant light radius** adjusts how close the camera must be to a switch for immediate shadows. The browser remembers the setting, which defaults to 12 m. Set it to 0 m to compare normal fades. B reports the radius and separates camera rendering from shadow work.

**G → [Surfaces and atmosphere](docs/ENVIRONMENT.md)** adjusts ground weathering, contact shading, distance haze and cloud cover. Toggle the group to compare a fixed view in **B**. Settings are local to this browser.

**G → Headlights and brake lights** controls [vehicle lighting](docs/VEHICLE_LIGHTING.md). Try Night preview and compare Off, Fixtures only and Full. The default 30 m low beams illuminate pavement, traffic, pedestrians and lower walls. Both cars and buses have brake lights that work in daylight. Vehicle lights use **zero** of the 16 local shadow slots. **B → Vehicle lighting · browser** reports beam and fixture counts, obstruction, memory and CPU timing.

[Exterior doors](docs/EXTERIOR_DOORS.md) swing inward at houses. In first person, click the panel within 1.5 m to open or close it. Most Sims shut the door behind them and will close a door left open by someone else. Cedar, Sage, Twin Gables and all four medium houses have single front doors. Each medium house also has an independently operated single back door with the same controls and closing behaviour. Clay has double doors. The bakery has one automatic glass door and Willow Foods and Roast King have two. Click any shop entrance to hold or release it. **B → Buildings** shows the shared counts.

Use wall switches for each room and the porch. Click the floor lamp and bedside lamps independently. The writing desk is unlit. Sims choose lights for the rooms they use, can forget to turn them off and consider sleeping or awake housemates. **N** shows a resident's home circuits and last control action. **B** counts lamps, bedtime use and shadow coverage. [Try the switches on Thinker](docs/LIGHTING_CHECKS.md#porch-and-interior-switches).

Homes have [horizontal blinds, vertical blinds and curtains](docs/WINDOWS_AND_CURTAINS.md), with one style and colour throughout each home or apartment unit. Shops retain their fabric curtains. Left-click the glass to open or close an individual covering. Sims can operate reachable panes. B reports closed windows and changes. Each pane transmits light from its own room. High-quality nearby GPU spotlights, shadow maps, sealed building corners/eaves and G lighting-quality presets now replace the initial flat room-brightness approximation. High quality reaches 135 m with 16 shadow slots by default on supported GPUs (8 remains selectable), outdoor street/porch priority and gradual slot handover; room-local analytical lighting and terrain-draped window/porch/street washes preserve powered lights beyond the shadow budget and transition range, including when turning in place. See [Building lighting](docs/LIGHTING.md).

The [Colossus mixed-city acceptance results](docs/COLOSSUS_MIXED_CITY_2026-12-26.md) record 1,000 Sims, 600 vehicles, 50 shops and 64 homes with live activities and improved recovery; the user accepts natural congestion and wants to discuss [resident architecture](docs/RESIDENT_ARCHITECTURE.md) next.

Enable **Resident identities, homes and jobs** in G or use `--residents=1 --count=120 --homes=64 --shops=50 --activities=1` alongside `--layout=streets`. N shows individual profiles/assignments, **Follow Sim** camera tracking, and **All Sims** compact multi-column, full-page live searchable roster. B reports real capacities and assignments. See [resident identity implementation](docs/RESIDENTS.md). Existing anonymous test modes remain available.

For reproducible benchmarks, threading modes, protocol details and known limits, see [Phase 1 testbed](docs/PHASE1.md).

The [irregular street layout](docs/IRREGULAR_STREETS.md) adds seeded diagonal roads, angled junctions, real terminal streets and bus turnarounds to the [curved roads and freely oriented frontage lots](docs/CURVED_STREETS.md). In G use Angled junction, Dead end or Curved street; turn Irregular street layout off for the preceding curved grid or turn both generator options off for the original straight grid. The future island editor is a first-class architectural constraint, not a first-milestone feature. Generated and manually authored maps will use the same versioned world definition, asset catalogue, geometry compiler and validators. Build assets from reusable wall, window, door, roof, stair and furniture modules; design lots and vehicle envelopes together with the streets.

## Daylight and resident life

At **24×**, each hour covers a day on the island. Sunrise (04:00–05:00) and sunset (21:00–22:00) count toward **45 real minutes of daylight**, followed by **15 minutes of night**. The sun and nearby shadows move across the island, street lamps come on gradually and stars appear at dusk.

**G → Sky and sunlight** previews any time locally. Choose **Follow world day/night** to rejoin the live sky. **G → World clock · all players** applies speed and daylight changes live. See [Daylight and the island clock](docs/DAYLIGHT.md) for timing, controls and a short test route.

Hungry Sims can go home or try a restaurant. In **N**, watch **Going to restaurant** change to **Walking to restaurant table** only once the diner is inside. A full room can send them elsewhere. At home, the fridge stays free until the resident is inside their house or private apartment. **B** counts completed meals at home and in restaurants. See [Choosing a place to eat](docs/RESIDENT_LIFE.md#choosing-a-place-to-eat).

Bare `npm start` enables the civil clock, basic needs and real domestic furniture interactions. N shows preferred sleep hours, lighting preferences, satisfaction, intentions and use positions. B reports decisions, claims, completions and overdue work. Disable domestic life in G and reset or use `--life=0` to compare the movement/shop workload. [Resident life architecture and controls](docs/RESIDENT_LIFE.md).

## Visual direction

[Warm contemporary buildings](docs/VISUAL_DIRECTION.md) use one modular low-poly kit and [shared materials](docs/VISUAL_THEMES.md). The simulation calendar stays independent of the architecture.

## Start here

| Document | Purpose |
|---|---|
| [AGENTS.md](AGENTS.md) | Mandatory development rules and boundaries |
| [Vision](docs/VISION.md) | Goals, intended world, gameplay and scope |
| [Lessons learned](docs/LESSONS_LEARNED.md) | Audit of AIworld and evidence from its experiments |
| [Architecture](docs/ARCHITECTURE.md) | Entity data, clocks, phases, workers and networking |
| [World and map editor](docs/WORLD_EDITOR.md) | Canonical editable map schema and generation/compiler pipeline |
| [Irregular streets and dead ends](docs/IRREGULAR_STREETS.md) | Arbitrary approach headings, physical turnarounds, diagonal streets and seeded topology |
| [Compact junctions](docs/COMPACT_JUNCTIONS.md) | Angle-sized verified intersections and crossing-free terminal sidewalks |
| [Curved streets and rotated lots](docs/CURVED_STREETS.md) | Authored curve controls, port angles, rotated footprints and real navigation |
| [Visual direction](docs/VISUAL_DIRECTION.md) | Contemporary materials and housing sizes |
| [Design standards](docs/DESIGN_STANDARDS.md) | Road, lot, building, vehicle and interaction contracts |
| [Modular asset pipeline](docs/ASSET_PIPELINE.md) | Reusable parts, manifests, validation and rendering |
| [Texture library](docs/TEXTURES.md) | Seeded offline generator, first four repeating street materials and preview |
| [Navigation](docs/NAVIGATION.md) | Routes, portals, local avoidance, traffic and transit |
| [Free outdoor walking](docs/FREE_WALKING.md) | Optional preferred surfaces, local detours, crossing/traffic safety, personality and diagnostics |
| [NPC behaviour](docs/NPC_BEHAVIOUR.md) | Event-driven actions, personality, daily life and AI |
| [Performance](docs/PERFORMANCE.md) | Target hardware, budgets, metrics and experiment rules |
| [Testing](docs/TESTING.md) | Reproducible simulation, geometry and soak tests |
| [Roadmap](docs/ROADMAP.md) | Ordered milestones and acceptance gates |
| [Phase 1 testbed](docs/PHASE1.md) | Run instructions, implementation, baseline and acceptance checklist |
| [Phase 2 streets](docs/PHASE2_STREETS.md) | First shared street compiler, local day/night preview and validation |
| [Phase 2 mobility](docs/PHASE2_MOBILITY.md) | Connected live pedestrians, validated turns, standard lots and render benchmark toggle |
| [Gridlock and pedestrian transfers](docs/GRIDLOCK.md) | B and V diagnostics, full blocking chains, alternate turns and the Colossus comparison |
| [Phase 2 traffic](docs/PHASE2_TRAFFIC.md) | Live test cars/buses, crossing priority, intersection/exit reservations and mixed tests |
| [Shops](docs/SMALL_SHOPS.md) | Bakery, Willow Foods, Roast King, Quick Mart, Maple Table, Burger World and Fuel Box, placement, shop fixtures, parking and inspection |
| [Phase 3A shop](docs/PHASE3_SHOP.md) | Archived first shop prototype and entrance tests |
| [Phase 3B furnishing](docs/PHASE3_FURNISHING.md) | Original parking, furniture catalogue, produce textures and shop use positions |
| [Phase 3C activities](docs/PHASE3_ACTIVITIES.md) | Optional live interactions, event-driven dwell, personality, shop visits, claims and N inspector |
| [Phase 3D homes](docs/PHASE3_HOMES.md) | Four small contemporary designs, beds, furnishings, lot fit and access tests |
| [Small apartments](docs/SMALL_APARTMENTS.md) | The Kiln, The Cove, private doors, household resources and multi-floor inspection |
| [Medium apartments](docs/MEDIUM_APARTMENTS.md) | Solana, The Beacon, shared elevators, floor controls and 16-bit heights |
| [Medium houses](docs/MEDIUM_HOUSES.md) | Juniper, Canyon, Driftwood and Tern with backyards, one-car parking and walkable stairs in two-storey homes |
| [Handoff](docs/HANDOFF.md) | Current status and the next authorized step |

## Principles

- One authoritative simulation; clients render and send validated intentions.
- Compact, data-oriented hot state; infrequently used records stay cold.
- Fixed simulation ticks, event-driven activity decisions, bounded work and measured parallelism.
- Multithread where work can genuinely run independently. Do not put mutually dependent mutable simulation state on separate threads.
- One source of truth for terrain, roads, lots, collision, navigation and visual placement.
- Prefer original, reusable low-poly assets, tasteful architectural variety and inexpensive rendering.
- Measure the real system on Colossus, including snapshot delivery, not just browser FPS.
- Actual emergent behaviour, not teleporting actors or watchdogs that conceal broken logic.

Exact numbers and schemas marked **proposed** are starting hypotheses, not unchangeable requirements. Validate them in the relevant milestone. The domain documentation records the intended architecture; Phase 1 implements only its currently exercised subset.
