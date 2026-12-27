# Experimental free outdoor walking

## Why

On Colossus, chamfered corners improved the way pedestrians resolved crowds without any behaviour change. The user subsequently observed a dense L-shaped crowd on two marked crossings with empty asphalt and grass immediately beside it (screenshot, build 0f88a3e, seed 42, 10,000 Sims, 500 cars and 50 buses, 50 shops, 64 homes). At tick 97,916 the reported rate was 52.7 Hz rather than 60, mean step 18.64 ms, 3,167 blocked Sims, 117,929 nearby collision candidates and a historical 1,510.2 s continuous stop. These are observations of that run, not a controlled timing comparison. The user wants fewer *artificial* restrictions, not guaranteed traffic flow: sidewalks and markings should be preferred routes, not invisible walls. Do not add admission caps, forced movement, resets or timeouts that manufacture arrivals.

## Controls

G → **Free outdoor walking (experimental)** → Reset simulation. This automatically enables Improved pedestrian steering/recovery (including navigation memory). Uncheck Free outdoor walking and reset, leaving recovery enabled, for the matched old controller. Default remains off; all three stages are implemented by the single optional mode. CLI/environment: `--free-walking=0|1`, `FREE_WALKING=0|1`; streets layout only.

For example:

```sh
HOST=0.0.0.0 PORT=8091 npm start -- --layout=streets --count=10000 --shops=50 --homes=64 --cars=500 --buses=50 --traffic-distribution=distributed --activities=1 --residents=1 --free-walking=1
```

## Stage 1: surfaces and physical movement

