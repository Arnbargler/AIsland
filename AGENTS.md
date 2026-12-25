# AIsland development guidance

Read [README.md](README.md), [docs/HANDOFF.md](docs/HANDOFF.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/LESSONS_LEARNED.md](docs/LESSONS_LEARNED.md), [docs/ROADMAP.md](docs/ROADMAP.md) and the domain documents relevant to the assigned milestone. Keep the handoff current after each verified milestone. User instructions take precedence over proposed design values.

## Non-negotiable project rules

- Clean-slate implementation. Do not transplant AIworld source, assets, schemas, compatibility layers or its per-building special cases. Study it to understand lessons and regression scenarios; write new implementations and original assets.
- Browser-first; Node.js server, vanilla JavaScript ES modules, Three.js client, native HTML/CSS. Keep the server headless and independent of Three.js or DOM APIs. Prefer built-in APIs; justify extra dependencies, use a lockfile and serve dependencies locally.
- Build the first 1,000-moving-entity test before detailed houses, roads with finished art, elaborate avatars, or LLM integration. Test larger synthetic populations; do not promise those counts as production capacity.
- Design the world definition for a future island/map editor now. Both procedural generation and editing must use the same serializable description, compiler, spatial/layout rules and validators. Stable authored IDs, schema versions and deterministic seeded generation; no array-position IDs or render-mesh identity in game state.
- Modular asset catalogue: one manifest/registration point and reusable parts with explicit geometry, collision, navigation, interaction, lot/road anchors and capacity metadata. Derive all representations from the same local transform. Do not create type-specific generator/editor/renderer/controller glue when a data-driven capability can do it.
- Follow the [approved visual direction](docs/VISUAL_DIRECTION.md): a 1950s North American metropolis mixing Streamline Moderne, Commercial Main Street and International Style with comparable low-poly resource targets. Simple at-grade roads and sidewalks; no elevated roads or subways. Keep style separate from simulation geometry/capacity and do not advance the art milestone prematurely.
- One metre per unit, Y up, X/Z horizontal. Coordinate transforms and height interpolation must agree with the rendered surfaces and the compiled collision/navigation geometry.
- One writer per authoritative state field. Use data-oriented hot arrays and indexes, event-driven deadlines, bounded jobs, deliberate worker ownership, compact handoffs and revisioned immutable reads. Measure worker scheduling/copy costs and actual update delivery; no automatic worker-per-entity or speculative shared mutable writes.
- Movement and physical collision stay live and coherent. No watchdogs that teleport, skip protected route edges, force seats, expire live reservations to unblock traffic, or mask simulation freezes. Natural, collision-checked recovery and explicitly failed/cancelled actions are permitted. Distinguish legitimate congestion from a dependency cycle.
- Do not reduce simulation fidelity silently for optimization. Keep client rendering LOD independent of server behaviour. A/B a change against the same workload; preserve ordering/behaviour for exact optimizations and document intentional behavioural tradeoffs.
- G = settings/experiments; B = opt-in stats/profiling and full text export; N = resident observation when introduced. Server settings are host-authorized. Preserve readable diagnostics and avoid always-on detailed profiler overhead.
- Use automated deterministic tests and reproducible performance fixtures. Establish baseline and target before optimizing. Report failures, missing visual/LAN validation and assumptions honestly. See [TESTING](docs/TESTING.md).
- Keep the service runnable on Colossus over LAN. No secrets, machine-specific private endpoints, personal data, OS changes or public exposure by default. Do not include generated build output, node_modules, local saves, logs or third-party assets without provenance.
- Prefer small vertical slices. Stop at milestone acceptance; do not implement later gameplay, editor UI or speculative abstractions without user approval. Record significant architecture decisions and why; replace obsolete design notes rather than accumulating contradictory instructions.

## Review checklist

Does the change preserve one source of truth, clear ownership, deterministic tests, measured performance, modular extension, and the intended gameplay? Is it cheaper and simpler than the alternative? Update relevant docs and run tests before committing. Push only the requested repository/branch; never modify AIworld as part of AIsland.
