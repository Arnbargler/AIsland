# Performance targets and measurement

Performance is a feature. All targets below are proposed acceptance criteria for the new engine, not measured AIsland results. Keep workloads, environment and output quality comparable.

## Hardware and workloads

Primary server: Colossus, Ryzen AI 9 HX PRO 370, 32 GB RAM, local inference on Intel Arc Pro B60 (24 GB). Desktop Three.js clients on LAN; retain the old low-power client goal. Hardware allocation and usable CPU headroom must be measured; do not assume every core is dedicated to the sim, especially while inference is active.

| Workload | Purpose |
|---|---|
| 1,000 simple independently moving entities | First required vertical slice, no houses or detailed characters |
| 5,000 and 10,000 primitives | Find scaling curve and saturation, not promised final resident capacity |
| Roughly 1,000–2,000 full residents with realistic schedules and a few hundred cars plus other vehicles | Intended finished-city planning scale, distinct from primitives; demographics may fluctuate naturally |
| 0 / 100 / 500 / 1,000 synthetic cars with residents | Compare traffic workloads; high counts are stress tests, not permanent city requirements |
| Dense local crowd / congested junction / shift changes / quiet night | Worst-case locality, transition bursts and sleeping/event-driven benefits |
| Several LAN clients, inference idle/busy | Real deployment test after single-client baseline |

**Current measured mobility checkpoint (2026-12-26):** [Colossus free-walking results](COLOSSUS_FREE_WALKING_2026-12-26.md) show 1.81/3.62/7.16/15.90 ms mean at 1k/2.5k/5k/10k with 550 vehicles and all four clearance passes. The 2.5k test exceeds the intended resident scale; the 10k stress case approaches the budget. Single-repeat raw headless data, not a full-life or LAN guarantee. User accepts the results and wants movement left alone for now.

## First milestone budgets (60 Hz kernel, 30 Hz publication)

Aim for p95 kernel step below 8 ms and p99 at or below 16.67 ms at 1,000 simple movers on Colossus, with sustained 60 ticks/sec over the measured window and no dropped physics steps. The goal leaves headroom for future features; it is a hypothesis to benchmark. Track kernel timing separately from scheduler delay and end-to-end latency. Target steady 30 delivered state samples/sec on an uncongested LAN with one client, p95 inter-arrival at most ~50 ms, no continuously growing backlog, and 60 FPS on the normal desktop with instanced primitives. Report actual age and gaps. Measure 30/60/120 Hz alternatives rather than blindly preserving the old rates. Larger stress tests may miss the budget: record where/why, not false pass claims.

## Instrumentation from the very first prototype

B = performance/stats (inspect), G = settings (change); should be independently open side by side. A compact summary is always sufficient; detailed profiling is opt-in, aggregated in fixed windows with bounded sample storage. Export readable UTF-8 text or structured JSON including build commit, timestamp, world seed, configuration, hardware/runtime, workload counts, FPS, timings and queue stats. Record baseline button and export later expand with traffic and route inspector fields. Profiling must not distort the result: compare instrumentation enabled/disabled. N resident roster and pink world markers (Shift+N), separate yellow vehicle markers later; visual debug is local, off when not requested.

See [step timing diagnostics](STEP_DIAGNOSTICS.md) for the opt-in B phase/CPU/GC measurements and interpretation of the observed slowdown. Keep profiling off when not diagnosing or explicitly benchmarking the extra cost.

Measure:
- Kernel actual tick rate, step mean/p50/p95/p99/max, lateness/debt, missed deadlines, catch-up, wall-clock duty and per-stage counts/times; main process/event loop delay and CPU time per thread where supported. CPU time is not the same as elapsed callback time.
- Active movers/decision evaluations/passive wakes, obstacle candidates, broad/narrow tests, allocations/GC and memory per entity.
- Worker submissions/completions/cancellations/stale results, queue wait and depth, compute vs handoff/copy time, round trip, saturation. Snapshot age, send/delivery frequency, skipped/coalesced updates, total encode/decode/network bytes and latency; never call a drop an optimization without disclosing quality.
- Client frame time percentiles and FPS, GPU duration where supported, instance/draw/triangle counts, visibility/LOD membership, animation work, upload bytes, memory. Distinguish CPU from GPU and simulation jitter from frame jitter.
- Domain outcomes (completed trips/activities, safe crossing grants, waiting time distribution, route failure classes, violations, collision/overlap invariants) to ensure speed-ups do not merely suppress activity.

## Experiment rules

For each optimization choose one change; keep seed, run duration, route/intent input, population, simulated time, graphics/camera and machine fixed. Warm up, repeat at least three times (prefer five); log median and distribution, not one screenshot. Benchmark headless kernel and real browser/network together. Compare same completed work, tick/collision correctness, snapshot rate/age, workload and RAM, not just average update cost. Toggle isolated alternative implementations where useful; remove failed experimental branches rather than accumulating permanent checkboxes and duplicate logic. Keep useful accepted optimizations, not masking layers.

Start with a spatial uniform grid chosen by object sizes/distribution; measure coarse and fine query candidate counts and total amortized costs. Use separate appropriate indexes if needed, never change collision safety to make a broad-phase number look better. Introduce parallel work only if its independent work exceeds scheduling/copy overhead. If overloaded, report the condition and preserve correctness; do not add watchdogs to conceal it. See [Architecture](ARCHITECTURE.md) and [Testing](TESTING.md).
