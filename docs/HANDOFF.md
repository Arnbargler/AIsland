# Handoff — 2026-12-25

## Project state

AIsland Phase 1 has been implemented from scratch. The predecessor is AIworld, audited at [commit 5ae53cfef03a81cdfe8d947b77dfd181ec623c11](https://github.com/Arnbargler/AIworld/tree/5ae53cfef03a81cdfe8d947b77dfd181ec623c11), the historical prototype, not a dependency. No old implementation or assets were imported.

The new repository now contains a Node.js single-writer typed-array kernel, generated or manually authored minimal map compiler, local swept collision and static rectangle detour, inline/worker runners, full binary WebSocket publication with bounded acknowledgement backpressure, Three.js instanced viewer, B/G panels, export, automated tests and raw/paced benchmark tooling. Default: worker mode, 1,000 movers, 1 km map, 60 Hz kernel, 30 Hz publication, port 8091 (explicit LAN bind). **Short real Colossus LAN tests pass the proposed 1k timing/delivery baseline; 30-minute loopback soak and repeated inline/worker comparison also passed. Final acceptance still open.** See [PHASE1](PHASE1.md).

The user explicitly chose a complete restart with Node.js and Three.js, efficient/multithread-ready/event-driven architecture, modular original designs and a world model ready for a later map editor. The first implementation goal agreed in discussion is 1,000 simple moving entities before a detailed house is created. Do not mistake traffic stress tests for final game scope: primarily buses/player travel, not necessarily autonomous car traffic.

The user has also selected the 1950s North American metropolis visual direction: a mix of concept options 1 (Streamline Moderne), 2 (Commercial Main Street) and 4 (International Style). Option 3 (Googie City) is not selected. See [Visual direction](VISUAL_DIRECTION.md) for the original image and design constraints. Streets/sidewalks stay simple and at grade, with no elevated roads or subways. This is a documentation/design decision only; Phase 1 acceptance and the development sequence are unchanged.

## Read in this order

1. Root [AGENTS.md](../AGENTS.md) and [README.md](../README.md).
2. [Lessons learned](LESSONS_LEARNED.md), [Vision](VISION.md), [Architecture](ARCHITECTURE.md).
3. [World/editor](WORLD_EDITOR.md) and [Design standards](DESIGN_STANDARDS.md), before choosing geometry/layout or data shapes.
4. [Performance](PERFORMANCE.md), [Testing](TESTING.md) and [Roadmap](ROADMAP.md).
5. Domain design docs as required: [visual direction](VISUAL_DIRECTION.md), [assets](ASSET_PIPELINE.md), [navigation](NAVIGATION.md), [NPC behaviour](NPC_BEHAVIOUR.md).

## Next authorized step

The user authorized building Phase 1 and pushing it to AIsland. The user deployed it on Colossus and supplied real LAN B exports at 1k/5k/10k and dense 1k. [PHASE1](PHASE1.md#colossus-lan-baseline--2026-12-25) records the results: mean kernel step 0.70/2.48/4.41/0.61 ms, no recorded late steps, median ~60 FPS, six skipped client updates at 10k only. The 30-minute worker loopback soak and three-repeat 120-second inline/worker comparison are complete: 54,000 snapshots/zero gaps/zero late ticks in soak, ~0.692 ms mean step, final valid true; all six A/B runs delivered 3600 frames and passed checks with near-identical compute costs. One digest discrepancy reproduced exactly at one extra tick, not a divergence. Retain worker as default and inline as fallback, revisit with heavier workloads. Full soak JSON now reviewed (1,784 windows): RSS 103.65→123.21 MiB, reclamation near minute 15, bounded owner buffers and fixed 2.05 MB hot state; benchmark retains its own measurement samples, no observed runaway leak; sampled outstanding ACK 0–1, buffered bytes always zero. Memory/queue acceptance for loopback complete. Next repeat dense case for at least two minutes and verify physical clearance/invariants, confirm long LAN performance, test 30/60/120 Hz and record actual inference load. See [PHASE1](PHASE1.md). Fix verified kernel, transport and client problems before adding world geometry. Do not begin Phase 2 without reviewing results with the user.

## Open decisions and caveats

- Initial 60 Hz step, 30 Hz publication, p95/p99 timing goals, exact road/lane widths, frontage grid, map size and vehicle/seat dimensions are provisional test hypotheses. Do not convert to permanent constants prematurely.
- Phase 1 pins Three.js and ws via package-lock.json. Choose persistence approach when relevant. User specifically wants Node.js and Three.js; no engine/platform migration. Start with simple built-in tools rather than an unnecessary framework.
- Source review identified lessons but did not reproduce old experiments; historical timing values are not clean AIsland benchmark results. Short development-machine tests and real Colossus LAN baselines exist; complete the repeated/soak acceptance measurements before claiming long-term stability or comparing the rewrite against AIworld.
- Do not implement speculative capabilities (economy, complex AI, production editor, generalized plugin system) before their milestones.
- Keep docs, tests and benchmark summaries current when code changes. This file records the next step and blockers at every handoff so a new agent can resume without requiring the project to be explained again.
