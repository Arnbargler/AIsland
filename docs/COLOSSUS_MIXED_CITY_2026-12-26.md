# Colossus mixed-city acceptance — 2026-12-26

## Decision

The user reviewed the post-navigation-memory and glazing results and is
pleased with the simulation and traffic. Accept the current mobility and
traffic slice provisionally; proceed to **discuss** identities, households,
work and autonomous resident behaviour. The user explicitly wants conflicts
to arise and resolve naturally, even if that takes time. Do not optimize for
zero blocked actors, zero waits or perfectly efficient decisions. Physical
clearance, identity, valid ownership and genuine progress remain hard
requirements; occasional congestion and poor decisions are valid outcomes.

No forced relocation, arbitrary congestion/admission caps, fake completed
actions, forced route clearing or timeouts that discard an essential
destination. Discretionary goals may be deliberately reconsidered using
local observations and personal memory. Later personality traits can
influence yielding, persistence, patience and comfort around crowds.
Retain the G recovery experiment option, B counters and N/V inspection.
No new mandatory hour-long soak for routine changes.

## Evidence and conditions

User-supplied read-only exports, Node 22.22.1, Colossus Ryzen AI 9 HX PRO 370,
worker mode, 1,000 walkers, 1 km square, seed 42, 60 Hz simulation / 30 Hz
publication, distributed traffic. Daytime, antialiasing/interpolation enabled,
display-synced rendering, roofs hidden, one connected LAN client in B windows.

- Navigation-memory commit `fb16ebf`, revision 2, N overview
  `aisland-sim-overview-1798286815042.json`: 50 shops, 47 homes,
  500 cars / 50 buses, recovery and activities on. Tick 68,889 (~19m08s);
  1,308 visits, 1,227 departures, 50 clerks, 131 participants, 4,976 browse
  actions, 555 wanders, 990 chat starts (736 clerk / 254 shopper), 6,217
  completed activities, zero activity plan failures. No B counters in this
  export; not comparable to a measured recovery-off run.
- Glazing commit `1497baf`, revision 2, B export
  `aisland-profile-1798287678142.json`: 50 shops / 64 homes,
  500 cars / 100 buses, recovery and activities **off**. Tick 25,122
  (~6m59s); 49 visible one-second samples from 12:20:29–12:21:17 UTC.
- Same code commit, revision 3, recovery and live shop activities **on**,
  otherwise same generation/fleet and graphics options. B export
  `aisland-profile-1798288792495.json` tick 61,644 (~17m07s);
  60 visible rolling samples from 12:38:52–12:39:51 UTC. V export
  `aisland-traffic-1798288801334.json` tick 62,192 (~17m17s);
  N export `aisland-sim-overview-1798288815481.json` tick 63,062
  (~17m31s). These are successive observations of one revision, not exactly
  simultaneous counters. Only aggregate figures are committed; no raw
  profile logs or host credentials.

## Measured performance

Arithmetic means of the exported rolling window statistics (not pooled
percentiles). Tick counters are from each final top-level B server record.
The two modes have different trajectories, runtimes and camera positions;
this is an observational comparison, **not** a controlled isolated A/B
overhead measurement.

| Metric | Rev 2 off (49 windows) | Rev 3 on (60 windows) |
|---|---:|---:|
| Actual simulation Hz | 60.035 | 60.030 |
| Mean step ms | 4.212 | 4.255 |
| Mean of window p95 step ms | 4.400 | 4.510 |
| Max observed step in rolling windows ms | 5.584 | 5.960 |
| Final top-level worst step ms | 4.373 | 6.094 |
| Mean step duty (%) | 25.285 | 25.545 |
| Mean client FPS | 60.024 | 60.075 |
| Mean received Hz | 30.012 | 30.038 |
| Final process RSS (MiB) | 162.44 | 167.18 |
| Mean currently blocked walkers | 16.37 | 17.40 |
| Late ticks / catch-up ticks in windows | 0 / 0 | 0 / 0 |
| Owner publication skips / transport skips / client gaps | 0 / 0 / 0 | 0 / 0 / 0 |
| Cumulative destination arrivals | 22,231 | 49,373 |
| Cumulative failed movement plans | 0 | 0 |
| Max recorded stopped seconds | 8.283 | 8.283 |