- Keep the compiled graph as the inexpensive long-distance planner and route/goal ownership. Outdoor links are preferred strips, not hard boundaries. An actor can leave a strip, negotiate real obstacles and return. At adjacent ordinary route links, actual occupancy of the next clear region can advance the graph cursor without needing the original node pocket. No skip of a required waypoint, interaction or protected portal.
- A server-only static spatial index (`walking-space.js`, 12 m buckets) references the same compiled surfaces, including chamfer triangles, parking/driveways, approaches, crosswalk areas and building footprints. Exact shape tests decide surface; grass is the default open ground. Cache the current surface in the hot array after real movement or route transfer. Existing known-clear strips have a fast path.
- **Grass is 80% of normal walking speed.** Paving (concrete sidewalk and brick verge), paved approaches/parking, marked crossings, asphalt and floors are 100%. Speed is sampled at the beginning of each fixed step. No changes to actor radius, base speed, simulation frequency or catch-up policy.
- Map bounds, static walls, outdoor building shells, lamp bases, other people and actual cars/buses remain hard clearance constraints. Sweep every accepted move, including detours. Outdoor movement cannot silently change building membership by cutting through a shell: doorway and interior route rules, furniture/claim handling, and physical threshold accounting stay protected. The small square lamp base clearance shares its radius constant with the renderer. There is no artificial grass/corner/crosswalk fence.
- This is local freedom in the existing at-grade world, not terrain elevation, indoor free-space navigation, moving vehicle parking, or new authored destination positions. Empty lot grass is open. [Medium backyards](MEDIUM_HOUSES.md#backyards) index fences, seats, tree trunks, shrub cores and planters in the same outdoor clearance layer as lamp bases. Trips to household garden targets follow the compiled private paths in both walking modes. They must traverse the rear doorway and cannot cut through the wall or take a shortcut through a neighbouring yard. The bucket query includes rotated corners out to √2 times the walking radius. The actual sweep retains the original radius.

## Stage 2: crossing and traffic awareness

**Later refinement:** [Crossing preferences and browser startup regression](CROSSING_PREFERENCES.md) supersedes the original unmarked entry policy below for marked crossings. The renderer and perception now share the precise asphalt cut, normal traffic waits precede improvisation, and physical refuge is distinguished from voluntary departures. See that document for new thresholds, B/N fields and regressions.

Marked crossings remain normal graph targets and retain existing two-way commitment/arbitration. Check physical swept overlap with the marked reservation region regardless of the pedestrian's graph anchor. A vehicle's live crossing lock bars ordinary new entry into that physical region (not the entire intersection). The [expanded obstacle recovery](OUTDOOR_OBSTACLE_RECOVERY.md) update adds one narrowly scoped cooperative egress exception for the actual road walker trapping a stopped committed vehicle; it keeps that grant held and checks other locking vehicles' remaining sweeps. Read-only scored candidate probes never request a crossing. An actual physically feasible step may request one, after checking other people.

When blocked, Sims can consider asphalt outside the markings, walk beside a queue or around a stationary car. A moving car's current body and forward projected stopping corridor constrain entry, with 0.35 s look-ahead margin plus braking distance and footprint clearance. Once already in a risk region, a walker can escape rather than be held by that predictive test; real swept-body checks and crossing commitments still apply. Rule-breaking does not disable physical safety. The same code applies to buses.

Vehicles now look forward for actual nearby pedestrians (lane projection or the compiled curved turn), regardless of what graph route the pedestrian is using. Adjust target speed and limit travel to clear stopping space. A physically occupied lane can cause queues outside crosswalks; drivers resume once clear. Existing swept microsteps and grant/exit checks remain authoritative. The predictive corridor uses current pose and speed, not a full trajectory forecast; the collision check remains the actual guarantee. V can report `pedestrian-ahead` or `unmarked-road-ahead`.

## Stage 3: personality and bounded local decisions

`free-walking.js` is a distinct optional controller plugged into the existing 24 scored decisions/tick FIFO, not a new per-Sim search every tick. Ordinary unobstructed travel attempts the normal step. If physically blocked, a fair scheduled decision scores up to 12 headings, with up to three scaled reaches, and tests at most one parallel continuation per heading. Permit backwards candidates after 0.8 s of stale progress. Cost favours paved and marked surfaces; reward net forward clearance rather than lateral/backward oscillation. Hold the selected collision-safe temporary target and possible second leg until actually reached, newly blocked or the underlying waypoint changes. Every actual step rechecks clearance. The original required target is retained. If progress remains poor, use existing bounded obstruction memory and distinct-route/optional-goal reconsideration. No teleport, forced completion, crowd cap, or policy that guarantees eventual success.

Seeded resident traits (including for anonymous test walkers) determine the following initial tuning values; traits are normalized to 0–1.

| Preference | Initial policy |
| --- | --- |
| Patience, anxiety, rebelliousness | Before new unmarked-road entry: max(0, 1.5 + 5 × patience + 5 × anxiety − 6 × rebelliousness) seconds of blocked/meaningful no-progress time. See the later crossing preference refinement: once on **unmarked road**, do not prevent escape by this preference; marked-to-unmarked has its own preference except genuine refuge. |
| Road preference cost | 1.25 + 0.9 × anxiety + 0.6 × (1 − rebelliousness) + 0.25 × patience |
| Grass preference cost | 1.25 + 0.2 × patience (physical speed is independently 80%) |
| Assertiveness | Candidate reach 1.8–2.8 m |
| Persistence, patience | Begin obstruction-memory reconsideration opportunities after 5 + 7 × persistence + 3 × patience seconds without meaningful forward progress; existing retry budget/history still applies |
| Paving, crosswalk, floor / parking | Cost 1 / 1.12 |

The lower cost of pavement favours sidewalks but is *not* a global weighted navigation mesh. The graph still plans most of the trip; the normal local policy can detour anywhere physically clear within its short search reach. The [expanded recovery tier](OUTDOOR_OBSTACLE_RECOVERY.md) widens candidate reach to 4/6/10 m only on stale progress and adds shape-aware, remembered multi-leg detours and cooperative refuge choices. Not every open route around a large obstacle will be found; bounded graph replan remains useful. Some jams may endure. Punctuality is reserved for future actual deadlines/schedules. Social/privacy/anxiety choices about entering busy venues are not implemented here. The values above are provisional and easy to tune independently of physical collision.

## Inspect and measure

B → **Free outdoor walking** shows:

- Current numbers on paving, grass, parking, marked crossings, unmarked road and floor (sum = live population).
- Current count outside the active graph strip and following a temporary detour.
- Cumulative actual strip departures, rejoins (including transfer onto the next outdoor strip), grass entries, road entries from non-road, and entries onto unmarked road (also from marked crossing).
- Detours started, reached and physically blocked. A route/waypoint change can also cancel a temporary target; these are not trip counts.
- Actual attempted steps vetoed by road preference or an approaching vehicle; counters are **not** unique Sims or pure speculative probe counts.
- Vehicle pedestrian braking-preview steps, and unmarked-road yield steps when the preview leaves less than 0.15 m space. These count vehicle-ticks, not distinct yield events; the regular traffic wait/blocker stats still apply.
- Keep comparing B arrivals, blocked count, candidates, meaningful progress/stall age, fair decision queue and optional detailed timing. Export JSON includes the new counters.

N selected Sim: current surface/speed factor, whether outside preferred strip, graph anchor, individual road patience and cost, grass cost, active temporary target, last outdoor detour decision/surface, most recent actual movement veto and its age. Last veto is historical, not necessarily still blocking the Sim. The export also includes the full preference values, no-progress age and latest detour information. Existing N navigation memory, activity/identity, and recovery diagnostics remain. G clearance/identity checks verify every actual outdoor position against the solids and surface cache in addition to ordinary actor/vehicle/claim invariants.

## Architecture and reversibility

- `walking-space.js`: static shape lookup/physical surface and lamp/shell clearance; no actor decisions.
- `free-walking.js`: personality preferences, surface cache, physical stepping gates, bounded local targets and diagnostics.
- `pedestrian-recovery.js`: shared fair scheduler, meaningful progress and existing memory; routes/activities retain ownership.
- `street-walking.js`: graph anchors and explicit indoor/doorway transitions.
- `traffic.js`: actual shared vehicle/pedestrian clearance and preview, unchanged lane/turn ownership.
- `kernel.js`: single writer; allocates three extra typed arrays only when enabled (60,000 bytes at maximum population), plus the static index and per-resident preference/last-decision records; no extra worker or always-on full-city path search.

Disable the experiment to restore the old controller, or remove the two new modules and mode-specific branches, CLI/settings/diagnostics/tests if later rejected. No change to world definition or saved map format; no new protocol message required (existing revisioned configuration, stats and read-only inspection). Use the exact same seed/config for comparison. No automatic tuning of clock pacing.

## Development verification

Targeted regression fixtures include:
- Three stationary Sims filling a marked crossing: original controller still blocked after 40 s; free controller follows an unmarked physical detour and reaches the original target in about 11.2 s with the blockers unmoved.
- A blocked sidewalk: even a cautious Sim takes a slower grass bypass and rejoins without entering the road or changing its target.
- Swept shell/lamp rejection plus real doorway entry, furniture approach and exit.
- Unmarked pedestrian physically stops traffic, an approaching vehicle rejects unsafe entry, and moving off the lane allows traffic to resume.
- Existing marked-crossing lock still respected when approach originates from an unrelated anchor.
- Deterministic mixed-city replay, invariant checks during movement, stable actor removal, inspector read-only, inline and worker reset/stats/inspection.

Full automated suite: **125/125 passed** (Node v24.24.0 in the development environment). The disabled controller reproduces the pre-change 600-tick digest exactly (`f87b48f2fd18e320ea35556218acb40605a456b6399b73865524f6691b4868f7`).

Matched raw seed 42 runs, 10,000 Sims, 500 cars, 50 buses, distributed traffic, 50 groceries, 64 homes, residents/activities/recovery enabled, 60 Hz, 600 ticks (10 simulated seconds, no warmup). Single development-host sample (AMD EPYC 9V74, Node v24), NOT a Colossus realtime benchmark.

| Measurement after 600 ticks | Recovery only | Free walking |
| --- | ---: | ---: |
| Clearance/identity valid | Yes | Yes |
| Blocked now | 1,672 | 295 |
| Cumulative blocked actor-ticks | 1,307,696 | 574,210 |
| Stalled >= 2 s (meaningful progress) | 869 | 348 |
| Pedestrian arrivals | 356 | 292 |
| Vehicle turns completed | 23 | 26 |
| Failed plans / vehicle collision stops | 0 / 0 | 0 / 0 |
| Final nearby collision candidates | 13,702 | 8,227 |
| Mean step (development machine) | 36.19 ms | 67.29 ms |
| p95 step | 65.17 ms | 100.92 ms |

Free walking: 3,592 grass entries, 517 unmarked road entries, 11,275 detours started / 6,100 reached / 2,907 blocked; 2,034 Sims on grass, 192 on unmarked road, 4,350 outside preferred strip at final tick. 683 unmarked-road vehicle yield steps. The free mode produced the identical replay digest before and after exact broad-phase shortcuts (pre-shortcut mean 75.15 ms); diagnostic candidate count can differ with probe ordering. Fewer blocked Sims but fewer completed trips in this early sample, and substantially more CPU time. Do not infer sustained throughput or capacity from the short run. The experiment remains deliberately off by default for direct comparison; see the subsequent Colossus measurements and user decision below. No need for a full soak merely to inspect these behaviours.

To reproduce either mode, set its flag to 0 or 1:

```sh
npm run bench -- --raw=1 --counts=10000 --layout=streets --shops=50 --homes=64 --cars=500 --buses=50 --activities=1 --residents=1 --traffic-distribution=distributed --pedestrian-recovery=1 --free-walking=1 --seconds=10 --warmup=0 --repeats=1 --output=free-walk.json
```

## Colossus acceptance checkpoint — 2026-12-26

[Four population benchmarks](COLOSSUS_FREE_WALKING_2026-12-26.md) with 550 vehicles passed final clearance: 1k/2.5k/5k/10k mean steps 1.81/3.62/7.16/15.90 ms and final blocked Sims 8/35/37/286. This is raw headless data with one repeat per population, not a matched Colossus legacy-mode comparison. User accepts these results and requests that we leave movement alone for now. Target roughly 1,000–2,000 residents with natural birth/death fluctuation and a few hundred cars; high stress loads remain available. Preserve the free-mode toggle, defaults, existing movement and safety policy, simulation clock, and stress limits. A subsequent concrete mutual wait (Jerry #107 and the bus) reopened the limited outdoor recovery slice by user request; see [expanded outdoor obstacle recovery](OUTDOOR_OBSTACLE_RECOVERY.md). No routine long soak required.
