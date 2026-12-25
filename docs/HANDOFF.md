# Handoff — 2026-12-25

## Project state

AIsland begins as a documentation-only, independent repository. Its predecessor is AIworld, audited at [commit 5ae53cfef03a81cdfe8d947b77dfd181ec623c11](https://github.com/Arnbargler/AIworld/tree/5ae53cfef03a81cdfe8d947b77dfd181ec623c11). The predecessor is the historical prototype, not a code or asset dependency. Preserve it unchanged. No new engine, gameplay implementation, visual assets, live deployment or AIsland benchmark exists yet.

The user explicitly chose a complete restart with Node.js and Three.js, lessons from AIworld, efficient/multithread-ready/event-driven architecture, modular original designs, and a world model ready for a later map editor. The first implementation goal agreed in discussion is 1,000 simple moving entities before a detailed house is created. Do not mistake the earlier traffic stress test for final game scope: primarily buses/player travel, not necessarily autonomous car traffic. The user prefers resource-conscious authentic simulation and dislikes watchdogs/fixes that mask failures.

## Read in this order

1. Root [AGENTS.md](../AGENTS.md) and [README.md](../README.md).
2. [Lessons learned](LESSONS_LEARNED.md), [Vision](VISION.md), [Architecture](ARCHITECTURE.md).
3. [World/editor](WORLD_EDITOR.md) and [Design standards](DESIGN_STANDARDS.md), before choosing geometry/layout or data shapes.
4. [Performance](PERFORMANCE.md), [Testing](TESTING.md) and [Roadmap](ROADMAP.md).
5. Domain design docs as required: [assets](ASSET_PIPELINE.md), [navigation](NAVIGATION.md), [NPC behaviour](NPC_BEHAVIOUR.md).

## Next authorized step

The initial request authorized documenting the new project, not yet implementing the engine. Once the user authorizes Phase 1, build the smallest moving-entity slice in the new repo: basic deterministic simulation, simple authored flat map and collision obstacles, independent targets, compact state, tick and worker boundary, actual server/browser updates, instanced primitive rendering, meaningful profiling and reproducible benchmark commands. Run 1,000 first, then 5,000/10,000 to find cost scaling. Compare alternative kernel/transport threading on Colossus before selecting defaults. No asset creation or detailed editor UI in this phase.

## Open decisions and caveats

- Initial 60 Hz step, 30 Hz publication, p95/p99 timing goals, exact road/lane widths, frontage grid, map size and vehicle/seat dimensions are provisional test hypotheses. Do not convert to permanent constants prematurely.
- Choose actual dependency versions and persistence approach when relevant. User specifically wants Node.js and Three.js; no engine/platform migration. Start with simple built-in tools rather than an unnecessary framework.
- Source review identified lessons but did not reproduce old experiments; historical timing values are not clean AIsland benchmark results. Benchmark real Colossus and client after code exists; no measured improvement promised.
- Do not implement speculative capabilities (economy, complex AI, production editor, generalized plugin system) before their milestones.
- Keep docs, tests and benchmark summaries current when code changes. This file records the next step and blockers at every handoff so a new agent can resume without requiring the project to be explained again.
