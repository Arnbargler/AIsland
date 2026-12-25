# AIsland

A browser-first living island simulation, built from a clean slate with Node.js and Three.js.

AIsland is AIworld's successor, not a fork. AIworld taught us how to simulate a town; this project is our opportunity to design the engine, world and assets together. The [original project](https://github.com/Arnbargler/AIworld) remains the playable prototype and historical reference. **No old implementation code, models, textures or other assets are being imported.**

## Current milestone: 0 — architecture and lessons

This repository initially contains design documents only. The first implementation milestone is a simple, deterministic simulation with **1,000 independently moving entities**, benchmarked without detailed buildings or characters. Then test 5,000 and 10,000 as stress cases. A stable simulation is more important than an attractive demo with a weak foundation.

The future island editor is a first-class architectural constraint, not a first-milestone feature. Generated and manually authored maps will use the same versioned world definition, asset catalogue, geometry compiler and validators. Build assets from reusable wall, window, door, roof, stair and furniture modules; design lots and vehicle envelopes together with the streets.

## Start here

| Document | Purpose |
|---|---|
| [AGENTS.md](AGENTS.md) | Mandatory development rules and boundaries |
| [Vision](docs/VISION.md) | Goals, intended world, gameplay and scope |
| [Lessons learned](docs/LESSONS_LEARNED.md) | Audit of AIworld and evidence from its experiments |
| [Architecture](docs/ARCHITECTURE.md) | Entity data, clocks, phases, workers and networking |
| [World and map editor](docs/WORLD_EDITOR.md) | Canonical editable map schema and generation/compiler pipeline |
| [Design standards](docs/DESIGN_STANDARDS.md) | Road, lot, building, vehicle and interaction contracts |
| [Modular asset pipeline](docs/ASSET_PIPELINE.md) | Reusable parts, manifests, validation and rendering |
| [Navigation](docs/NAVIGATION.md) | Routes, portals, local avoidance, traffic and transit |
| [NPC behaviour](docs/NPC_BEHAVIOUR.md) | Event-driven actions, personality, daily life and AI |
| [Performance](docs/PERFORMANCE.md) | Target hardware, budgets, metrics and experiment rules |
| [Testing](docs/TESTING.md) | Reproducible simulation, geometry and soak tests |
| [Roadmap](docs/ROADMAP.md) | Ordered milestones and acceptance gates |
| [Handoff](docs/HANDOFF.md) | Current status and the next authorized step |

## Principles

- One authoritative simulation; clients render and send validated intentions.
- Compact, data-oriented hot state; infrequently used records stay cold.
- Fixed simulation ticks, event-driven activity decisions, bounded work and measured parallelism.
- Multithread where work can genuinely run independently. Do not put mutually dependent mutable simulation state on separate threads.
- One source of truth for terrain, roads, lots, collision, navigation and visual placement.
- Prefer original, reusable low-poly assets, tasteful architectural variety and inexpensive rendering.
- Measure the real system on Colossus, including snapshot delivery, not just browser FPS.
- Actual emergent behaviour, not teleporting actors or watchdogs that conceal broken logic.

Exact numbers and schemas marked **proposed** are starting hypotheses, not unchangeable requirements. Validate them in the relevant milestone. The documentation records the intended architecture; it does not claim a working engine yet.
