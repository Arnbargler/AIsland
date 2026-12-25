# Roadmap: build a foundation before the town

Advance one measured vertical slice at a time. This is the proposed order, not approval to implement every later feature without discussing it.

| Phase | Build | Gate before expanding |
|---|---|---|
| 0 — foundation documents | Lessons, ownership, map/compiler contract, modular standards, tests, performance plan | User reviews the clean-slate approach; no old code/assets copied |
| 1 — 1,000 moving primitives | Node simulation kernel, typed hot state, stable IDs, deterministic tick, minimal flat authored world and compiler, simple target movement, spatial queries and collision, WebSocket publication, Three.js instancing, basic B/G and export | Determinism, correct movement/collision, 1k on Colossus at sustained target cadence, measured server/network/render costs and 30-minute soak; inspect scaling at 5k/10k |
| 2 — world geometry | Terrain/roads/lots primitives, pedestrian and vehicle envelopes, actual logical intersections, turns, curb/crossing placement, map round-trip | One shared compiler; generated and manually authored fixtures pass identical validation; mixed vehicles turn/pass; no blocked doorway or road/lot overlaps |
| 3 — navigation and interaction | Coarse/local route hierarchy, async route worker, entrances and interior transitions, safe avoidance, reservation/slot state | Route/portal correctness, no oscillatory mutual waits in reference cases, no hidden teleportation; profile dense stress |
| 4 — modular asset kit | Original building/furniture modules and a tiny set of proof buildings (e.g. house, park, shop), lighting, visual LOD; original character rigs and locomotion | Every chosen building variant and orientation is accessible; render/collision/nav agreement; visible animation and lighting with measured client cost |
| 5 — residents | Home/bed/needs, daily schedule, sleeping/event-driven actions, work/shift/activities, personality, animals, basic roster and inspection | 1k representative residents, complete daily cycles, capacity and interruption correctness, 48 simulated hours of soak plus live server measurements |
| 6 — traffic/public transport | Cheap shared driving controller, mixed traffic stress, signals, compact bus and stops, bus routes/boarding; player travel | Physical envelopes and crossings proven; modest bus service works; extreme test counts measured without changing ordinary world behaviour |
| 7 — authoring UI | Future island editor: draw/curve roads, build lots and add/rotate buildings, intersections/signals, route drawing, preview/undo, validated generation/apply | Uses exactly same authored format/compiler and catalogue; saved and regenerated world matches; failed edits leave current island intact |
| 8 — richer simulation | Additional building designs and public services, relationships/memory, NPC/player conversation, asynchronous LLM and Boss, later persistence/expanded multiplayer | Each mechanic has a budget, tests and observed healthy outcomes before the next |

Phase 1 is deliberately **not** an NPC life simulation. No animated human rigs, no detailed house, no transit, no full editor, no LLM. Use new primitive geometry and a tiny authored schema; avoid implementing all the future subsystems just to claim the architecture exists. A headless kernel is insufficient on its own: demonstrate independent motion in the browser receiving server ticks and show actual publication performance.

Threading order: define and prove single-writer kernel boundary in Phase 1; compare in-process versus simulation worker with transport on main thread. Design publication as compact revisioned state from the start. Add independent generation/compiler and route workers when they have actual work. Measure each boundary before complicating it. Never partition collision/reservations across independently mutating workers simply to use more cores.

If a milestone misses budget or correctness, stop expansion and profile the bottleneck. Record the finding and tradeoff in the repo; revise provisional architecture when evidence justifies it. Do not stack emergency patches to preserve obsolete designs. No watchdogs to cover unresolved stalls.