At 60 Hz a step has 16.667 ms budget. The observed step duty is about one
quarter of the owner budget, not a claim that 75% of total CPU cores are
unused or that 4x the population is guaranteed. Camera-visible scene reports
~677k triangles and 174 draw calls at the last sample. No uncapped GPU
throughput, controlled concurrent LLM load or whole-run performance history
in these exports. No new G clearance digest supplied for these particular
runs; previous clearance reports and automated tests remain separate evidence.

## Recovery and traffic, revision 3

B final counters after ~17m07s: 49,682 decisions, 60,052 steers, 215 yields,
155 physical retreats started / 155 completed / 0 aborted; 212 clearance
checks/observations, 195 narrow-passage findings. 50 memory-aware route
attempts, 0 alternate routes installed, 50 unavailable, 0 deferred;
**50 optional destinations reconsidered**. This shows the intended fallback
when no distinct route can be found, not successful alternative-route
installation in this run. The separate sidewalk regression already exercises
the alternate-route success path. 3 current remembered obstructions and 3
remembered destinations across 3 Sims. Max recorded no meaningful progress
18.867 s. Final 27 tracked, 0 stalled per controller definition, longest
current no-progress age 0.35 s; rolling-window stalled count 0–2
(mean 0.77). 13 currently blocked at last B record; blocked and stalled
are different counters. No artificial occupancy changes were introduced.

Traffic: 10,293 completed turns, 10,291 crossings cleared, 0 collision
stops reported at last B record, mean ~248 moving / ~352 waiting over B
samples. Historical max vehicle wait 253.8 s, pedestrian wait 8.283 s.
At V observation 348 waiting, largest current wait 100.65 s (conflict;
peak reason pedestrian). Of 20 longest-current-wait entries, 12 leader,
6 pedestrian, 2 conflict. The historical 253.8 s peak-wait car was moving
at V observation (3.04 m/s, zero current wait), evidence of that queue's
resolution. No selected vehicle/blocker chain in V export; cannot conclude
every queue or dependency cycle resolves, or infer the entire fleet's
wait distribution from the capped list. Do not eliminate natural traffic jams.

## Activities, housing and windows

N latest: 1,212 visits, 1,113 departures, 99 outstanding customer visits,
50 working clerks, 149 total participants (46 traveling, 103 stationary),
4,627 browse actions, 497 wanders, 937 chat starts (676 clerk / 261 shopper),
5,747 completed activities and zero activity plan failures. At B sample
1,183 visits / 1,087 departures, 146 participants. These are provisional
shop test actors, not permanent employees or households.

114 furnished buildings: 50 shops, 64 homes, 128 bed slots, 164 parking
spaces, 1,054 furniture and 1,040 use positions. B final total 143 indoors
(includes 2 in homes); 1,523 physical entries / 1,380 exits,
289 home entries / 287 exits. These remain transient experimental visits,
not housing assignments.

676 glazed windows: off run 199 closed / 146 Sim changes; on run 207
closed / 240 Sim changes, no player changes in either export. This validates
the live provisional Sim operation counter, not the visual rendering or
manual-click experience (no separate visual acceptance or player-click
evidence supplied). See [window design](WINDOWS_AND_CURTAINS.md).
The preceding implementation suite passed 86/86 on the development host.

## Follow-up

Keep this reproducible mixed-city configuration for later regressions.

```sh
HOST=0.0.0.0 PORT=8091 npm start -- --layout=streets --shops=50 --homes=64 --cars=500 --buses=100 --traffic-distribution=distributed --pedestrian-recovery=1 --activities=1
```

Retain natural queues, revisit traffic fairness only with evidence of a
persistent unintended failure. New resident design to discuss:
[resident architecture proposal](RESIDENT_ARCHITECTURE.md). No new
runtime functionality authorized in this documentation milestone.
