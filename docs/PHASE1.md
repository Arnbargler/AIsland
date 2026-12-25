# Phase 1 — simulation testbed (0.1.0)

**Status:** implemented; development-machine smoke tests pass. Colossus hardware, actual LAN/client FPS acceptance, repeated controlled two-minute samples and 30-minute soak remain pending. Phase 2 is not started.

## Starting and observing

Node.js 22+ and npm. From the repository:

```sh
npm ci
npm test
HOST=0.0.0.0 PORT=8091 npm start
```

Open http://colossus.local:8091/ on the desktop or use the server's LAN IP. Loopback is the default binding; explicit LAN exposure is for a trusted network only, no public deployment or TLS. The host token printed at each start authorizes resets, invariant checks and detailed profiling. Do not share it or commit it. Optionally set `AISLAND_HOST_TOKEN` locally; it is not persisted by AIsland. Default port 8091 is separate from AIworld's 8090.

B opens/closes the stats panel and exports JSON including commit, server runtime/hardware, world seed and revision, current rates, timings, bytes, configuration and up to 60 recent windows. G opens/closes settings, both can be open together. The local marker radius multiplier is visual only; use physical scale for close collision inspection. Drag to orbit, right drag to pan, scroll to zoom, WASD to move, Q/E elevation. No player avatar yet. The G panel can reset the map and population for all clients; presets set the desired count, then Reset simulation applies it. A failed map or spawn attempt keeps the last valid world. The map size can be decreased for dense stress; impossible spawns fail explicitly. `Check clearance invariants` scans identity, grid membership, static clearance and local circle separation on demand; don't repeatedly run during a performance window.

Examples (stop the earlier server first):

```sh
HOST=0.0.0.0 PORT=8091 npm start -- --mode=inline --count=1000 --seed=42
HOST=0.0.0.0 PORT=8091 npm start -- --mode=worker --count=5000 --size=1000
HOST=0.0.0.0 PORT=8091 npm start -- --mode=worker --count=1000 --size=100
HOST=0.0.0.0 PORT=8091 npm start -- --hz=120 --publish-hz=30
```

Options: count 1–10,000; hz 30/60/120; publish-hz 15/30/60, no greater than kernel rate; seed uint32; size 40–2000 m; mode inline/worker; host; port; profile 0/1. Environment equivalents use uppercase names and underscores (COUNT, HZ, PUBLISH_HZ, SEED, SIZE, MODE, HOST, PORT, PROFILE). Worker is the provisional default, not an A/B winner. The browser settings change the workload by resetting, not dynamically spawning/despawning in place. Threading is selected on restart to isolate the experiment.

## Code and design choices

- `src/shared/world.js`: strictly validated minimal schema version 1 (world ID, revision, seed, bounds, flat terrain, obstacle rectangles with stable IDs). Seeded generator and manually authored fixtures use one compiler. Static obstacle descriptions are also the render geometry source; no independent mesh-based colliders. The compiler creates a tiny static visibility graph using clearance-safe rectangle corners; no roads, generalized navigation or editor API yet. Compiled data is read-only by ownership convention.
- `src/server/kernel.js`, `grid.js`: stable monotonically allocated uint32 IDs within a revision, dense slot map/swap-remove, no slot reused as identity. Float64 positions and speeds, Uint32 ID/RNG, simple active flag and route fields. Separate random stream per mover and spawn stream. Target decisions on spawn or arrival, not a full decision poll. Generated local trips of about 4–49 m make arrivals measurable. The rare failed planning attempt becomes an observable inactive state rather than a busy retry. No sleep/schedule event queue is needed until actual timed activities exist.
- Circle radius 0.35 m, individually seeded speeds 1.05–1.70 m/s. Fixed step integer ticks. Uniform 2 m intrusive grid buckets, swept dynamic circles and conservative expanded obstacle rectangles. Rotating deterministic sequential arbitration checks motion against all other current committed poses; no all-pairs scan, no tunnelling, no reposition watchdog. A small static corner route and short local detour commitment handle fixture obstacles and neighbors. This is not general crowd/pathfinding; record stalled motion rather than claiming every congested scenario resolves.
- `runner.js` owns kernel and pacing, with the same narrow interface either inline or in `worker.js`. Monotonic deadlines, at most four catch-up steps per callback, debt and late counts reported, never skip a physics step. Server/browser work is separate. A successful replacement is installed on the owner boundary with incremented revision; synchronous reset compilation/spawn can temporarily delay a tick, which is part of changing test workloads, not a normal tick cost.
- `shared/protocol.js`: 40-byte little-endian header (magic/version/header size, world revision, sequence, tick, count, capture timestamp, simulation and publication rates; reserved zero bytes). 16 bytes/entity (uint32 ID, float32 X/Z, float32 heading). Each pose sample is a self-contained keyframe; changes in membership implicit in complete list. At 1k × 30 Hz payload about 481 kB/s (3.85 Mb/s), at 10k about 4.8 MB/s, excluding transport overhead. No delta compression/interest management yet; measure before adding. ID identity is scoped to world revision; world message reliably precedes frames for that revision.
- `index.js`: HTTP static allowlist, WebSocket read-only by default, token-authorized validated control, max eight clients, bounded input size/rate, origin check, heartbeat. No public deployment/security guarantee. Fresh transfer-owned snapshot buffer, at most one pending worker-to-host handoff. Host keeps only latest sample. Per-client backlog limited to four unacknowledged keyframes and at most one send in progress; skips/coalesces counted. Ordered control replies/world messages separate from replaceable poses. No generic gameplay reliable-event pipeline yet; full reliable gameplay event semantics deferred until real events exist.
- Browser uses Three.js instantiated capsules, no simulation decisions, optional interpolation of recently received consecutive samples only, no extrapolation, stale status if delivery stops. Large gaps/revisions snap **presentation** to authoritative poses (no server position changes). Default view is overview with exaggerated visual markers, physical scale available. No animated rigs, buildings, road geometry, persistence, clock/calendar, or LLM. Basic timing counts always sampled in bounded one-second windows; detailed raw step samples are opt-in, full step percentiles computed separately.

