# Lessons from AIworld

Historical source audit: [AIworld main at 5ae53cf](https://github.com/Arnbargler/AIworld/tree/5ae53cfef03a81cdfe8d947b77dfd181ec623c11), December 25, 2026. Read the architecture, handoff, behaviour, building, furniture and interaction documentation, generator/editor, routing/traffic, NPC decision, networking and test code. These are lessons and design intent, not permission to copy the implementation or assets.

## What to carry forward

| Observation in the prototype | AIsland response |
|---|---|
| World generation, manual editing, geometry and collision evolved independently; adding a building required registering it in many systems. | One canonical map definition and compiler; catalogue-driven capabilities/placement/slots; derived data built consistently. |
| Curbs, intersections, crosswalks and vehicle turning envelopes did not always agree; sharp turns and long buses blocked one another. | Test dimensions and swept turns before designing vehicles or detailed lots; derive nav, collision and render geometry together. |
| Doorsteps, park benches, stairs, furniture contact points and departures sometimes blocked routes. | Test both directions through every portal and each interaction approach/exit. Separate contact anchor, facing, clearance and actor root. |
| Repeated oscillation around vehicles and static objects created mutual waits. | Reuse one coherent avoidance concept for humans and animals, with committed safe detours and verified rejoin. No teleporting or watchdog escape. |
| A broad junction closure radius worked experimentally but sometimes detected indoor occupants or idle visitors; stationary pedestrians could jam an entire intersection. | Use actual conflict geometry and safe waiting regions; broad shutdown is optional investigation, not the default. |
| FIFO movement grants unnecessarily blocked safe compatible turns; a phase could remain all-red when a vehicle never cleared the intersection. | Compatible swept movement reservations, safe exit capacity, priority for committed traffic and time-based signals with separate collision safety. |
| Conversation on the road made NPCs block traffic. Some repeated visits to full/closed venues stranded them at the entrance. | Gate NPC-to-NPC social encounters by safe position; remember rejected destinations briefly, choose meaningful alternatives and validate departure. |
| Full controller/gesture work on sleeping and seated residents was unnecessary, but simulated clocks and wake events still matter. | Keep passive residents out of the active movement/decision lists; event-driven wake/command/role changes with explicit deadlines. |
| Browser FPS could be high while the world visibly stuttered. Server main updates and snapshot gaps were often the underlying problem. | Measure actual simulation and publication cadence, cost per stage, missed deadlines, and packet age. Interpolation cannot substitute for server stability. |
| Pathfinding and generation benefited from independent workers; snapshot offload was limited by copying/handoff and backpressure. | Narrow ownership boundaries, compact data, revisioned immutable inputs, bounded worker mailboxes and end-to-end measurement from day one. |
| Aerial view includes many buildings, residents and lights. Overdraw, per-object animation, redundant buffer updates and nearby-light calculations matter. | Instancing and modular geometry, conservative visibility/LOD, dirty updates, inexpensive distant warm light points; actual physics remains authoritative. |

## Measured evidence (historical, not AIsland benchmarks)

- Traffic stress snapshots with ~1,000 residents, 1,000 test cars and buses showed ~99% of main update duty during jitter, sometimes only 5–9 messages/sec while browser rendering remained smooth. A separate no-test-car nighttime sample showed 16.45 ms main update, 120 physics / 60 NPC Hz and 29.5 messages/sec. Not a controlled same-world comparison.
- Coarser lifeform spatial lookup synthetic experiment: 2.61 to 0.42 ms lookup with matching candidates; an extra index rebuild cost ~0.42 ms at 10 Hz. Compare full amortized cost, actual clearance correctness and density distributions.
- Lightweight stopped-driver controller synthetic gridlock: median fleet tick 3.94 to 2.63 ms, with 753 eligible out of 982 stopped vehicles. This is a narrow workload, not a promise for moving traffic.
- Isolated stationary NPC decision gate experiment: 0.155 to 0.078 ms for actor-loop work with ~700 skips. Broad live day/night comparisons were confounded by changing activities.
- Snapshot-worker live A/B on Dec 25: ~1,002 residents, 1,000 test cars and 40 buses. Main update average 34.57 to 30.98 ms (~10% reduction), duty 91.0% to 85.1%, physics 119 to 120 Hz, NPC 60 Hz. Browser update delivery fell from 27 to 17 messages/sec; 12 busy skips in 28 opportunities; worker processing ~3.87 ms vs ~24.65 ms round trip and ~1.87 ms handoff. Different moments of simulated time. Reduced publication frequency was a tradeoff, not an unqualified improvement. This experimental option remained off by default.
- Old nominal cadence: 120 Hz physics, 60 Hz NPC, 20 Hz traffic, 30 Hz snapshots. Re-evaluate all of these instead of assuming they are cheapest/correct for the new engine.

Do not compare single screenshots as if they were matched A/B benchmarks. Keep seed, input script, activity, camera and test window fixed; report work saved *and* output service level. See [Performance](PERFORMANCE.md).

## Historical technical references

- [Architecture](https://github.com/Arnbargler/AIworld/blob/5ae53cfef03a81cdfe8d947b77dfd181ec623c11/docs/ARCHITECTURE.md) and [handoff](https://github.com/Arnbargler/AIworld/blob/5ae53cfef03a81cdfe8d947b77dfd181ec623c11/docs/HANDOFF.md) — prior ownership, optimization experiments and limitations.
- [World blueprint/compiler](https://github.com/Arnbargler/AIworld/blob/5ae53cfef03a81cdfe8d947b77dfd181ec623c11/client/city-blueprint.js) — road primitives, graph and placement validation.
- [Building contracts](https://github.com/Arnbargler/AIworld/blob/5ae53cfef03a81cdfe8d947b77dfd181ec623c11/docs/BUILDINGS.md), [furniture](https://github.com/Arnbargler/AIworld/blob/5ae53cfef03a81cdfe8d947b77dfd181ec623c11/docs/FURNITURE.md) and [interactions](https://github.com/Arnbargler/AIworld/blob/5ae53cfef03a81cdfe8d947b77dfd181ec623c11/docs/INTERACTIONS.md).
- [Behaviour](https://github.com/Arnbargler/AIworld/blob/5ae53cfef03a81cdfe8d947b77dfd181ec623c11/docs/BEHAVIOURS.md) and [NPCs](https://github.com/Arnbargler/AIworld/blob/5ae53cfef03a81cdfe8d947b77dfd181ec623c11/docs/NPCS.md).
- [Traffic network](https://github.com/Arnbargler/AIworld/blob/5ae53cfef03a81cdfe8d947b77dfd181ec623c11/client/traffic-network.js), [navigation](https://github.com/Arnbargler/AIworld/blob/5ae53cfef03a81cdfe8d947b77dfd181ec623c11/navigation.js), [network](https://github.com/Arnbargler/AIworld/blob/5ae53cfef03a81cdfe8d947b77dfd181ec623c11/network.js).

The old project remains intact. Its current tuning, design names, defaults and exact feature breadth are not mandatory for the rewrite. Preserve intent and empirical findings, not technical debt.
