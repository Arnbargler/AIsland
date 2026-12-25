# Phase 2C — mixed test cars, compact buses and pedestrians

User authorized the first live traffic test after reviewing the [2B Colossus results](PHASE2_MOBILITY.md#colossus-lan-results--2026-12-25). This is a geometry/mobility experiment, not production traffic or transit.

## Run and inspect

```sh
cd ~/AIsland
git pull
npm test
HOST=0.0.0.0 PORT=8091 npm start -- --layout=streets
```

Default street world: 1,000 pedestrians, 16 cars, 4 buses, 1 km, seed 42, 60 Hz kernel, 30 Hz publication, worker mode. Fleet counts are independently adjustable in G then Reset simulation, or at startup with e.g. `--cars=8 --buses=2` (also CARS/BUSES environment variables). Limit is 64 total; zero cars and buses restores walking-only mode. Plain start still selects the original primitive benchmark, without a fleet.

**Trusted-LAN controls:** user requested no secret code. Reset, clearance checks and detailed profiling are token-free by default; they affect the shared server/world, so every connected client can use them. Loopback remains the default binding. Explicit 0.0.0.0 is for a trusted LAN only: do not forward the port or expose publicly. To restore authorization, configure `AISLAND_HOST_TOKEN` at startup and enter that value in G. The server no longer randomly generates/logs a token. Validation, origin checks, rate limits and bounded queues remain; this is not a public authentication system.

## Behaviour and constraints

- The fleet moves on the **same validated directed lanes and rear-axle turn connectors** as the road compiler. Original cheap colored test car and compact shuttle bus shapes use the same tested body dimensions; body, glass, roof and wheels are instanced (at most eight additional draw batches). No new textures/dependencies. No per-vehicle scene hierarchy or physics in the browser.
- Seeded spawn/turn choices bias the fleet toward the central review area; lanes farther out remain available, and routes are loops/trips through connected streets, not fixed passenger routes. Provisional speeds: car 8 m/s, bus 6 m/s, turns 3.5/3 m/s respectively; acceleration and braking with fixed-tick elapsed time. Rear/front lane gaps (1.4 m desired), vehicle-specific stop axle position and available exit space constrain movement.
- Pedestrians use the actual crossing regions from the compiler, expanded by the pedestrian radius + 0.02 m. The turn compiler records which crossings the padded swept vehicle envelope intersects. Each tick pedestrians move first; actual crossing occupants and requests for entry block a new conflicting turn grant. Once a vehicle commits, pedestrians wait outside its reserved crossing areas; no detour oscillation while denied. Reservations stay until the vehicle actually moves beyond the connector and the rear axle has carried the rear overhang fully onto the exit lane with 0.25 m margin. No forced expiry or teleport.
- Intersection arbitration grants oldest eligible requests, allows prevalidated compatible maneuvers concurrently, rejects conflicting turn envelopes and reserves a usable downstream rear-clear position before entry. The conservative crossing reservation spans the maneuver, including approach and actual rear clearance; it is not a traffic signal. Sustained pedestrian demand can produce lengthy vehicle queues; fairness/starvation is not proven, and must be observed rather than hidden with a watchdog.
- Vehicle motion uses <=0.08 m substeps and conservative padded swept oriented footprints against spatially nearby pedestrians/vehicles. Crossing pedestrian sweeps check expanded current vehicle bodies. The pedestrian corridor geometry, swept circle checks and fixed-order single-writer ownership remain. No per-tick graph search for the fleet; turn paths/conflict metadata are built once. Current small fleet uses object records and bounded spatial queries; profile before adding larger fleet counts or lower-rate controls.
- Binary snapshot v2 appends 20-byte records (ID, rear axle x/z, heading, type, stopped bit) to the original 40-byte header + 16-byte pedestrian records; version 1 remains byte-compatible for no-fleet snapshots. Twenty vehicles add 400 bytes/keyframe (about 12 kB/s at 30 Hz, payload only). Matching-ID client interpolation uses shortest yaw delta. B records counts, turn grants/completions, yielding/wait counters and longest waits, plus visibility state in each reporting sample. Yield counters are cumulative **actor-ticks**, not unique vehicles or people.

## Local verification

36/36 automated tests passed. New regressions check pedestrian already on crossing, committed vehicle excluding entry and actual release with pedestrian resumption, compatible opposing car/bus grants vs conflicting movement, blocked exit with stop-line hold, swept rectangle overlap, deterministic 1,000-walker mixed progress, v2 snapshot/geometry batches, and token-free controls/reset-to-zero plus foreign-origin rejection. Existing explicit-token inline and worker transport tests remain. Existing pedestrian regression uses zero vehicles so its workload is preserved.

Production kernel raw local replay: seed 42, 1 km, 1,000 walkers, 16 cars + 4 buses, 60 Hz, 7,200 ticks (two simulated minutes). Clearance/identity/route/reservation verification at every 1,800 ticks and final state passed.

| Metric | Result |
|---|---:|
| Pedestrian arrivals / failed plans | 5,597 / 0 |
| Final moving / blocked walkers | 1,000 / 0 |
| Pedestrian/vehicle yield actor-ticks | 10,386 / 29,385 |
| Completed turns / rear-clear releases / grants | 81 / 81 / 84 |
| Grants while compatible turn active | 2 |
| Exit / conflict / leader wait actor-ticks | 230 / 4,449 / 1,250 |
| Collision-clearance vetoes | 0 |
| Longest vehicle / crossing-pedestrian wait | 40.92 / 6.60 s |
| Final moving / waiting vehicles | 15 / 5 |
| Raw wall time per step (approx.) | 0.701 ms |

The raw wall timing includes periodic checks on the development host, not paced Colossus or hardware-accelerated browser performance. The 41 s vehicle wait is a real result, not evidence the fairness policy is solved. Checks are sampled for the replay; swept collision vetoes are checked during motion. The Phase 1 1,800-tick default digest stays exactly `bd690988f5b7449be10eb4db07e1ac4aa0fd22aefa0d6cd2b662b1aec5326ed3`, and its final clearance check passed.

## Next review

Run the default fleet on Colossus and observe a central junction for 2–3 minutes on Thinker at normal display-sync rendering: vehicles stop behind the crossing, walkers already crossing clear first, new walkers wait for a committed movement, and both resume. Watch queues and note any starvation, visually clipped bodies or unexpected stops. Use G clearance check and send one B JSON export with the browser visible. If useful, compare with 0/0 vehicles using the same seed/size/camera and settings; no long soak required for this first review. User-facing WebGL mixed-fleet appearance is not yet verified (development Chromium binary unavailable).

No production traffic lights, parking, overtaking, lane changes, U-turns, bus stops, boarding, passengers, schedules or building assets yet. Use observations to decide whether fairness needs revision and before expanding the fleet or asset catalogue.