Only two application dependencies: pinned Three.js for rendering and ws for WebSocket framing/server (native Node APIs for everything else); local npm lockfile, no CDN. No AIworld implementation or assets.

## Benchmark commands

With the normal server stopped if you want a clean CPU baseline, the benchmark starts its own ephemeral loopback service. It uses a real WebSocket client with ACKs, not a WebGL browser. Raw mode advances fixed ticks as fast as possible. Paced mode reports kernel timings, actual service cadence, delivery and age, bytes, debt, correctness and memory; doesn't measure render GPU/FPS. Output file optional; do not commit machine-specific logs.

```sh
mkdir -p bench-results
# Repeated raw synthetic compute comparison
npm run bench -- --raw=1 --counts=1000,5000,10000 --seconds=120 --warmup=10 --repeats=3 --output=bench-results/raw.json
# Real-time loopback, both ownership modes at 1k (about 13 minutes)
npm run bench -- --counts=1000 --mode=both --seconds=120 --warmup=10 --repeats=3 --output=bench-results/1k-ab.json
# Stress scaling, one short pass per count, then repeat interesting cases
npm run bench -- --counts=1000,5000,10000 --mode=both --seconds=20 --warmup=5 --repeats=1 --output=bench-results/stress.json
# Dense crowd fixture
npm run bench -- --counts=1000 --size=100 --mode=both --seconds=120 --warmup=10 --repeats=3 --output=bench-results/dense.json
# 30-minute soak with selected default
npm run bench -- --counts=1000 --mode=worker --seconds=1800 --warmup=10 --repeats=1 --output=bench-results/soak.json
```

Keep seed, count, size, rates and inference load comparable. For browser measurements use same machine, graphics, camera, duration and population. Change one setting at a time. Raw runs count simulated seconds (not paced wall time); paced runs measure real time, including transport and ACK round-trip work. First partial paced stats window excluded when possible. Full browser export history is rolling; record additional windows periodically for long LAN soaks. Test detailed profiling on/off separately. Timing results are not CI pass thresholds. No LAN exposure from benchmark mode.

## Development checks (2026-12-25)

- Automated Node tests cover map validation/round trip, deterministic simulation, sparse and dense movement/displacement/clearance, real target arrival, swept dynamic collision, static wall detour and high-speed bounds, ID reuse rejection, cadence-independent speed, binary keyframes, both transport modes, slow ACK backpressure, reset authorization/revisions, invalid edit rejection and reconnect. See `npm test`.
- Raw smoke: seed 42, 60 Hz config, 1 km map, 3 simulated-second warm-up, 10 simulated-second measurement, one run, Node v24.24.0 on development Xeon Platinum 8573C environment. All final invariants passed at 1k/5k/10k. Step p95 1.53/3.37/5.20 ms respectively. Dense 1k/100 m 30 simulated-second raw run also passed (1,955 arrivals including warm-up, 1,301 blocked steps, longest continuous stopped duration ~0.52 s; no failed plans).
- Headless Chromium with software WebGL connected to the local service, rendered instanced capsules, opened both panels, reset to 5k using the host token, passed invariant check, changed marker scale and antialiasing without JS exceptions. Software-rendered FPS is not representative of a hardware-accelerated client. This is a browser smoke test, **not** actual Colossus LAN verification.
- Short paced smoke (4 seconds measured, 1 second warm-up, one run per configuration, same development environment; pinned ws 8.23.4): worker mode delivered 29.99/30.00/30.00 Hz at 1k/5k/10k, step p95 0.75/2.15/5.54 ms and tick rate ~60. Inline delivered 29.75/29.50/29.01 Hz, step p95 0.82/2.65/11.33 ms. All final invariants passed. Inline 5k p99 reached 45.39 ms on this very short run, illustrating why averages and a single run are insufficient. This only establishes a functioning pipeline and a plausible baseline, not a controlled hardware comparison. Run the longer A/B above on Colossus.

## Acceptance gate still pending on Colossus

- [ ] Install with npm ci and pass npm test.
- [ ] Live LAN browser with 1k moving entities; orbit/zoom/verify physical clearance; inspect dense pockets, no persistent freeze or unexpected overlap.
- [ ] Sustained 60 kernel ticks/s with no skipped physics steps; proposed 1k step p95 <8 ms and p99 <=16.67 ms; record scheduler debt and missed deadlines.
- [ ] Approx. 30 delivered snapshots/s with p95 inter-arrival <=50 ms and no growing backlog; 60+ FPS normal GPU desktop, distinguish GPU and server jitter.
- [ ] Run short and repeated 5k/10k stress and dense tests; larger counts not required to pass the 1k budget.
- [ ] Compare inline/worker, select default with actual cost/delivery data. Test 30/60/120 rates at comparable fidelity.
- [ ] 30-minute 1k soak; stable memory, no growing queues, ongoing trips, invariant check passes. Repeat with real LAN browser and inference idle/busy as appropriate.

Report outcomes and tradeoffs before proceeding to Phase 2.
