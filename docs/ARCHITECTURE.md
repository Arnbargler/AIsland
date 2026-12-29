# Proposed engine architecture

**Status:** architectural specification, partly implemented by Phase 1 and Phase 2. See [Phase 1 testbed](PHASE1.md), [street mobility](PHASE2_MOBILITY.md) and [test fleet](PHASE2_TRAFFIC.md) for actual code, deviations and acceptance. Other domain systems remain future contracts.

## Layer boundaries

| Layer | Owns | Must not own |
|---|---|---|
| Shared core / format | Units, IDs, versions, deterministic math, serialization contracts | Browser UI or networking |
| World authoring | Versioned authored map, catalogue definitions, generator inputs | Running actor state |
| World compiler | Validated terrain/road/lot/portal/collision/nav data, immutable revision | Live simulation decisions |
| Simulation kernel | Authoritative entity state, clocks, spatial indexes, interactions, movement, collision and arbitration | Rendering, socket calls, LLM I/O |
| Planner/generator workers | Independent calculations on read-only revisioned data; proposed plans/results | Authoritative actor mutations |
| Publication/transport | Snapshot selection, client baselines, sequencing, sockets, input validation | Physics or deciding NPC actions |
| Browser | Input, camera, interpolation, original Three.js rendering, UI and local graphics settings | Authoritative world mutation |
| Optional persistence/inference | Asynchronous saved records and constrained model requests | Tick-critical movement |

Use ordinary modules and explicit interfaces; a full third-party ECS or physics engine is not a prerequisite. Build only the components that the current milestone can exercise.

## Representation and identity

Use data-oriented component stores (structure-of-arrays for hot data). Proposed layout for a moving entity: contiguous typed position, previous position, velocity, facing, size/radius, motion flags and current target/intent index. A stable entity ID maps to a dense internal slot; a generation counter or equivalent rejects stale handles when slots are reused. Swap-remove/index updates must preserve that mapping. Never expose a dense slot as durable identity. Separate immutable definitions and rarely read name/traits/relationships/schedules from hot arrays. Use shared tables/enum IDs for repeated types and status values. Use pooled/typed scratch buffers and bounded spatial index buckets; avoid creating large new object graphs each tick or scanning all pairs. Start simple: benchmark actual layout, locality and allocation before introducing exotic packing.

Use an explicit component/interest membership query for movers, occupants, players, animals and traffic instead of a growing hierarchy of actor subclasses. Coordinates are metres, Y up; maintain precision needed for simulation, quantize **only** the wire/render representation where measured error is acceptable. See [world schema](WORLD_EDITOR.md) for durable authored IDs.

## Browser graphics target

The user-approved display target is **1920×1080 at a sustained 60 displayed FPS
on Thinker** (not a claim that every scene already achieves it). Higher-resolution
displays are not a production target. The browser's drawing buffer is limited
to 1920×1080, preserving the CSS viewport aspect ratio; the actual device
pixel ratio is respected below the cap, and scaled down as necessary above
it. `resizeRenderBuffer` in `src/client/render-loop.js` applies this on renderer
creation, recreation and browser resize. Camera projection and pointer/UI
coordinates remain in the responsive viewport; the cap does not change
simulation, transport, texture resolution, shadow-map resolution, lighting
distance or refresh policy. B stats/JSON include actual buffer and viewport
dimensions and effective/native pixel ratios for repeatable GPU comparisons.
Uncapped rendering remains a submission-throughput experiment, not a
guarantee of displayed frame rate.

## Clocks and update model

**Implemented:** [civil clock and domestic needs](RESIDENT_LIFE.md) now advance integer civil time at each fixed step, expose live clock-rate controls and use bounded civil decision/completion deadlines without modifying motion cadence. Resident needs settle lazily, and existing activity claim ownership executes physical furniture interactions. The remaining clock/worker proposals below are later extensions.

A fixed-step deterministic simulation clock advances integer ticks. A monotonic civil/calendar mapping drives schedules (across midnight) and time acceleration; wall-clock time is for input pacing, profiling and I/O timeouts, not behaviour deadlines. A separate fixed simulation cadence and separate snapshot cadence prevent browser FPS controlling NPCs. Proposed initial moving-entity step: **60 Hz** (16.67 ms budget), snapshot publication target 30 Hz; initially benchmark 30/60/120 Hz and only add 120 Hz substeps for player/aircraft if justified by feel/accuracy. Proposed vehicle target 20–30 Hz control, with coherent swept movement/collision at kernel boundaries. The small Phase 2C fleet currently shares the pedestrian 60 Hz tick (or configured kernel rate) for arbitration and collision; profile before separating rates. Broad-phase update and steering rates depend on maximum displacement and guarantees, not magic numbers. Pass explicit elapsed ticks to lower-rate work; never quietly double walking speed or halve timers when changing cadence.

Use a monotonic event queue (deadline + stable entity/generation + event kind/version), subscription/dirty queues for immediate changes, and active movement/action lists. Resting, sleeping and long passive waits do not poll the full controller each tick; wake on deadline, a command or dependency event. Stagger nonurgent opportunity selection only; due actions and safety-sensitive interactions do not wait for an artificial retry slot.

Suggested kernel phase order:

1. Accept validated inputs and due events at a fixed boundary; drain completed planner proposals in deterministic order and revalidate them.
2. Produce intents from due actions and currently moving actors; update local spatial indexes as required.
3. Resolve shared claims, traffic conflicts and collisions in a documented deterministic order using a coherent view of current poses and intended motion.
4. Commit poses and state; emit movement/occupancy/interaction events; update derived active lists.
5. Publish a coherent completed-tick view or dirty records; never wait for a socket or inference result.

