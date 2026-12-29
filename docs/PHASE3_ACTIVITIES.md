# Phase 3C — live shop activities (optional test slice)

2026-12-25: user rejected a prescribed browse → checkout → purchase → exit itinerary. A Sim instead discovers opportunities at an accessible venue, chooses one, reaches its interaction position physically, and makes another choice on completion. May browse, look around, return to another object, chat with the clerk or another shopper, or leave without buying anything. User approved implementation and N inspector.

## Run on Colossus

```sh
cd ~/AIsland
git pull
HOST=0.0.0.0 PORT=8091 npm start -- --layout=streets --shops=6 --activities=1
```

Existing simulation: G → test shops (e.g. 6) → **Live shop activities (experimental)** → reset. **N** opens Sim inspector: sample of up to 32 active participants, click a Sim in the world while N is open or enter any current Sim ID, center on selected Sim (hides roofs for building-associated selections), see activities, destinations, object/slot, conversation partner, four traits, remaining simulation time, blocked time, ten recent decisions and optional JSON export. Selection ring is local visual-only geometry and only drawn when selected. G Shop interior hides roofs. **B** includes activity counts, active/idle controllers, claims, pending timers and plan failures. No new continuous per-Sim publication or LLM calls. Read-only inspector uses same shared per-client rate limit/one in-flight owner request as V (at most two requests/s from UI, server 450 ms minimum); no polling when panel/browser hidden. World revision checked, all inspection state cleared on reset/reconnect. Existing benchmark behavior remains opt-in off (`--activities=0` or omitted).

## Ownership and behavior

