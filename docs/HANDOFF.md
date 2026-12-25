# Handoff — 2026-12-25

## Project state

AIsland Phase 1 has been implemented from scratch. The predecessor is AIworld, audited at [commit 5ae53cfef03a81cdfe8d947b77dfd181ec623c11](https://github.com/Arnbargler/AIworld/tree/5ae53cfef03a81cdfe8d947b77dfd181ec623c11), the historical prototype, not a dependency. No old implementation or assets were imported.

The new repository now contains a Node.js single-writer typed-array kernel, generated or manually authored minimal map compiler, local swept collision and static rectangle detour, inline/worker runners, full binary WebSocket publication with bounded acknowledgement backpressure, Three.js instanced viewer, B/G panels, export, automated tests and raw/paced benchmark tooling. Default: worker mode, 1,000 movers, 1 km map, 60 Hz kernel, 30 Hz publication, port 8091 (explicit LAN bind). **Short real Colossus LAN tests pass the proposed 1k timing/delivery baseline; 30-minute loopback soak and final automated suite completed (11/11 tests, 36/36 valid final states). Dense boundary-target bias corrected with reflection; updated 14/14 tests pass locally and on Colossus. Final acceptance still open.** See [PHASE1](PHASE1.md).

The user explicitly chose a complete restart with Node.js and Three.js, efficient/multithread-ready/event-driven architecture, modular original designs and a world model ready for a later map editor. The first implementation goal agreed in discussion is 1,000 simple moving entities before a detailed house is created. Do not mistake traffic stress tests for final game scope: primarily buses/player travel, not necessarily autonomous car traffic.

The user has also selected the 1950s North American metropolis visual direction: a mix of concept options 1 (Streamline Moderne), 2 (Commercial Main Street) and 4 (International Style). Option 3 (Googie City) is not selected. See [Visual direction](VISUAL_DIRECTION.md) for the original image and design constraints. Streets/sidewalks stay simple and at grade, with no elevated roads or subways. This is a documentation/design decision only; Phase 1 acceptance and the development sequence are unchanged.

## Read in this order

1. Root [AGENTS.md](../AGENTS.md) and [README.md](../README.md).
2. [Lessons learned](LESSONS_LEARNED.md), [Vision](VISION.md), [Architecture](ARCHITECTURE.md).
3. [World/editor](WORLD_EDITOR.md) and [Design standards](DESIGN_STANDARDS.md), before choosing geometry/layout or data shapes.
4. [Performance](PERFORMANCE.md), [Testing](TESTING.md) and [Roadmap](ROADMAP.md).
5. Domain design docs as required: [visual direction](VISUAL_DIRECTION.md), [assets](ASSET_PIPELINE.md), [navigation](NAVIGATION.md), [NPC behaviour](NPC_BEHAVIOUR.md).

## Next authorized step

The user deployed Phase 1 on Colossus and supplied short real LAN exports, 30-minute loopback soak, repeated 1k A/B comparison and the final raw/paced suite. See [Phase 1 results](PHASE1.md) for all verified data. Final suite: 11/11 regression tests, 36/36 valid final states, 27 paced runs/97,199 frames with zero reported late ticks, gaps or owner skips. Keep worker default, inline fallback and 60 Hz physics / 30 Hz publication. Median worker mean step at 1k/5k/10k: 0.712/2.601/4.650 ms. Both threading modes sustained the measured rates; inline has modestly lower heavy-workload compute and RSS, worker isolates owner from transport. Raw/loopback do not measure real LAN rendering or inference load.

**Dense finding and fix:** original 1k/100m seed 42 had a 78.2 s maximum stopped time, 48 blocked at tick 7800, many targeting an identical clamped corner. User approved reflection of random candidate destinations only, retaining safety and existing steering. Three seeds now show 1.4/9.25/2.72 s worst continuous stops (none ≥10 s), ~61% fewer cumulative blocked entity-steps across the three; actual production-code raw replay checked the same outcomes locally. Expanded suite 14/14 passed locally and on Colossus (1.819 s total, dense regression 1.504 s, deliberate occupied-target regression 14.938 ms), with separate occupied shared-destination regression. No live position reflection, watchdog, forced replan or dependency added. Earlier Colossus data are pre-fix baselines. Post-change npm test on Colossus is confirmed from user terminal output; now complete foreground extended LAN test with physical scale/G clearance and actual idle/busy inference load; brief multi-client smoke if practical. Real queues, reservation/portal capacity and starvation/fairness remain explicit Phase 3 navigation regression cases. Review evidence with user before Phase 2; short targeted tests only for this change, not the complete hour-long benchmark again.

## Open decisions and caveats

- Initial 60 Hz step, 30 Hz publication, p95/p99 timing goals, exact road/lane widths, frontage grid, map size and vehicle/seat dimensions are provisional test hypotheses. Do not convert to permanent constants prematurely.
- Phase 1 pins Three.js and ws via package-lock.json. Choose persistence approach when relevant. User specifically wants Node.js and Three.js; no engine/platform migration. Start with simple built-in tools rather than an unnecessary framework.
- Source review identified lessons but did not reproduce old experiments; historical timing values are not clean AIsland benchmark results. Short development-machine tests and real Colossus LAN baselines exist; repeated automated and loopback soak measurements are complete, but extended LAN/inference measurements and physical browser inspection remain before acceptance. Avoid claiming indefinite stability or like-for-like speedups against AIworld.
- Do not implement speculative capabilities (economy, complex AI, production editor, generalized plugin system) before their milestones.
- Keep docs, tests and benchmark summaries current when code changes. This file records the next step and blockers at every handoff so a new agent can resume without requiring the project to be explained again.