Pacing must be bounded: measure actual tick rate, callback time, lag/debt, catch-up and lost/late publication separately. Yield to the event loop between bounded work chunks; avoid a spiral of death from unbounded catch-up loops. If overloaded, report unsustained cadence explicitly and use a documented time policy; never disguise slowed simulation as 60 Hz or silently skip collision steps. Do not add interpolation to conceal engine stalls.

## Worker/thread ownership

Multithreading is a design constraint, not an instruction to launch every module on a thread. The kernel has a single authoritative writer; tightly coupled movement, collision, occupancy and junction arbitration stay coherent. Independent work can use long-lived workers. Start the moving kernel behind a narrow command/result interface and benchmark an in-process kernel versus a dedicated simulation worker with a transport/HTTP host on the main thread. Pick the default based on actual Colossus data. Do not create an unnecessary pool prior to profiling.

| Candidate execution context | Reads | Writes / returns |
|---|---|---|
| Kernel owner | Live state + immutable compiled world | Only authoritative simulation state |
| Network/main event loop | Published view, connection preferences | Socket/baseline state, bounded validated input mailbox |
| Route worker(s) | Immutable navigation revision, compact query start/goal and dynamic hints | Proposed route tagged with request ID, entity generation, revision and intent version |
| Generation/compiler worker | Seed/config or authored definition, catalogue version | New compiled revision; validation report, never modifies live world |
| Complex planner worker (later) | Compact goal/availability snapshot | Proposed intentions, not actions or resource claims |
| Local LLM service | Minimal detached perception/personality/memory context | Untrusted bounded response or intent proposal |

Use bounded per-kind queues/coalescing, priority for genuinely urgent work, cancellation, stale-result rejection and observable backpressure. Route/plan results cannot reserve a seat, move an actor or bypass a door until the kernel validates them. Keep worker failures/fallbacks and queue depths observable. Use immutable buffers, transferables or small binary mailboxes to minimize copying; consider SharedArrayBuffer only with a documented ownership protocol. A publication ring/double buffer requires explicit slot availability/reader acknowledgement or version fencing; a writer must never overwrite a buffer while any consumer reads it. Prefer a simple transferable-owned-buffer baseline to a complex lock-free protocol; compare both. No busy-waiting or blocking the simulation on a worker. No uncontrolled access to mutable objects across threads.

World replacement is an atomic swap at a tick boundary after validation, with a new revision; reject old queued work and snapshots. A failed compile keeps the prior world. Bake static indexes once per revision.

## Incident replay

The [replay log](REPLAY.md) sits at the command boundary in Runner. The kernel owns the simulation. The log retains only accepted external inputs since the last successful world replacement, in owner order at the last completed tick. No per-frame history is stored. A revision-checked request takes a copy of the log and computes the kernel digest synchronously between steps. The host supplies the startup commit and returns a bounded file to the requesting browser only.

Offline playback uses the same validated configuration, generator, revision, kernel and control methods. It advances without network pacing and stops after the last input at the requested tick. New authoritative input types require capture and playback tests. Snapshot format versions can evolve independently of the replay schema.

## Transport contract

Use WebSocket for live input and state, HTTP for static content and appropriately bounded map/world payloads. Server validates input schema/rates/permissions/world revision/sequence, retains authoritative state. Initial full world definition (or validated versioned deterministic representation) and keyframe; dynamic compact binary updates designed early. Stable IDs, tick/revision, sequence, typed field sections, version header, explicit create/remove and critical event semantics. Quantization is an experiment with error bounds, not the authority. Use proximity membership with hysteresis for movement data, plus separate low-rate global aggregate/locator/roster metadata; camera-hidden actors still simulate. Only build high-detail inspector state on demand.

Maintain per-connection delta baseline against a delivered ordered packet; skipped/buffered packets must not advance it. New revision, rejoin, stream policy change or rejected result requires a suitable keyframe. Distinguish replaceable state (latest pose) from reliable ordered events (interactions/chat/commands). Bound network queues and stale-state backlog, never stall physics for a slow browser. Record submission, completion, drop/coalesce, end-to-end age, bytes/sec, encode/decode and delivery costs. A reduced packet rate is not proof of efficiency.

Local player input prediction/interpolation can be designed at its milestone; handle discontinuities explicitly (spawn, boarding/elevator) without showing motion through walls. Do not implement a large custom networking framework before the primitive moving-entity LAN test.

[Medium apartments](MEDIUM_APARTMENTS.md#height-transport) use v7 snapshots in worlds above four storeys. The height block grows to two bytes per walker and retains the v6 sparse seating list. The worker owns elevator calls, queues, car phases and passenger transfers. Reliable revisioned car changes and a complete join state drive the local indicators and sliding doors. Walkers and the observer change floors behind closed doors, without interpolating through the building.

## Deployment/security

Native Node service (eventually configurable systemd) on Colossus. Serve pinned Three.js and own modules locally. One small LAN desktop browser first; 2–8 clients a later test, not a guarantee. No public exposure: the [bare city launch preset](CITY_START.md) binds on the trusted LAN by user request, while explicit test layouts and the service API retain loopback binding by default. Generation and simulation controls are open to connected trusted-LAN clients by user request; optional `AISLAND_HOST_TOKEN` requires host authorization. Keep origin/input/rate validation; local graphics settings per client. This is not public-deployment authentication. Explicitly configure bind address/port and inference endpoint; no real credentials or personal logs in the repo. Treat editor imports, network inputs and model output as untrusted data. Persistence is a future versioned adapter (SQLite a candidate) when identities/maps/memories need durability; avoid a premature database in Phase 1.
