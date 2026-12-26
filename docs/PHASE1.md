# Phase 1 — simulation testbed (0.1.0)

**Status:** implemented; Colossus pre-reflection automated regression tests, raw/paced scale and rate benchmarks, repeated inline/worker comparison and 30-minute worker loopback soak are complete and all final invariants passed. Dense stress exposed artificial boundary target crowding; the user-approved reflection fix and 3 new regression tests now pass locally and on Colossus (14/14), including deliberate shared-target contention. Post-reflection extended LAN / preliminary concurrent inference exports meet timing/delivery/render goals in sampled windows. The user confirmed the live G clearance/identity check passed; Phase 1 acceptance complete (2026-12-25). See the subsequent [Phase 2 mobility](PHASE2_MOBILITY.md) and [Phase 2 traffic](PHASE2_TRAFFIC.md) slices for current progress.

## Starting and observing

Node.js 22+ and npm. From the repository:

```sh
npm ci
npm test
HOST=0.0.0.0 PORT=8091 npm start -- --layout=primitive
```

Open http://colossus.local:8091/ on the desktop or use the server's LAN IP. Loopback is the default binding; explicit LAN exposure is for a trusted network only, no public deployment or TLS. In Phase 1 a generated host token authorized resets, invariant checks and detailed profiling. Since Phase 2C these controls are open to connected LAN clients by default, at the user’s request. Optionally set `AISLAND_HOST_TOKEN` locally to require it again; never commit a token. AIsland does not persist it. Default port 8091 is separate from AIworld's 8090.

B opens/closes the stats panel and exports JSON including commit, server runtime/hardware, world seed and revision, current rates, timings, bytes, configuration and up to 60 recent windows. G opens/closes settings, both can be open together. The local marker radius multiplier is visual only; use physical scale for close collision inspection. Drag to orbit, right drag to pan, scroll to zoom, WASD to move, Q/E elevation. No player avatar yet. The G panel can reset the map and population for all clients; presets set the desired count, then Reset simulation applies it. A failed map or spawn attempt keeps the last valid world. The map size can be decreased for dense stress; impossible spawns fail explicitly. `Check clearance invariants` scans identity, grid membership, static clearance and local circle separation on demand; don't repeatedly run during a performance window.

Examples (stop the earlier server first):

```sh
HOST=0.0.0.0 PORT=8091 npm start -- --layout=primitive --mode=inline --count=1000 --seed=42
HOST=0.0.0.0 PORT=8091 npm start -- --layout=primitive --mode=worker --count=5000 --size=1000
HOST=0.0.0.0 PORT=8091 npm start -- --layout=primitive --mode=worker --count=1000 --size=100
HOST=0.0.0.0 PORT=8091 npm start -- --layout=primitive --hz=120 --publish-hz=30
```

Options: count 1–10,000; hz 30/60/120; publish-hz 15/30/60, no greater than kernel rate; seed uint32; size 40–2000 m; mode inline/worker; host; port; profile 0/1. Environment equivalents use uppercase names and underscores (COUNT, HZ, PUBLISH_HZ, SEED, SIZE, MODE, HOST, PORT, PROFILE). Worker is the provisional default, not an A/B winner. The browser settings change the workload by resetting, not dynamically spawning/despawning in place. Threading is selected on restart to isolate the experiment.

## Code and design choices

- `src/shared/world.js`: strictly validated minimal schema version 1 (world ID, revision, seed, bounds, flat terrain, obstacle rectangles with stable IDs). Seeded generator and manually authored fixtures use one compiler. Static obstacle descriptions are also the render geometry source; no independent mesh-based colliders. The compiler creates a tiny static visibility graph using clearance-safe rectangle corners; no roads, generalized navigation or editor API yet. Compiled data is read-only by ownership convention.
- `src/server/kernel.js`, `grid.js`: stable monotonically allocated uint32 IDs within a revision, dense slot map/swap-remove, no slot reused as identity. Float64 positions and speeds, Uint32 ID/RNG, simple active flag and route fields. Separate random stream per mover and spawn stream. Target decisions on spawn or arrival, not a full decision poll. Proposed local trips of about 4–49 m make arrivals measurable; out-of-bounds random candidates are reflected inside usable bounds and then validated, never clamped onto common edge/corner points or used to reposition an actor. The rare failed planning attempt becomes an observable inactive state rather than a busy retry. No sleep/schedule event queue is needed until actual timed activities exist.
- Circle radius 0.35 m, individually seeded speeds 1.05–1.70 m/s. Fixed step integer ticks. Uniform 2 m intrusive grid buckets, swept dynamic circles and conservative expanded obstacle rectangles. Rotating deterministic sequential arbitration checks motion against all other current committed poses; no all-pairs scan, no tunnelling, no reposition watchdog. A small static corner route and short local detour commitment handle fixture obstacles and neighbors. This is not general crowd/pathfinding; record stalled motion rather than claiming every congested scenario resolves.
- `runner.js` owns kernel and pacing, with the same narrow interface either inline or in `worker.js`. Monotonic deadlines, at most four catch-up steps per callback, debt and late counts reported, never skip a physics step. Server/browser work is separate. A successful replacement is installed on the owner boundary with incremented revision; synchronous reset compilation/spawn can temporarily delay a tick, which is part of changing test workloads, not a normal tick cost.
- `shared/protocol.js`: 40-byte little-endian header (magic/version/header size, world revision, sequence, tick, count, capture timestamp, simulation and publication rates; reserved zero bytes). 16 bytes/entity (uint32 ID, float32 X/Z, float32 heading). Each pose sample is a self-contained keyframe; changes in membership implicit in complete list. At 1k × 30 Hz payload about 481 kB/s (3.85 Mb/s), at 10k about 4.8 MB/s, excluding transport overhead. No delta compression/interest management yet; measure before adding. ID identity is scoped to world revision; world message reliably precedes frames for that revision.
- `index.js`: HTTP static allowlist, WebSocket read-only by default at the historical Phase 1 commit, token-authorized validated control (now token-free by default; optional configured token), max eight clients, bounded input size/rate, origin check, heartbeat. No public deployment/security guarantee. Fresh transfer-owned snapshot buffer, at most one pending worker-to-host handoff. Host keeps only latest sample. Per-client backlog limited to four unacknowledged keyframes and at most one send in progress; skips/coalesces counted. Ordered control replies/world messages separate from replaceable poses. No generic gameplay reliable-event pipeline yet; full reliable gameplay event semantics deferred until real events exist.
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

