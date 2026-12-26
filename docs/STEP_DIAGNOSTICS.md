# Step timing diagnostics (2026-12-26)

## Motivation and evidence

The user observed a brief slowdown followed by visible acceleration, both before and after the walking-corner chamfers. The existing owner runner uses fixed simulation ticks and repays wall-clock debt as fast as it can (up to four due ticks per pump, not a 4× rate limit). No catch-up, timestep, rate, scheduling, movement, activity, traffic or geometry policy is changed here. The user explicitly requested observation before deciding whether any timing change is wanted.

Colossus B export on scheduler-only commit 4df6589, seed 42, 10,000 Sims, distributed 500 cars / 100 buses, 50 shops, 64 homes, residents/activities/recovery on, 60 Hz target. Selected consecutive windows:

| Stage | Actual ticks/s | Mean step (ms) | Debt (ms) | Owner CPU / elapsed window | Nearby candidates (last tick) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Normal | 60.4 | 11.54 | 0 | 72.6% | 13,385 |
| Slowing | 54.2 | 16.06 | 101 | 88.8% | 13,483 |
| Slowest | 48.7 | 20.27 | 303 | 99.3% | 13,115 |
| Slowing | 50.9 | 19.32 | 459 | 99.0% | 13,563 |
| Slowing | 54.4 | 18.05 | 557 | 98.7% | 13,235 |
| Catch-up | 93.6 | 9.07 | 0 | 86.6% | 13,904 |
| Normal | 59.9 | 11.43 | 0 | 71.4% | 13,402 |

The worst window contained 1,054 ms of step wall time and 1,059 ms of owner-thread CPU over 1,067 ms of real time. Near-full CPU usage suggests simple descheduling alone is unlikely to explain that window, although window CPU includes other owner work and the measurements do not identify which computations expanded. Last-tick candidate counts are not full-window workload measurements. CPU frequency, cache/memory contention, extra computation, GC, JIT and combinations remain hypotheses rather than established causes.

## Use

Open **B → Step timing diagnostics → Detailed timing (server-wide)**. The existing G detailed step samples setting controls the same option; no reset required. It is off by default, or enable from startup with `--profile=1`. This changes collection only, not authoritative state. Existing trusted-LAN/optional host-token policy applies. State is shared by connected browsers; the latest stats and hello synchronize the checkboxes.

Run the usual workload (ideally same seed/counts and client graphics). When the slowdown/catch-up happens, click **Export JSON** promptly, preferably while the tab is foregrounded. The browser retains the latest 60 sampled stats windows, not a complete indefinite log. Export once more while the sim is behaving normally for context. No new long soak is required.

## What is measured

