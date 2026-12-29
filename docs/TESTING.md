# Testing and benchmark strategy

Every feature begins with a reproducible test case and observable outcomes. Use built-in Node test tools where adequate; prefer deterministic headless tests plus a thin actual browser/LAN test. Maintain named seeds and fixtures in source control. Do not commit large private profiling logs.

## Incident replay

Run `node --test test/replay*.test.js` and the [Thinker capture check](REPLAY.md#capture-on-thinker) when changing an external control or how the owner handles resets. Check both inline and worker modes. Verify a matching digest at the capture tick, unchanged live state, rejection of invalid files, correct ordering of same-tick commands and exclusion of secrets. A partial run must never claim a final match.

## Phase 1: simplest moving island

- A small flat bounded world definition (no detailed art), generated from a seed; compile reusable static boundaries and several primitive obstacles. Use simple circles/capsules (or comparable cheap horizontal footprint) and independent movement targets.
- Fixed step with integer ticks; deterministic target selection, actual nonzero movement and local collision avoidance. Seed positions without overlap; ensure target locations are reachable; choose new targets upon arrival. Use clearance-safe boundary handling, not wrapping/teleporting through obstacles.
- Tests: spawn N unique stable IDs and verify valid positions; run same seed/input twice and compare state digest (exclude wall-clock telemetry); assert finite state, bounded positions, motion consistent with dt and no illegal overlap/tunnelling; verify targets progress/arrivals and no silent stalling; remove/reinsert an entity and reject stale handles. Exercise dense and sparse distributions, blocked position/alternate path, boundary and high-speed cases. Avoid an all-pairs production scan; exhaustive verification is allowed in small correctness fixtures.
- Regression: random-walk destination reflection, four controlled corner draws, 1000 movers in the 100 m seed-42 fixture (7800 deterministic ticks, arrivals/clearance and max continuous stop), plus deliberately occupied shared destination with unchanged assigned targets and safe progress after the occupant leaves the fixture. Preserve these distinct cases when implementing Phase 3 queues, portals and local recovery; do not conflate fixing artificial sampling bias with general congestion recovery.
- Headless benchmark at 1k/5k/10k, fixed seed, same workload, warm-up, at least two-minute measured runs with actual pacing, several repetitions. Also run a faster-than-real-time deterministic kernel benchmark to measure raw costs. Record actual step distribution and correctness. A large stress case need not pass the 1k goal.
- Browser vertical slice: one instanced representation per mover with authoritative network state, basic input/camera and observable stats/export. Test ordered snapshots and revision, resync/disconnect, slow receiver/backpressure, transfer buffer ownership; do not silently lose reliable events. Measure network and frame service level. Validate an actual browser on Colossus/LAN before declaring the gate met.
- Soak at 1k for at least 30 minutes with stable work; check memory after warm-up, no unbounded queue growth, clocks or corrupt state. Record benchmark command, seed, configuration and raw/summary result.

## Future regression suites

| Suite | Core fixtures and assertions |
|---|---|
| World/editor | round-trip authored schema, same compiler for generated and manual map; unique stable IDs; compiler repeatability; invalid edit rejection; stale worker result; atomic revision changes; road/lot/portal geometry aligned |
| Modular assets | joins, openings, rotations, ground and floor datum, road frontage/driveway fit; no collision obstacles in intended approaches; enough real slots rather than declared capacities |
| Navigation | doorstep and reverse exit, park bench, door/stairs/elevator, narrow aisles and moving blockers; local detour progress without oscillation, no protected transition skipped |
| Traffic | oncoming cars/buses on straights and bends; compatible right/left turn at T and four-way, red/green transition with occupied junction, stop before crosswalk, downstream blocked, starvation/fairness; pedestrian/pet by passing and stopped cars |
| NPC lifecycle | sleep/sit with wake deadline, needs threshold, role/shift handoff, interruption and resumption, closure/full venue rejection and safe departure, no roadside chats; personality extremes and reproducible choice |
| Transit | route closure and ordered stops, boarded riders relative to moving vehicle, slot contention, disembarkation/door clearance and off-road wait classification |
| Network/workers | stable IDs and revisions, queue pressure, cancellation, ordering/delta baselines, slow/disconnected client, worker termination and explicit failure recovery |

Run later population soaks over at least 48 simulated hours, also a real extended-duration load test; cover rush transitions, service closure across midnight and varied actual activity. Collect failed/planned/completed activities and waiting distributions so tests cannot pass by silently freezing actors.

## Proportional validation (agreed 2026-12-25)

The long Phase 1 benchmark suite establishes a milestone baseline, not a mandatory procedure for every edit. Routine tests should remain quick. Choose validation according to what changed and what can regress:

| Change | Normal validation |
|---|---|
| Colour/texture, cosmetic facade or lamp | Visual smoke; measure rendering if resource cost changed materially |
| New building/lot | Targeted geometry, accessibility, capacity, editor and rendering checks |
| UI | Relevant functional smoke/regression |
| NPC action or schedule | Targeted deterministic behavioural tests |
| Navigation/collision | Relevant deterministic fixtures, progress/clearance and focused dense stress checks |
| Major kernel/data-layout/ownership change | Controlled before/after benchmark on affected workloads |
| Significant memory, threading, network/queue or lifecycle changes | Appropriate extended soak plus focused regression/measurement |
| Milestone acceptance | Representative integrated regression and performance baseline; extend soak when risk warrants |

Run routine fast automated regression tests before committing relevant code. Re-run the particular benchmark affected by a meaningful change, not the entire one-hour suite by default. Docs-only changes need links/content validation rather than simulation soak. Never hide correctness failures to obtain better timings.

## Gates and implementation discipline

Regression tests check behaviour/invariants; time thresholds can be machine-specific benchmark gates rather than flaky CI assertions. Each pull request or commit documents expected changes, test results, known gaps and measured before/after on relevant workload. Compare state digest where deterministic; when algorithms intentionally alter trajectories, compare specified invariants and meaningful outcome distributions. Test option-off against baseline. No unexplained behaviour changes in a performance-only patch. No teleporting or watchdog recovery as a substitute for finding a bug. Start small; scale only after correct results.