- `Activities` lives only in the authoritative kernel, uses stable Sim and authored slot IDs (not dense storage slots), and compiles per-building indoor use positions, walk-link hints, non-stop wander destinations from existing wide interior links, neighboring sidewalk visit opportunities and real sidewalk exit targets once per world. It consumes the existing compiler products; no renderer dependence, per-shop controller class, extra physics or teleport. New actions are roles/capabilities of interaction slots.
- A test venue recruits one existing nearby walker for its worker slot and up to four for independent initial visits. No extra spawned residents. Workers use the actual route, remain standing at their reserved worker position for this test, and can chat across the counter. On subsequent ordinary trip arrivals, neighboring sidewalks offer probabilistic visits when the shop has fewer than four recruited visitors; walkers naturally ending indoors may independently choose activities too. This is a recruitment preference, not a hard doorway-capacity rule. Initial visit count includes clerks; activity visit-start counter includes approaching shoppers, while doorway counters measure physical crossings. Clerks do not yet have shifts or replacements after removal. A visitor first walks through the entrance and then chooses a local activity. With resident life enabled, hunger can prompt a [restaurant trip](RESIDENT_LIFE.md#choosing-a-place-to-eat).
- An anonymous shopper has four deterministic traits scored from 0 to 100. Curiosity, sociability, chattiness and restlessness influence indoor choices. Those choices draw from the seeded activity random state. Available browse, wander, clerk-chat and leave choices have weighted probabilities, with the last three destinations downweighted and exit preference growing gradually after more activities. No fixed visit duration, purchase step or scripted sequence. Named residents also use patience to weigh a busy entrance and frugality when choosing between cooking and dining out. No money changes hands.
- Visitors reserve exclusive use positions inside the venue after finding a route. Other Sims cannot claim the same or physically overlapping anchors. Check actual clearance before taking a released slot, including departing/idle Sims. The actor moves through the normal graph/swept collision pipeline; no occupancy timeout or forced reposition. Completion, cancellation, removal and world reset release the claim. Physically backing out of the venue cancels a trip to a dining seat. Ordinary crowd blockage remains observable; fairness under oversized crowds is not yet guaranteed.
- At actual browse arrival, face the furnishing, schedule a bounded simulated-time dwell (roughly 4–17 s), and stop running the walking controller. Nearby sociable shoppers already occupying browse positions may exchange a short scripted greeting when within 3 m and line-of-sight clear; they keep their respective claims and face each other. A shopper may select a free customer position when a clerk is available, and begin a timed greeting when actually there, or choose again if the clerk is no longer available. No social encounters on streets. No LLM, money, inventory, checkout purchase or persistent relationship system. Conversations use a few original scripted lines in inspector history; capsules are still yaw-symmetric and no speech bubbles/character animation yet.
- Sparse per-deadline tick buckets provide completion events without polling everyone. Idle actors stay in the dense pose arrays/grid and all verification/transport; per-tick loop still performs the cheap active check/previous pose copy, but skips steering and collision attempts for them. No independent mutating threads. Explicit target/removal interrupts paired conversations and wakes remaining shopper at the next tick; worker resumes its standing position. Each encountered actor has at most ten history records, three recent destinations and one deadline. With resident life enabled, Life owns the needs and meal decisions.
- Digest includes activity random state, claims, reciprocal partners, visit membership, timers, history and counters in the enabled mode. G verification includes ownership, conflicting anchors, timer consistency, location and idle state, in addition to existing physical invariant checks. Inspection takes bounded snapshots without affecting state. No pose-wire change or new dependency.

## Development measurements

Same seed 42, 1 km, 1,000 walkers, 16 cars + 4 buses, six furnished shops, 18,000 ticks (300 simulated seconds), raw unpaced development-host runs (Node 24.24.0, AMD EPYC 9V74). One run per condition: intentionally different behavior/traffic trajectories, not exact instruction-level overhead or Colossus performance.

| Metric | Original visits | Live activities |
|---|---:|---:|
| Mean tick (ms) | 0.464 | 0.478 |
| p95 tick (ms) | 0.607 | 0.631 |
| p99 tick (ms) | 0.889 | 0.869 |
| Valid final clearance/identity | yes | yes |
| Arrivals / failed movement plans | 14,773 / 0 | 14,562 / 0 |
| Door entries / exits | 31 / 30 | 56 / 42 |
| Completed vehicle turns / collision vetoes | 209 / 0 | 217 / 0 |
| Longest pedestrian movement block (s) | 8.12 | 6.33 |
| Activity decisions | — | 261 |
| Visit starts / completed departures | — | 48 / 42 |
| Browse starts / wander destinations reached | — | 180 / 9 |
| Conversations started (clerk / shopper) | — | 29 / 10 |
| Stationary actors / clerks at final tick | — | 11 / 6 |
| Activity plan failures | — | 0 |

The enabled raw mean was about 3% higher in this single comparison (descriptive only, not causal overhead). Six-shop 18,000-tick intermediate verification also passed every 600 ticks. 64-shop raw stress, same 1,000 + 20 actors, 7,200 ticks: 320 initial assignments, 621 activity decisions, 342 browsing, 36 wander arrivals, 49 clerk/23 shopper conversations, 44 visit departures, 43 clerks at counters (21 still approaching), 112 stationary, 171 traveling on activity routes; final clearance passed, zero failed plans/collision vetoes; mean 0.465 ms, p95 0.659 ms, p99 0.933 ms. Not evidence of infinite portal fairness or full clerk arrival capacity by 120 s.

**58/58 automated tests passed** on development host (10.63 s). Legacy no-shop digests remain exact: 1,800 primitive ticks `bd690988…`, 7,200 mixed-street ticks `9a60c3d6…`. Original suites unchanged plus enabled config/CLI, actual mixed browsing/chat/departure, deterministic replay, read-only inspection, removal/release, interrupted paired conversation wake-up and occupied position check, inline and worker revision/rate/reset behavior, N panel logic. No browser WebGL visual verification on development host. Confirm live movement and conversations via N, try the shop interior view, run G clearance and send a short B JSON export after a few minutes of normal play. Do not require an hour-long soak.

Reproduce the raw A/B on Colossus if wanted (each is 300 simulated seconds, not five real minutes of waiting):

```sh
for a in 0 1; do npm run bench -- --counts=1000 --layout=streets --shops=6 --cars=16 --buses=4 --activities=$a --raw=1 --seconds=300 --warmup=0 --repeats=1 --output=activities-$a.json; done
```


## Colossus LAN result — 2026-12-25

User reports Sims walked around and talked to clerks and possibly other shoppers; visits looked reasonably natural. User's live G check: **Clearance/identity check passed** (digest prefix `45ecda199f32`; precise check tick not supplied). The associated B export was from build `eea8a77`, worker mode, Node 22.22.1, revision 2, seed 42, 1 km, **1,000 Sims, 500 cars, 100 buses, 50 shops**, 60 Hz physics/30 Hz publication, daytime, roofs hidden, antialiasing/interpolation enabled, display-sync. This is a much larger traffic/venue workload than the six-shop local comparison, not a like-for-like A/B.

Final server tick 31,237 (520.62 simulated seconds, ~8m41s); 60 rolling client windows, all marked visible, with 59 distinct server windows (one repeated tick; 3,571 reported physics step samples). Browser windows span 59 seconds; the final top-level server sample is a separate newer report. Timing below uses deduplicated server windows only, and all 60 client windows. The export cannot establish uninterrupted performance across the full preceding run.

| Metric | Observed |
|---|---:|
| Mean kernel step (sample-weighted) | 3.152 ms |
| Average of window p95 / p99 | 3.294 / 3.424 ms |
| Worst reported step | 4.237 ms |
| Mean step duty | 18.93% |
| Effective kernel / average browser receive rate | 60.04 / 30.01 Hz |
| Average browser display-sync FPS (range) | 60.02 (59.85–60.19) |
| Late ticks / catch-up / owner skips | 0 / 0 / 0 |
| Client sequence gaps / transport skips | 0 / 0 |
| Mean received bytes/s | 841,525 (~822 KiB/s) |
| Mean estimated pose age | 5.56 ms |
| Final server RSS | ~151 MiB |
| Geometry in recorded camera views | 550,076 triangles, 58–59 draw calls, 2 textures |

Cumulative final counters:

| Metric | Observed |
|---|---:|
| Shop visits started / departures reached | 508 / 436 |
| Actual doorway entries / exits / inside | 574 / 442 / 132 |
| Activity decisions / completed | 2,811 / 2,303 |
| Browse starts / wander arrivals | 1,869 / 202 |
| Clerk / shopper conversation starts | 278 / 96 |
| Activity / movement plan failures | 0 / 0 |
| Final participants: traveling / stationary | 26 / 96 |
| Final clerks at work / browsing / chatting Sims | 50 / 34 / 22 |
| Claims / pending activity deadlines | 115 / 45 |
| Movement arrivals / longest blocked movement | 24,089 / 8.13 s |
| Vehicle completed turns / collision vetoes | 2,398 / 0 |
| Longest vehicle wait | 327.35 s |

All 50 clerks were working in every distinct server window; stationary participants ranged 88–109 (mean 96.03), all physically solid but skipping steering. Conversations between shoppers are confirmed by the counters. The first recorded cumulative sample at tick 27,667 vs final tick 31,237 shows +331 decisions, +223 browse starts, +26 wander arrivals, +51 conversation starts (42 clerk, 9 shopper), +48 visit departures; activity was ongoing rather than just an initial recruitment effect. 600 vehicles produced genuine queues (final 96 moving, 503 waiting; movement/wait classifications can leave a transient unclassified vehicle). The previous user accepted saturated-traffic queues; do not introduce masking or watchdog resets. This is an observed mixed-load sample, not a guarantee of capacity/fairness or precise activity overhead.

**Phase 3C visual/functional result accepted for the current limited activity slice.** No further mandatory soak or code change requested. N inspector functionality was tested automatically; the user did not specifically report verifying every N control. Next discuss a first modular residential building with a bed/home interaction and later schedule/needs; no new system authorized yet. Raw LAN export not committed (contains local host and detailed runtime metadata); this aggregate preserves useful evidence.