## Colossus LAN baseline — 2026-12-25

Source: four user-provided rolling B-panel JSON exports from the real LAN browser, running [c32ef9a](https://github.com/Arnbargler/AIsland/commit/c32ef9a6974c5b49c7eba03adc13f576d6aa76e3). Server: Ryzen AI 9 HX PRO 370, Linux x64, Node v22.22.1. Worker mode throughout, seed 42, kernel 60 Hz, publication 30 Hz, one connected client, same reported graphics configuration (marker scale 3, interpolation, AA and grid on, pixel ratio 1). No private raw export, host token or network address is committed.

| Workload | 1k / 1 km | 5k / 1 km | 10k / 1 km | 1k / 100 m |
|---|---:|---:|---:|---:|
| Valid server / client one-second windows | 60 / 60 | 35 / 36 | 25 / 26 | 19 / 20 |
| Mean kernel step (ms) | 0.70 | 2.48 | 4.41 | 0.61 |
| Median window step p95 (ms) | 0.76 | 2.90 | 4.86 | 0.68 |
| Median window step p99 (ms) | 0.80 | 3.08 | 4.95 | 0.71 |
| Worst recorded kernel step (ms) | 1.17 | 4.12 | 6.09 | 1.33 |
| Mean kernel tick rate (Hz) | 60.04 | 59.97 | 59.98 | 60.02 |
| Mean step duty (%) | 4.20 | 14.86 | 26.43 | 3.66 |
| Recorded late / catch-up steps | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| Mean publication Hz | 30.03 | 29.97 | 29.97 | 30.04 |
| Mean browser receive Hz | 30.01 | 29.85 | 29.73 | 29.94 |
| Median window inter-arrival p95 (ms) | 36.65 | 39.45 | 41.25 | 37.00 |
| Worst window inter-arrival p95 (ms) | 40.20 | 41.90 | 51.30 | 41.40 |
| Longest inter-arrival (ms) | 46.60 | 50.50 | 104.80 | 42.20 |
| Owner publication skips / client transport skips | 0 / 0 | 0 / 0 | 0 / 6 | 0 / 0 |
| Client sequence gaps | 0 | 0 | 6 | 0 |
| Median payload (Mb/s) | 3.85 | 19.14 | 37.99 | 3.85 |
| Median client FPS | 60.01 | 60.01 | 60.02 | 60.06 |
| Draw calls | 8 | 8 | 8 | 8 |
| Rendered triangles | 108,062 | 540,062 | 1,080,062 | 108,062 |
| Median nearby collision candidates / sampled step | 12.5 | 351 | 1,353 | 1,356 |
| Median process RSS (MiB) | 103.0 | 125.4 | 136.9 | 127.0 |
| Completed trips at final sample (cumulative since reset) | 4,704 | 7,362 | 9,569 | 871 |
| Blocked steps at final sample (cumulative since reset) | 0 | 2 | 8 | 190 |
| Longest observed continuous stop (s) | 0 | 0.017 | 0.033 | 0.10 |
| Failed target plans at final sample | 0 | 0 | 0 | 0 |

Method: unweighted mean or median of reported window statistics; p95/p99 above are medians of window percentiles, **not** pooled percentiles. Worst step is the maximum recorded window maximum. Trip/block counts are cumulative since reset, not summed across windows. The one-kilometre runs have the same map size, but are not matched-duration or matched-warm-up repeats. The dense fixture is 100x the gross population density of the 1k/1km baseline, with roughly 108x the median candidate checks. In the 1k baseline, 15 of 60 windows had no frame timing samples; cause unverified. Median FPS is representative of the usual active rendering rate, not evidence of 60 FPS throughout. Reset can affect the first client/transport sample. RSS is for the full process; subsequent workloads reused the process and may retain allocations. No inference-load or camera equality claim beyond the reported graphics settings. These are short, real-hardware observations, not the promised repeated controlled experiments or a long soak.

Findings:
- All four workloads sustained approximately 60 kernel ticks/s, with no reported late or catch-up steps. Mean step duty at 10k was 26.43% of the available single-owner tick budget, not total server CPU consumption or a capacity promise for full residents.
- The 1k baseline met the proposed kernel timing and browser delivery goals in the measured window. Client frame rate was usually about 60 FPS, but the 15 windows without frame timings should not be ignored in formal acceptance.
- Ten thousand movers produced six client skips/sequence gaps and an occasional longer inter-arrival while the kernel maintained cadence. The bounded delivery mechanism is doing its job; this is a useful networking pressure signal, not a claim of lossless 30 Hz. No owner-publication skips or growing socket buffer were reported. Full keyframes scale with population; future interest management or delta encoding should be justified by measured real workload.
- Dense fixture handled vastly more candidate checks with short stops and no failed target plans. Its lower average step time does not prove density makes the kernel cheaper (smaller grid locality, workload/runtime differences are possible). No long-run crowd or physical invariant claim from these exports alone.
- Eight draw calls throughout is the instanced renderer working as intended. Keep this baseline; no immediate architecture rewrite or new dependencies justified.

Follow-up: the 30-minute worker soak, three-repeat inline/worker benchmark and repeated dense tests are completed below. The longer actual LAN browser run with stable camera/graphics settings is still pending. Browser exports alone do not establish final clearance invariants; use the G check outside the measuring window.

## Colossus loopback soak and threading comparison — 2026-12-25

Source: user-provided terminal summaries from the benchmark commands above, tested commit c32ef9a, Node v22.22.1, Colossus Ryzen AI 9 HX PRO 370. 1,000 movers, seed 42, 1 km map, 60 Hz kernel / 30 Hz publication, profile enabled as part of benchmark. These are real-time loopback WebSocket tests with acknowledgements (not actual LAN/WebGL tests). Warm-up 10 seconds each. No inference-load assertion. The full soak.json was subsequently provided and reviewed below.

### 30-minute worker soak

| Metric | Result |
|---|---:|
| Measured elapsed time | 1800.001 s |
| Snapshots received | 54,000 |
| Receive rate | 29.99998 Hz |
| Kernel rate (complete measured windows) | 60.021 Hz |
| Measured step samples | 107,939 |
| Step mean / p95 / p99 / max | 0.692 / 0.758 / 0.830 / 1.749 ms |
| Inter-arrival mean / p95 / max | 33.333 / 34.816 / 37.327 ms |
| Pose age mean / p95 / max (loopback) | 0.791 / 1 / 3 ms |
| Owner skips / sequence gaps / late ticks | 0 / 0 / 0 |
| Maximum measured scheduler debt | 0.188 ms |
| Bytes/s (snapshot payload) | 481,200 |
| Final invariant check | valid: true |

Last stats sample (tick 108545, includes warm-up): 97,014 trips, 86 cumulative blocked steps, 0 blocked at sample, longest stop 0.117 s, zero failed plans; all 1,000 moved in sampled tick. Process RSS ~123.2 MiB and owner heap ~8.39 MiB in last stats window. Last received tick 108600. This establishes a stable measured cadence, delivery and valid final state for the 30-minute loopback soak, but last-memory observation alone does not prove absence of a leak.

#### Full soak JSON review (1,784 measurement windows)

Reviewed the user's actual soak.json (not just the terminal summary). Statistics below are MiB (1024² bytes) and calculated from all saved windows. The first boundary window is included here for memory trend, unlike pooled step summary.

| Metric | First | Last | Min | Median | Max |
|---|---:|---:|---:|---:|---:|
| Whole process RSS | 103.65 | 123.21 | 103.65 | 113.51 | 123.21 |
| Owner heap used | 6.35 | 8.39 | 4.39 | 7.93 | 14.28 |
| Owner heap allocated | 9.77 | 24.02 | 9.27 | 15.02 | 24.52 |
| Owner external | 3.70 | 3.69 | 3.69 | 3.69 | 3.70 |
| Owner ArrayBuffers | 2.66 | 2.59 | 2.01 | 2.74 | 3.41 |
| Hot state + grid | 1.96 | 1.96 | 1.96 | 1.96 | 1.96 |

Five-minute bucket medians (elapsed simulation minutes since first measured tick, all samples within each bucket):

| Minute range | RSS (MiB) | Owner heap used (MiB) |
|---|---:|---:|
| 0–5 | 109.14 | 7.32 |
| 5–10 | 118.67 | 9.11 |
| 10–15 | 120.36 | 9.07 |
| 15–20 | 108.84 | 5.85 |
| 20–25 | 113.51 | 7.51 |
| 25–30 | 120.77 | 10.12 |

RSS and heap show repeated growth and reclamation (notably near minute 15), consistent with V8 GC and heap resizing, not a confirmed GC trace. RSS ends ~19.55 MiB above its initial value. External memory and buffer allocations remain bounded over the observed period; hot state footprint is exactly 2,050,000 bytes throughout. The benchmark itself intentionally retains per-window statistics/step sample arrays and successive arrival/age/decode timing samples in the same process, so whole-process RSS includes accumulating measurement data, not exclusively steady-state production server memory. Owner heap/buffer stats are more revealing of simulation growth in worker mode. No obvious runaway leak in this 30-minute run; do not claim leak-free indefinite service. No memory change justified by these observations.

Transport across all 1,784 saved windows: outstanding ACK count at sample boundaries 0–1 (mean 0.385); socket buffered bytes always 0; transport skipped, owner skips, late ticks and catch-up ticks all 0. These sampled queue maxima are not proof of instantaneous maxima between reports, but no sampled trend, backlog or sequence gaps. One mover blocked at most at a sampled tick; max continuous blocked duration 0.117 s; all 1000 moving in final sample. Final invariant check passed. No persistent stall seen.

**Decision:** the loopback soak memory/queue review is complete and acceptable for Phase 1. Extended actual LAN/browser/inference-load testing remains separate. Keep current architecture and benchmark baseline.

### Inline vs worker (three 120-second measured runs each)

| Metric | Inline 1 | Inline 2 | Inline 3 | Worker 1 | Worker 2 | Worker 3 |
|---|---:|---:|---:|---:|---:|---:|
| Mean step (ms) | 0.699 | 0.695 | 0.691 | 0.697 | 0.709 | 0.700 |
| Step p95 (ms) | 0.766 | 0.765 | 0.750 | 0.768 | 0.782 | 0.770 |
| Step p99 (ms) | 0.799 | 0.810 | 0.784 | 0.808 | 0.817 | 0.812 |
| Worst step (ms) | 1.923 | 1.466 | 1.055 | 1.090 | 1.091 | 1.044 |
| Arrival p95 (ms) | 34.67 | 34.69 | 34.72 | 34.67 | 34.62 | 34.68 |
| Frames received | 3600 | 3600 | 3600 | 3600 | 3600 | 3600 |
| Owner skips / client gaps / late ticks | 0/0/0 | 0/0/0 | 0/0/0 | 0/0/0 | 0/0/0 | 0/0/0 |
| Final verification | pass | pass | pass | pass | pass | pass |

Medians across three runs per mode: mean step 0.695/0.700 ms, step p95 0.765/0.770 ms, step p99 0.799/0.812 ms, mean pose age 0.529/0.765 ms (inline/worker, respectively). Worst observed step across each mode was 1.923/1.091 ms; not enough runs to infer a general causal tail advantage. Each delivered exactly 3600 snapshots over its measured 120 seconds and ~60 ticks/s. Median last-window handoff p95 0.266/0.613 ms and process RSS 92.3/141.5 MiB. Worker CPU metric is only the owner thread; inline CPU measures a different mix of work, so not total process CPU comparison. Memory snapshots are from the ends of sequential runs, not whole-run memory distributions.

Determinism check: all six last received poses are tick 7800. Five verification digests matched 7e2dc0ebe706531ab76f735f19a0d4df860ec050a57d64e1e64bc54a30f1b5a4; inline repeat 1 returned 3390a05a6225cf2b5d23ff3dfd8b2f89bca9f4a9d936782e6c24b6ff3052d6ef. Verification is a live owner request after measurement stops and can execute one tick later. A deterministic local replay of the same kernel/config reproduced those exact digests at ticks 7800 and 7801, respectively. This is consistent with identical simulated state at the same tick, not divergence. For future benchmark output, include actual verification tick alongside digest rather than equating it with last received tick.

**Decision for Phase 1:** retain worker as default and inline as measurable fallback. At 1k the step-cost difference is negligible (median mean ~0.005 ms); worker has some extra memory, handoff and latency cost, while separating simulation from network/HTTP work. No evidence of a speedup from parallel physics, and no statistically robust winner on throughput. Test again at representative heavier loads or when new features justify changing boundaries. Do not add more workers just to use all cores.

## Final automated Colossus benchmark suite — 2026-12-25

Source: user's complete final benchmark archive (six JSON files and run log, not committed). Tested commit [daf967b](https://github.com/Arnbargler/AIsland/commit/daf967b99297ef836704ec6703c6cfa4aaccb871), Node v22.22.1, Ryzen AI 9 HX PRO 370, 24 logical cores. Code is unchanged from c32ef9a. Seed 42, 10-second warm-up, 120-second measurement, three repeats per configuration. Raw runs measure simulated time and paced runs measure wall time via a real loopback WebSocket ACK client; neither measures LAN GPU/rendering or concurrent inference. Test instructions requested no competing inference; actual load was not instrumented.

- `npm test`: 11/11 passed, 0 failed, ~1.24 seconds (TAP run log).
- All 36 runs (9 raw and 27 paced) completed with valid final invariants. All 27 paced runs recorded zero sequence gaps, owner skips, late ticks or catch-up ticks; 97,199 snapshots total. Twenty-six runs received 3,600 snapshots; one 60 Hz run received 3,599 at the end of its timed interval, without a sequence gap. Max measured scheduler debt 0.2463 ms, greatest inter-arrival 37.446 ms. Across 3,213 recorded windows, sampled outstanding ACKs at most 1, buffered socket bytes 0 and transport skips 0. No evidence of growing measured queue pressure.
- The same exact kernel digest returned at fixed tick across raw repeats. Paced verify executes after measurement; where digests differ, deterministic replay of the unchanged kernel reproduces those values at adjacent ticks (see below), not evidence of a divergence. Timing statistics are medians across three independently reported run summaries, not pooled per-step percentiles. Worst step is max across the three runs.

### Raw compute capacity (60 Hz config, 1 km map)

| Count | Median mean step (ms) | Median p95 (ms) | Median p99 (ms) | Worst step (ms) | Median raw ticks/s |
|---:|---:|---:|---:|---:|---:|
| 1,000 | 0.138 | 0.149 | 0.151 | 0.376 | 7,226 |
| 5,000 | 0.757 | 0.786 | 0.803 | 2.754 | 1,320 |
| 10,000 | 1.559 | 1.598 | 1.612 | 2.549 | 642 |

All 3 repeats at each count matched the exact digest at tick 7800. Raw is a useful compute-only comparison, not actual service throughput; power state, JIT, transport and pacing differ.

### Paced threading and scale (60/30 Hz)

| Workload | Mode | Median mean/p95/p99 step (ms) | Worst step (ms) | Mean step duty estimate (%) | Median arrival p95 (ms) | Median last RSS (MiB) |
|---|---|---:|---:|---:|---:|---:|
| 1k / 1 km | worker (rate suite) | 0.712 / 0.783 / 0.825 | 1.467 | 4.27 | 34.707 | 113.5 |
| 5k / 1 km | inline | 2.440 / 2.805 / 2.980 | 4.210 | 14.64 | 34.744 | 108.7 |
| 5k / 1 km | worker | 2.601 / 2.987 / 3.232 | 4.561 | 15.60 | 34.819 | 145.8 |
| 10k / 1 km | inline | 4.337 / 4.815 / 5.393 | 7.088 | 26.02 | 34.839 | 126.3 |
| 10k / 1 km | worker | 4.650 / 4.997 / 5.838 | 7.670 | 27.90 | 34.937 | 177.2 |
| 1k / 100 m | inline | 0.719 / 0.893 / 1.185 | 1.742 | 4.31 | 34.730 | 96.7 |
| 1k / 100 m | worker | 0.718 / 0.886 / 0.953 | 1.912 | 4.31 | 34.686 | 124.2 |

Duty estimate = median mean step × Hz / 10, percent of one owner tick budget, not total CPU. RSS is whole process at last recorded window (sequential runs may retain memory). At both 5k and 10k inline has modestly lower compute and memory cost, but both modes easily meet the cadence targets in this fixture; worker provides a separate boundary for transport and future independent workloads. Retain worker as default; inline remains the simpler measurable fallback. No performance-motivated rewrite, extra workers, delta protocol or lower physics fidelity justified by these data. Real LAN 10k previously showed some bounded delivery skips; loopback is not a substitute for LAN.

### Rate comparison (worker, 1k / 1 km, publication fixed at 30 Hz)

| Physics rate | Median mean/p95/p99 step (ms) | Worst step (ms) | Mean step duty estimate (%) | Median arrival p95 (ms) |
|---:|---:|---:|---:|---:|
| 30 Hz | 0.710 / 0.780 / 0.814 | 1.158 | 2.13 | 34.438 |
| 60 Hz | 0.712 / 0.783 / 0.825 | 1.467 | 4.27 | 34.707 |
| 120 Hz | 0.699 / 0.772 / 0.826 | 1.778 | 8.39 | 34.557 |

All passed clearance and maintained actual requested kernel rate and ~30 received Hz. Equivalent simulated duration yielded broadly comparable trip counts, not identical trajectories: local steering and arrival choices depend on step size. **Keep 60 Hz / 30 Hz as the Phase 1 baseline.** 30 Hz halves kernel duty but reduces physics resolution; 120 Hz roughly doubles it without a publication gain. Revisit with actual navigation/vehicle workloads or measured visible quality differences.

### Dense movement: a real progress limitation despite valid clearance

Six repeated dense runs (1000 movers in a 100 × 100 m square, 100× average gross baseline density) maintained 60 Hz, all final clearance checks passed, no failed target plans and thousands of trips continued. However, the final recorded stats windows had 942–953 movers in motion, 134,130–134,859 cumulative blocked entity-steps and maximum continuous stops of 77.25–77.48 seconds. This is not acceptable as a general assurance of congestion recovery.

A deterministic local replay of the unchanged code (seed 42, 100 m, 60 Hz, 7800 ticks including warm-up) reproduced all six dense verification digests at exactly tick 7800. It found 952 moved / 48 blocked at that tick, 7,657 arrivals, 137,083 cumulative blocked entity-steps, longest stop 78.217 s, valid clearance, 0 failed plans. Over the replay, 33 unique movers were continuously blocked for ≥1 s at some point, 32 ≥10 s, 9 ≥60 s. At the final tick 32 had current continuous blocks ≥10 s and 9 ≥60 s. Several longest-blocked movers occupied the same lower-left boundary corner; multiple targets were exactly (-49.55, -49.55). The pre-fix local random target generator clamped out-of-bounds coordinates independently, concentrating destinations on edges/corners; the limited local detour cannot always clear the resulting crowd. This suggests both a synthetic target-selection bias and a real local-progress failure in that fixture, not a server freeze or collision penetration. Legitimate congestion is allowed; agents should not be artificially frozen or repositioned.

Reproduction on the pre-fix commit daf967b: `npm run bench -- --raw=1 --counts=1000 --size=100 --hz=60 --seconds=120 --warmup=10 --repeats=1`. On current code this same command exercises the corrected fixture. The raw fixture completes quickly without a one-hour soak. Investigate unbiased valid destination sampling and bounded collision-checked congestion recovery; test intentionally crowded destinations separately so eliminating corner bias does not conceal avoidance failures. Preserve seed determinism and collision invariants, and compare meaningful trip/block outcomes, not just FPS. No teleportation, forced reservation expiry, silent retargeting solely to hide stalls, or watchdog. **Do not declare progress solved merely because the invariant check passes.** Review this finding and agree whether to fix the placeholder steering now or carry it as an explicit Phase 3 regression case before Phase 2.

Digest reconciliation: dense matched at tick 7800; 30 Hz at 3900; 60 Hz 1k and 5k matched at 7800 or 7801; 10k paced matched the raw tick 7800 digest; 120 Hz matched the deterministic replay at 15600 or 15603. The final stats sample is earlier than verification, not a reliable digest tick. Add exact verification tick to benchmark output when next touching benchmark tooling.

**Decision at the time:** automated measurement and correctness checks completed. Ordinary 1k workload and scaling were healthy; the dense progress limitation was a real observed issue, not a missed deadline or invariant failure. See the subsequently approved focused fix below.

## Boundary target reflection and congestion regression — 2026-12-25

After reviewing the dense results, the user approved reflecting only randomly generated out-of-bounds candidate destinations instead of clamping them to the same boundary coordinate. No change to live position integration, collision, static route planning, explicit setTarget behaviour, target decision cadence or worker ownership. The bounded candidate loop still validates static clearance and a legal route. Both axes use the same reflection helper; validated map dimensions and the bounded local trip length guarantee at most one fold per axis. Seeded repeatability is retained, but changed destinations intentionally change trajectories and digests compared with the old benchmark, so the earlier Colossus results are **pre-change baselines**, not results for the revised kernel.

A local controlled review (1000 movers, 100 m square, seed 42/7/123, 60 Hz, 7800 ticks) compared clamping, rejection and reflection. Up to 40 movers targeted the identical point in a sampled window of the original seed. Rejecting out-of-bounds destinations removed the point concentration but biased directions inward and reduced trips in these tests. Reflection removed the artificial boundary mass without forcing agents to move, teleport or abandon a blocked target. The production implementation was then re-run using the actual raw benchmark CLI (10 simulated seconds warm-up, 120 simulated seconds measured) on development hardware (Node v24.24.0). Outcomes:

| Seed | Clamp longest stop (s) | Reject longest stop (s) | Reflect longest stop (s) | Trips clamp → reflect | Blocked entity-steps clamp → reflect | Final moving, reflected |
|---:|---:|---:|---:|---:|---:|---:|
| 42 | 78.217 | 7.083 | 1.400 | 7657 → 7704 | 137083 → 54723 | 975 |
| 7 | 72.733 | 6.467 | 9.250 | 7323 → 7433 | 172329 → 106305 | 966 |
| 123 | 76.667 | 4.867 | 2.717 | 7136 → 7399 | 284916 → 72222 | 968 |

All nine experimental cases maintained valid clearance. Reflection reduced cumulative blocked steps from 594,328 to 233,250 (~61%) across the three fixtures, and increased completed trips from 22,116 to 22,536. No mover in these three reflected replays was continuously blocked for 10 seconds or more. Rejection actually has a lower worst stop across these three seeds (7.083 s versus 9.250 s), but reduced total trips to 20,310 and produced more cumulative blocked steps than reflection. These are deterministic scenario outcomes, not statistically general crowd guarantees. The actual production-code raw checks reproduced all three reflected outcomes; also checked 1000 movers on the 1 km map at the same duration, seed 42: final tick 7800, 1000 moved, 6,630 arrivals, zero blocked steps, failed plans or invariant violations. No new Colossus paced timing/throughput claim is made from development raw tests.

Three new tests in `test/kernel.test.js`:
- Controlled draws at each of four corners verify both reflected target coordinates, unchanged actor positions, valid clearance and rejection of an invalid explicit target.
- Exact previously failing dense reference seed runs 7800 ticks, samples invariants, detects identical random target coordinates, checks no failed plans, at least 7000 arrivals and no continuous stop ≥10 s. This is a named fixture guard, not a universal service-level guarantee.
- A deliberately occupied shared target: 16 movers approach the same stationary occupant. The test requires actual blockage, no arrivals through the occupant, unchanged explicit targets and bounded movement with clearance each step. After the fixture explicitly removes the occupant, at least one mover must complete a trip without bypassing collision. This checks a real contention case separately from random destination sampling; it does not guarantee clearance of every jam.

`npm test` on development machine: **14/14 passed** in ~4.0 s; the focused dense regression simulates 130 seconds in ~3.55 s. No new dependencies; no watchdog, no teleportation, no generalized avoidance or queue system. Actual shared-destination capacity/queues, door/portal bottlenecks, starvation/fairness and bounded collision-checked recovery are Phase 3 navigation/interaction regression cases. The user chose to correct the synthetic corner bias now and defer those broader algorithms. Post-change Colossus test suite confirmed by user-provided terminal output (2026-12-25): **14/14 passed, 0 failed**, total 1819.478 ms; dense 7800-tick regression 1503.925 ms; deliberate occupied-target test 14.938 ms. All three new tests passed. The terminal excerpt does not include a separately verified commit hash; it contains the updated test names introduced in 064dfec. No new paced workload timings or soak claims from this output. Inspect live browser clearance next; no repeat of the one-hour suite is warranted for this destination-only change. The subsequent foreground LAN/inference results and successful G check are recorded below.

## Post-reflection LAN and concurrent inference test — 2026-12-25

Source: the user's two B-panel JSON exports from the actual LAN client (Thinker/Firefox), build `064dfec` with reflection, Node v22.22.1 on Colossus. User identified first as LLM idle and second as chatting with GPT-OSS about quantum mechanics (active conversational inference). Matching world ID/revision 1, seed 42, 1,000 movers, 1 km square, worker mode, detailed profiling off, 60 Hz kernel / 30 Hz publication, one connected client, same reported graphics configuration (marker scale 3, interpolation/AA/grid enabled, pixel ratio 1). No raw logs, prompts, private addresses or host tokens committed.

Both exports contain 60 one-second reporting windows with nonempty client frame samples. Idle timestamps 17:50:55–17:51:54 UTC; active 17:56:59–17:57:58 UTC. Latest server ticks 41,583 and 63,407 imply about 11m33s and 17m37s of simulation elapsed since reset; same revision and advancing tick/trip counters are consistent with one ongoing run. The export is rolling, not a complete minute-by-minute recording of the whole session. LLM generation duty cycle, token rate, model GPU utilization, actual CPU clocks and exact camera equality were not measured; active label is user-reported conversational use, not an uninterrupted saturation workload.

| Metric | Idle | Active conversation |
|---|---:|---:|
| Valid server / client windows | 60 / 60 | 60 / 60 |
| Mean kernel step (ms) | 0.687 | 0.484 |
| Median window step p95 (ms) | 0.741 | 0.540 |
| Median window step p99 (ms) | 0.773 | 0.580 |
| Worst recorded step (ms) | 0.857 | 1.245 |
| Mean kernel tick rate (Hz) | 60.04 | 60.03 |
| Mean step duty (%) | 4.12 | 2.90 |
| Late / catch-up ticks | 0 / 0 | 0 / 0 |
| Max sampled scheduler debt (ms) | 0.128 | 0.088 |
| Mean owner publication rate (Hz) | 30.01 | 30.01 |
| Mean client receive rate (Hz) | 30.01 | 30.01 |
| Median / worst window inter-arrival p95 (ms) | 37 / 42 | 37 / 46 |
| Longest reported inter-arrival (ms) | 68 | 67 |
| Client sequence gaps / owner skips / transport skips | 0 / 0 / 0 | 0 / 0 / 0 |
| Maximum sampled outstanding ACKs / socket buffered bytes | 2 / 0 | 1 / 0 |
| Median client FPS | 60 | 60 |
| Median window frame p95 (ms) | 17.18 | 17.12 |
| Draw calls / triangles | 8 / 108,062 | 8 / 108,062 |
| Median whole AIsland process RSS (MiB) | 117.66 | 102.96 |
| Median owner heap used (MiB) | 10.66 | 5.35 |
| Final cumulative trips since reset | 36,618 | 56,148 |
| Final moved / blocked now | 1,000 / 0 | 1,000 / 0 |
| Cumulative blocked entity-steps / failed plans since reset | 0 / 0 | 0 / 0 |

Method: unweighted means or medians across per-window summaries. Median p95/p99 is **not** pooled percentile; maxima are max recorded per-window maxima. Memory is AIsland whole process RSS/owner heap, not machine totals or LLM memory. Final cumulative counts are from latest snapshot, not sums of windows. Client frame samples exist in all 120 windows, unlike the earlier preliminary 1k LAN run. All 1000 movers moved in every sampled tick. The two final tick counts differ by 21,824 (~364 simulated seconds) with 19,530 additional trips; cumulative no blocked steps or failed plans reported. These counters do not independently verify physical clearance; G invariant output is not part of these exports.

**Result:** observed real LAN service meets the proposed 1k timing, delivery and rendering targets in both conditions. No observed degradation from representative conversational LLM use; the active mean step was lower, but the sequential single-pair measurements cannot establish a causal speedup (clock behaviour, scheduling, workload and memory reclamation may differ). No timing/network/memory changes justified. No full-window GPU/CPU contention or production LLM-saturation capacity claim. Retain 60/30 Hz worker baseline. For Phase 1, accept the sampled extended LAN and preliminary concurrent-inference measurements; additional long soak is not warranted. The final live G clearance/identity check has since been confirmed below. A brief multi-client smoke can be deferred until multiplayer/transport changes warrant it.

## Final live clearance and identity check — 2026-12-25

After the extended LAN/conversational inference run, the user reported the G-menu result: `Clearance/identity check passed · 15a990c59d62`. The displayed digest prefix is recorded as supplied; exact verification tick and independent close-up visual inspection are not available. Together with the 14/14 Colossus tests and 120 valid sampled LAN windows, this satisfies the agreed Phase 1 live-state acceptance check. Do not conflate this with general navigation/crowd correctness or indefinite performance guarantees.

**Phase 1 accepted.** Freeze the current primitive simulation as the reference baseline, retain the known workload limitations and proportional testing policy. Phase 2 starts with shared at-grade road/sidewalk/lot geometry when authorized, not detailed assets or production NPC behavior.

## Acceptance gate completed on Colossus

- [x] Install with npm ci and launch successfully on Colossus.
- [x] Confirm pre-reflection npm test on Colossus (11/11).
- [x] Confirm updated npm test on Colossus (14/14 passed, ~1.82 s total).
- [x] Live LAN browser with 1k/5k/10k moving entities; obtain B exports, observe dense 1k fixture.
- [x] Live browser G clearance/identity check passed (user report, digest prefix 15a990c59d62); automated final clearance verified in all 36 pre-reflection benchmark runs and new regression tests. Separate close-up visual inspection not independently recorded.
- [x] Short LAN 1k baseline: ~60 kernel ticks/s, step p95/p99 below proposed timing targets, no recorded late steps.
- [x] Controlled repeated 1k loopback tests and 30-minute worker loopback soak: timing/cadence passed, no owner skips or recorded late ticks, maximum measured debt <0.19 ms on soak.
- [x] Short LAN 1k baseline: ~30 delivered snapshots/s, window inter-arrival p95 below 50 ms, no observed growing backlog, median client ~60 FPS.
- [x] Confirm sustained foreground rendering and delivery in the sampled extended LAN windows after reflection (60/60 windows with frames in each export; rolling history caveat).
- [x] Short 5k/10k stress and dense 1k LAN exports recorded; 10k delivery pressure noted.
- [x] Repeat representative raw, paced stress and dense tests under controlled conditions; larger counts not required to pass the 1k budget.
- [x] Review dense-crowd progress limitation with user; implement approved boundary target reflection and separate dense/shared-target regressions. Local verification and focused raw comparisons passed. Broader navigation/queue handling remains Phase 3.
- [x] Compare inline/worker at 1k; retain worker as default, inline as comparison mode.
- [x] Test 30/60/120 rates at comparable workload; revisit threading with heavier workloads. Retain 60/30 Hz worker baseline and inline fallback.
- [x] 30-minute 1k worker loopback soak: no sequence gaps, ongoing trips, final invariant check passes.
- [x] Inspect full soak JSON memory and queue trend: bounded observed buffers/ACK backlog and no obvious runaway memory leak, with benchmark retention caveat.
- [x] Repeat with actual LAN browser and representative inference idle/busy conversational workload; no observed degradation (not a saturation benchmark).

Outcomes and caveats reported to the user. Phase 1 complete; Phase 2 ready, awaiting implementation direction. No additional hour-long tests required.
