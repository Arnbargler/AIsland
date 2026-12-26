# Marked crossing preferences and browser boot repair (2026-12-26)

## Observation before changes

The user reported frequent walkers outside marked crosswalk lines and ahead of vehicles despite satisfactory collision avoidance. They asked us to improve route preferences and diagnostics, **not** alter collision avoidance. Keep realistic conflicts and natural resolution; do not force completion or turn paint into an invisible wall.

Colossus exports on commit `4c907bc` (seed 42, 1 km, previous curved grid, 1,000 residents, 500 cars, 50 buses, 500 homes, 100 shops, 60/30 Hz, distributed/free walking):

- 60 sampled windows: mean 29.6 residents on unmarked road and 34.9 on marked crossings; approximately 7.38 unmarked entries/s over those windows. That last measure is entry events, not unique people, deliberate jaywalks or collisions.
- At tick 94,887: 11,927 cumulative unmarked entries, 58,182 arrivals, zero failed plans, a 5.50 ms mean step and 59.95 Hz in the final window.
- Selected Richard Scott (#683) had rebelliousness 19, patience 9, anxiety 16, persistence 98. Old road preference wait 1.61 s. His last detour at tick 92,161 targeted (229.80057797662548, -225.7062657012177), reported paving. It lies on the visible asphalt cut at legacy junction n-6-2. His crossing-reserved veto was recorded at the same tick. Some apparently rule-breaking steps were thus actually perceived as pavement, and others were traffic avoidance, not evidence of a rebellious disposition.

These uploads predate the irregular road layout and cannot establish a measured improvement after the new change.

## Five changes

1. **One source for actual road corner shapes.** `shared/junctions.js:roadCornerChamfers` returns the exact planar triangles for the 2 m legacy road-facing chamfer. Both the relief compiler and `WalkingSpace` use them. A triangle formerly classified as paving is now unmarked asphalt unless it is also a real marked crossing. The per-link safe-pavement shortcut is retained everywhere except the indexed overlapping corner cuts. The traffic controller's existing cheap non-road bypass now uses the same predicate. Generic/skewed junction geometry is already planar; no additional corner cut there. No road layout, markings, walk strip, routes, lane shape, ramp height, or rendered geometry changes.
2. **Normal wait before improvising.** A same-tick real direct-step denial by a crossing reservation, or an approaching vehicle at a marked crossing, while the person is off the carriageway, starts a wait. Retry the cheap direct step each tick, but don't submit a scored detour request during that wait. On clearance, simply continue. Once the continuous wait exceeds that person's preference, resume the existing fair scheduler and bounded recovery. A passing crowd, wall, or old veto isn't a qualifying traffic wait. Neither a person already on the roadway nor someone cooperatively evacuating a reserved area is made to wait by this policy. No crosswalk reservation timeout.
3. **Separate marked departure from physical escape.** Previously being in either road class allowed entry anywhere in the road. Now entering unmarked asphalt from a marked crossing is a preference decision, just like entering from paving; marked entry/exit remains unrestricted by this preference. Already unmarked pedestrians may get out; genuine vehicle-refuge plans or an admitted cooperative escape retain preference-free egress from the marked area. Physical/traffic gates still validate every step.
4. **Make stripes comparatively cheaper.** Give unmarked road a further cost and blocked/no-progress threshold when anchored to or leaving a marked crossing. Sample along speculative detour legs rather than judging just the end point (at most 0.65 m between samples, minimum two); actual short steps retain midpoint/end tests. A selected, already approved leg retains its road preference approval until reached, blocked or cancelled; small amounts of progress do not revoke the preference part mid-leg. This is not a grant or a collision exemption. A normal direct step wholly inside its compiled guide (for example a corner or crossing-mouth transition over actual asphalt) is not a discretionary departure and does not incur the delay. It still undergoes actual traffic clearance, including any crossing reservation. The unchanged required destination and graph remain authoritative.
5. **Explain unmarked entries.** B and N now expose waits, entry sources, inferred initiating obstruction/decision, and each resident's thresholds. Actual movement transitions, never scored probes, count as entries.

## Tuning and architecture

Traits are normalized to 0–1; the provisional values are in `walkingPreferences` in `src/server/free-walking.js`.

| Preference | Seconds or relative cost |
| --- | --- |
| Ordinary unmarked entry | max(0, 1.5 + 5 × patience + 5 × anxiety − 6 × rebelliousness) seconds, unchanged |
| Normal crossing wait | max(0.8, 2 + 6 × patience + 3 × anxiety − 3 × rebelliousness) seconds of continuous actual traffic denial |
| Marked departure threshold | max(ordinary unmarked entry threshold, 0.75 + 2.5 × (1 − rebelliousness) + 2 × patience + anxiety) seconds of blocked/meaningful no-progress |
| Added unmarked cost in marked context | 0.6 + 1.2 × (1 − rebelliousness) + 0.4 × anxiety, added to existing road cost |

Richard's values are now 2.45 s normal crossing wait, 3.12 s marked departure threshold, plus 1.64 relative road cost at crossings. This is not a probability of jaywalking; he can still choose a physically valid alternative when appropriate. The ranges are initial design choices, not calibrated human-behaviour measurements.

`pedestrian-recovery.js` calls the normal wait gate before retrieving/queuing scored recovery; route changes end it. `free-walking.js` owns preference and diagnostic state. `outdoor-recovery.js` passes the genuine yielding-vehicle intent into existing read-only probes and records accepted legs. Existing route graph, 24 scores/tick fair budget, 4/6/10 m expanded search limits, vehicle refuge negotiation, existing physical collision sweeps, person radius, speed, vehicle stopping preview, lock ownership, bounds and building portals are preserved. No new per-person global planning, worker, map schema or additional textures. New counters and at most a few small records per encountered resident; records are removed with resident IDs. The optional-free mode remains reversible via G or `--free-walking=0`. Strict mode does not use these changes.

Costs are local preference weights, not a global route planner or strict obligation to use stripes. A valid desire line can still leave a marking; prolonging congestion, pedestrians crossing away from markings, and yielding cars are valid outcomes. Do not interpret any one unmarked entry as a traffic offence. If live stats show a new crowd issue, adjust these formulas or remove the preference gates without rewiring collisions. No automatic tuning, forced moves or watchdogs.

## B and N

B > Free outdoor walking:
- Current normal crossing-wait count, cumulative starts/resumed/reconsidered (threshold expired), normal wait **steps** (person-ticks, not seconds or unique residents).
- Actual unmarked entries split into marked-to-unmarked and off-road-to-unmarked. Road preference step vetoes include the marked-departure subset.
- Unmarked entry reasons: crossing, traffic reservation/approach, person, vehicle body, static obstruction, road-preference detour, genuine vehicle refuge, shared corner route, normal guide transition, other. These describe the last direct veto and selected temporary plan, or the direct entry geometry. They are mutually exclusive labels for actual transitions, not independent proof of motive or safety. An ongoing detour can enter unmarked road more than once.
- Existing grass, current surface, blocked/arrivals, traffic brake/yield and expanded recovery measures remain.

N selected Sim: the individual wait thresholds and extra road cost, active normal wait (elapsed, limit, blocker, anchor), last completed/reconsidered wait, last actual unmarked-road entry (source surface, initiating reason and blocker if known, tick, route anchor, coordinates). Existing movement veto/age and expanded plans remain. A wait begins without needing a recovery state; current wait data is the authoritative indicator. Last entries and vetoes are historical; they are not current intent. Exports contain the same read-only information.

## Browser startup regression

The preceding irregular-streets commit `b2bf5bc` added `shared/junctions.js` as a transitive ES import but did not add its public HTTP route to the server allowlist. HTML and CSS could still appear while the JavaScript module graph received a 404 and never opened the WebSocket. This is a client boot failure, not evidence that the worker's city generator failed. The explicit `/shared/junctions.js` entry fixes this without exposing the server source directory.

`test/browser-modules.test.js` crawls actual HTTP responses from the HTML entrypoint and import map through all static import/re-export dependencies, including Three.js, and checks status/MIME. It failed on the missing junctions route before the fix, then passed. This complements the full-city worker delivery/reset/reconnect regression. Chromium was unavailable in the local execution environment (launcher installed but executable missing), so this does not claim a real WebGL render or FPS check. On Colossus pull and restart; hard refresh the client if necessary.

## Verification

- Full automated suite: **182/182 passed** (Node 24.24.0).
- Exact Richard #683 exported detour point now agrees with rendered asphalt; all legacy corner centers sampled, and old cheap pavement bypass excluded at overlapped links.
- Direct marked-to-unmarked permission requires threshold or actual refuge; from unmarked road egress is still allowed, and chosen approved preference persists for a leg. Cost prefers stripes. Probes do not count entries.
- A real committed vehicle reservation causes the cautious test walker to wait without scoring detours or entering unmarked asphalt, then resume the marked route once it clears. The ordinary unmarked mouth transition remains permitted and is not counted as discretionary detouring.
- Existing blocked-crosswalk detour still reaches the exact original target. Grass bypass, wall/door and lamp clearance, approaching vehicle stopping, unrelated-anchor reservation, deterministic mixed replay/read-only inspection, and Jerry/Michelle bus regressions pass.
- Default irregular city worker reset/large-world delivery/reconnect test passes, with 600 buildings, 1,000 residents and 550 vehicles. Independent bare-start service smoke obtained actual HTTP junction module (200), first world and binary WebSocket frame with all those entities, then passed server clearance.
- Real Colossus visual/behaviour check pending. No extended soak.

### Matched 60-second raw replay

Same curved-grid preset as exports, seed 42, 3,600 simulated ticks in the development environment. Compare exact parent `b2bf5bc` and final policy. Sample surfaces each simulated second. Single short early-city replay; not a Colossus performance benchmark or steady-state traffic result. Concurrent development workloads make raw step timing unsuitable for a precise speed claim.

| Measure | Parent | Final |
| --- | ---: | ---: |
| Mean simultaneous unmarked road occupancy | 34.07 | 22.17 |
| Mean simultaneous marked crossing occupancy | 36.45 | 55.62 |
| Cumulative unmarked entries (classification changed) | 427 | 1,063 |
| Vehicle pedestrian braking steps | 9,494 | 3,173 |
| Unmarked-road yield steps | 5,932 | 1,893 |
| Vehicle turns completed | 674 | 617 |
| Longest vehicle wait (s) | 47.45 | 56.30 |
| Arrivals / failed plans | 18 / 0 | 21 / 0 |
| Blocked Sims at final tick | 10 | 16 |
| Expanded searches / blocked plans | 291 / 82 | 198 / 65 |
| Raw mean step (ms; uncontrolled host load) | 13.55 | 12.45 |
| Collision stops | 0 | 0 |
| Final clearance | Pass | Pass |

New unmarked entry reasons: 846 corner routes, 29 traffic detours, 12 person detours, 6 vehicle body detours, 170 other (no positively identified initiating detour in this sample). The 846 corner routes are now recognized as asphalt; their entries were not equivalently counted before. Lower instantaneous asphalt occupancy and braking are more useful comparisons than raw entry count. 504 marked-to-unmarked and 559 off-road-to-unmarked transitions. 168 normal waits started, 113 resumed directly, 47 reached the reconsideration threshold; the remaining starts may be ongoing or ended for another reason. 8 were actively waiting at end.

An intermediate attempt treated even the direct guide's asphalt transitions as discretionary. It generated 134,390 marked departure vetoes and only 513 turns, so this was corrected before publishing: normal guided motion within the existing clear region bypasses the **preference** delay, but never actual safety. The final version had 18,561 marked departure vetoes and 617 turns. The final reduction in vehicle turns (~8.5%) and longer largest wait compared with the parent are a real trade-off of this short sample; let live observation determine whether preference tuning is worthwhile. No automated behaviour guarantees or tuning.
