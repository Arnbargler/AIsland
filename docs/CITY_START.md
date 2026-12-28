# Default city startup (2026-12-26)

User asked to stop requiring the long startup command after the accidentally omitted resident flag hid the N inspector, and to increase the normal city to 500 homes and 100 shops. From the Colossus repository:

```sh
git pull --ff-only
npm start
```

Open `http://colossus.local:8091/` on the trusted LAN. The bare CLI starts this configuration, sourced from `CITY_START` plus the existing base simulation values in `src/server/index.js`:

| Setting | Default |
| --- | --- |
| Layout / map | Streets, 1,000 x 1,000 m, seed 42; irregular streets and curved-road district on |
| Residents | 1,000; names, personalities, home and job assignments enabled |
| Homes | 350 [small](PHASE3_HOMES.md) + 150 [medium](MEDIUM_HOUSES.md), 1,801 bed spaces on seed 42 |
| [Shops](SMALL_SHOPS.md) | 90 small + 10 medium (Maple Table, Burger World and Fuel Box) |
| Test cars / buses | 500 / 50 |
| Traffic distribution | Distributed |
| Live shop activities | On |
| Needs and domestic activities | On |
| World clock | 1955-01-01 07:00, 24× (one game day per hour) |
| [Daylight](DAYLIGHT.md) | 04:00–22:00 including one game hour each of sunrise and sunset |
| Free outdoor walking / improved pedestrian recovery | On / implied on |
| Simulation / publication | 60 Hz / 30 Hz |
| Server | Worker, 0.0.0.0:8091 |

This is a **trusted-LAN-only** launch preset, by user request. The previous explicit HOST binding is now implicit for this preset so remote LAN browsers still work. Do not port forward this service or expose it to public/untrusted networks. To bind only on the machine, use `HOST=127.0.0.1 npm start` or `npm start -- --host=127.0.0.1`. The optional `AISLAND_HOST_TOKEN` still gates host controls; it does not make this an Internet service.

## Overrides and reproducible experiments

G → Angled junction, Dead end or Curved street focuses the new geometry. G → Irregular street layout or `--irregular-roads=0` restores the preceding curved grid. Disable both Irregular street layout and Curved-road district (CLI: `--irregular-roads=0 --curved-roads=0`) for the original straight full city. See [irregular streets](IRREGULAR_STREETS.md) and [curved streets and rotated lots](CURVED_STREETS.md).

G server settings can change building counts, population, traffic and features and reset the city. Combined home limit is 500, small shop limit 100, medium shop limit 50, each subject to actual compatible lot supply; invalid/unspawnable maps fail with the validation error and do not replace the live world. They are test counts, not a guarantee that every map size/seed can fit all 600 buildings or run at target frame/tick rates. The sliders and numeric fields in **Buildings on reset** apply together with Reset simulation.

With no explicit layout, individual flags or environment values override the city preset (CLI first), e.g. `npm start -- --homes=100 --shops=20 --cars=100`. Specifying either house count replaces the preset mix. For example, `--homes=4 --medium-homes=4` shows all eight designs on seed 42. Specifying either shop count replaces the preset mix. Use `--shops=4 --medium-shops=2` for all six designs. Setting both counts to zero implicitly disables default live shop activities; explicitly requesting those activities with zero shops still rejects.

**Explicit layouts opt out of the full-city preset**, keeping historical small fixtures and their command-line meanings:

```sh
# Original primitive Phase 1 testbed, loopback by default
npm start -- --layout=primitive

# Original empty-street testbed (16 cars, 4 buses, no homes or shops)
HOST=0.0.0.0 npm start -- --layout=streets

# Mixed residential and small shop test fixture
HOST=0.0.0.0 npm start -- --layout=streets --homes=64 --shops=50 --residents=1 --activities=1 --free-walking=1 --cars=500 --buses=50 --traffic-distribution=distributed
```

Use `--life=0` to compare the previous full-city movement workload, or `--clock-rate=12` for a slower civil day. G can change clock speed and daylight live. Domestic activities are a reset-time experiment. See [resident life](RESIDENT_LIFE.md).

Low-level `Kernel`, `createService()`, `generateWorld()` and `npm run bench` defaults remain the original testbed. Historical automated fixtures and benchmark settings are unchanged; no surprise workload change to raw/paced comparisons. The new preset affects normal CLI startup only.

## Scaling the existing infrastructure

- The larger one-time world compile previously tested every physical wall against every pedestrian link (including distant lots). That quadratic cold validation was becoming expensive. `validateBuildingCorridors` in the shared street compiler now indexes the *same* centre-safe corridor boxes and corner pockets in 16 m cells. Expanded-wall cells select candidates; the identical inclusive radius/tolerance overlap check remains authoritative. All nearby candidates are checked, including pockets on cell borders and across lot boundaries. Interaction positions are validated against the exact interior links of their own building via a compile-only lookup. No tick-time index or behaviour change.
- The full world definition plus initial curtain state was about 646 kB, larger than the ordinary 256 KiB socket queue budget. The service permits one in-flight world message per client (bounded by 4 MiB), separately from the ordinary queue. Critical curtain/control events retain their ordering and original extra queue budget; transient stats and pose publication wait until the world transfer is handed to the socket. A slow client that already has a pending world when a new one is sent reconnects rather than accumulating world revisions. Original four-unacknowledged-pose bound and rate/origin validation remain. Reset command deadline is now 90 s instead of 15 s to allow large compile/spawn work on slower hosts, without changing the tick scheduler or accepting parallel resets.

## Historical verification before the small-house redesign

The results below use the previous two-bed homes with a driveway. The current seed-42 default has 84 shop parking spaces and 150 residential spaces.

For the requested seed-42 1 km configuration:

| Verified/estimated item | Result |
| --- | ---: |
| Available generated lots | 1,019 |
| Occupied building lots | 600 |
| Housed residents / bed positions | 1,000 / 1,000 |
| Employed residents / job positions | 100 / 100 |
| Furniture objects / interaction positions | 6,200 / 5,800 |
| Parking positions | 700 |
| Pedestrian links | 8,950 |
| Serialized world message (initial) | 646,077 bytes |
| Full kernel construction, before / after compile index | ~23.6 / 6.1 s |
| 300-tick raw mean step (after, dev host) | 10.41 ms |
| Clearance after construction and 300 ticks | Pass |
| Headless building/furniture/window triangles, before frustum culling | 1,282,600 |
| Headless regional meshes / instance batches | 444 |
| Raw geometry/attribute/index buffers | 87.79 MiB |

The raw smoke is five simulated seconds, not a sustained-rate or LAN performance guarantee. Construction timings are individual development-host samples. Render counts are from building viewer construction only (not roads, cars, Sims, actual GPU memory or issued draw calls); home texture atlases are still shared. User to inspect actual rendering and B stats on Thinker. No prolonged soak required just to enable the new preset.

All 135 automated tests passed (49 targeted), including exact radius/pocket boundary overlap, CLI defaults/override/limits, full-size worker reset, large world delivered before the first keyframe, actual named 1,000-resident roster, clearance and reconnect. See `test/city-start.test.js`. Old layout tests retain their original workloads. A bare `npm start` was also launched on the development host and its /health response confirmed the full 600-building config, worker mode and 0.0.0.0:8091 binding.
