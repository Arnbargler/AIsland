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
- A test venue recruits one existing nearby walker for its worker slot and up to four for independent initial visits. No extra spawned residents. Workers use the actual route, remain standing at their reserved worker position for this test, and can chat across the counter. On subsequent ordinary trip arrivals, neighboring sidewalks offer probabilistic visits when the shop has fewer than four recruited visitors; walkers naturally ending indoors may independently choose activities too. This is a recruitment preference, not a hard doorway-capacity rule. Initial visit count includes clerks; activity visit-start counter includes approaching shoppers, while doorway counters measure physical crossings. Clerks do not yet have shifts or replacements after removal. The first entry choice is a random usable destination, not a forced checkout.
- Each shopper has four deterministic 0–100 traits: curiosity, sociability, chattiness and restlessness. Separate seeded activity random state avoids consuming movement RNG for deliberation. Available browse, wander, clerk-chat and leave choices have weighted probabilities, with the last three destinations downweighted and exit preference growing gradually after more activities. No fixed visit duration, purchase step or scripted sequence. Use only currently implemented traits (no frugality until purchases exist).
- Reserve exclusive use positions before planning successfully; other Sims cannot claim the same or physically overlapping anchors. Check actual clearance before taking a released slot, including departing/idle Sims. The actor moves through the normal graph/swept collision pipeline; no occupancy timeout or forced reposition. Release is triggered by completion, explicit successful target change, removal or world reset. Ordinary crowd blockage remains observable; fairness under oversized crowds is not yet guaranteed.
- At actual browse arrival, face the furnishing, schedule a bounded simulated-time dwell (roughly 4–17 s), and stop running the walking controller. Nearby sociable shoppers already occupying browse positions may exchange a short scripted greeting when within 3 m and line-of-sight clear; they keep their respective claims and face each other. A shopper may select a free customer position when a clerk is available, and begin a timed greeting when actually there, or choose again if the clerk is no longer available. No social encounters on streets. No LLM, money, inventory, checkout purchase or persistent relationship system. Conversations use a few original scripted lines in inspector history; capsules are still yaw-symmetric and no speech bubbles/character animation yet.
- Sparse per-deadline tick buckets provide completion events without polling everyone. Idle actors stay in the dense pose arrays/grid and all verification/transport; per-tick loop still performs the cheap active check/previous pose copy, but skips steering and collision attempts for them. No independent mutating threads. Explicit target/removal interrupts paired conversations and wakes remaining shopper at the next tick; worker resumes its standing position. Each encountered actor has at most ten history records, three recent destinations and one deadline. No names/needs/long-term resident records yet.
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