- **Exact elapsed phase timings on every profiled step:** setup (traffic begin-tick and recovery scheduling), activity timer advancement, full pedestrian loop (including arrival callbacks, movement and decisions), and vehicle update. Means, percentiles and maxima are measured per profiled tick including zero-work ticks. These are wall-clock scopes, not separate CPU clocks; inclusive phases can contain off-CPU delays, GC and instrumentation. Their sum is close to the detailed step wall time, with a small measurement remainder.
- **Nested inclusive timings:** local recovery decision calls, street route searches and local trip selection. Counts and per-step aggregate timing distributions (not per-call latencies). These overlap the coarse parent phases and can overlap each other; **do not add them to the total**. Cheap ordinary progress/yield handling outside scored decision calls is included in the pedestrian loop, not in the local decision subsection. Primitive-mode route selection is included in its pedestrian loop, not the street-only route subsections.
- **Sampled pedestrian physical clearance:** deterministic changing subset of approximately one in 32 actor visits per tick. Only the clearance portion of `Kernel.tryMove` and the read-only `PedestrianRecovery.probe` are timed (corridor/static/traffic/swept-circle checks as actually invoked; excludes position updates, separate retreat/memory direct checks and vehicle-only clearance). The estimate scales observed clearance time by actor visits/sample count and divides by profiled steps. This is a rough estimate, not an exact full collision subsystem timer: uneven crowd concentration, small populations or a pause during a sampled check can distort it. Export includes real sample counts and unscaled time. The selector uses a high-bit tick hash, no simulation RNG draws, and avoids phase-locking against staggered look-ahead timers.
- **Work:** mean/percentiles/max of the real pedestrian grid candidate count across profiled steps, plus candidate/moved/blocked counts on the actual worst measured tick. This is not an all-pairs scan and does not add collisions or decisions.
- **Step owner CPU vs elapsed:** `process.threadCpuUsage` at step boundaries when available (including Colossus's Node 22.22.1). Non-CPU time is the nonnegative difference, not a direct OS scheduler trace. CPU time includes executing GC on that thread, and CPU frequency/cache changes can increase CPU elapsed without increasing work. Older runtimes without the API return null, never process-wide CPU presented as thread CPU.
- **Publication:** existing snapshot encode mean/p95/max; existing handoff, host loop, delivery and browser timings remain unchanged. Stats building is measured separately outside the step.
- **GC:** optional `PerformanceObserver` on the simulation owner isolate. Count, total and longest duration of GC events observed since the previous report; keep only eight longest event timestamps, durations and native kinds. Drain queued records at report. GC notifications can arrive after an event; use actual event timestamps rather than assuming each event belongs to the reported step or window. GC outside a step also counts. This is not a process-wide GC timeline.
- **Worst step:** actual tick and monotonic start/end times, paired elapsed/CPU/non-CPU, phase breakdown, sampled clearance work and candidate/mover/blocked counts for the same tick. Compare GC timestamp intervals with this interval (same owner performance clock), including neighbouring windows.

All details are in `server.diagnostics` and `windows[].server.diagnostics` in B export (schema 1 for the nested diagnostic record). Existing `stepSamples` remain available while profiling. On toggle-on, the first diagnostic window can be partial; `steps` and `windowStartMs`/`windowEndMs` describe the diagnostic data, not necessarily the entire existing stats window. Profile-off omits diagnostic records. World resets replace the observer and clear diagnostic state. Earlier standard B/benchmark fields are unchanged; existing paced bench enables the profile option, and now includes the new measurements, so do not treat those timings as profiling-off measurements.

## Interpretation

If slow steps have high non-CPU time, look for owner-thread interruption/wait or other system contention; if both wall and CPU rise, look at which measured phases and work counts grew, and consider CPU frequency/cache/memory or GC if work counts did not rise. Check publication cadence and transport if the browser stutters while server steps remain normal. A GC event coinciding with a spike is evidence to investigate, not proof that GC alone caused it. Do not optimize anything until we know more.

## Implementation / removal

`src/server/step-diagnostics.js` owns all measurement, samples, GC observer and summaries. `Runner` owns its lifecycle and attaches it to `Kernel.timing` only when profiling. Kernel phase hooks, sampled clearance hooks and timed nested street/decision calls are observation only. Disable via B or G to remove timer reads and GC observation from the hot loop; the disabled path retains lightweight guard checks and method wrappers. Delete optional timing hooks and diagnostic UI if removing permanently. No shared mutable state, new workers, polling loop, dependencies, changes to RNG or movement arbitration.

## Validation

All **116/116** automated tests passed locally (45.6 s, Node 24.24.0). Targeted tests compare complete authoritative digests and outcomes with and without the profiler, verify toggles preserve tick/revision/deadline and clear/reset observations, and exercise stats delivery in both inline and worker modes. Forced-GC smoke with Node `--expose-gc` also delivered an actual GC record. Timing thresholds are not CI assertions. Colossus/LAN visual and slowdown evidence is still needed.

Short matched development raw comparison, each run in a fresh Node 24.24.0 process, seed 42, 1 km, 10k Sims, 50 shops / 64 homes, distributed 500 cars / 50 buses, residents/activities/recovery enabled, 60 Hz, 300 warm-up ticks then 300 measured ticks (5 simulated seconds each). Previous build is exact tree of 0f88a3e. No pacing, rendering or network, no artificial GC during the measured run.

| Build / profiling | Mean step, repeat 1 (ms) | Mean step, repeat 2 (ms) | p95 range (ms) |
| --- | ---: | ---: | ---: |
| Previous build | 32.81 | 36.37 | 48.13–55.78 |
| New, disabled | 33.00 | 38.89 | 49.60–53.86 |
| New, enabled | 33.80 | 34.41 | 47.92–53.79 |

All six runs passed actual clearance/identity checks, gave exactly 356 arrivals and 1,672 currently blocked at tick 600, and produced the same authoritative digest `f87b48f2fd18e320ea35556218acb40605a456b6399b73865524f6691b4868f7`. Enabled runs sampled 93,752 / 3,000,000 actor visits and 102,946 clearance calls each. Run-to-run timing variation is substantial on this development host; do not claim a precise overhead percentage, faster algorithm or Colossus capacity result. The measurements show no consistent large cost in this short comparison, not zero overhead. Keep diagnostics optional.
