# Vision and scope

## Agreed direction (2026-12-25)

AIsland is a finite low-poly island that feels inhabited. Start with desktop browser controls, local LAN multiplayer, a Node.js authoritative server on Colossus and Three.js on the user's client. The island can mix countryside, settlements, coast and water; the city takes its visual inspiration from a 1950s North American metropolis, combining Streamline Moderne, traditional commercial Main Street and International Style architecture. See [the approved concept reference](VISUAL_DIRECTION.md). This is a visual direction rather than a commitment to historical simulation mechanics. The initial target city scale is roughly 1 km × 1 km, not an infinite streaming world. Roads and sidewalks remain simple and at grade; no elevated roads or subways. Exact extent, geometry resolution and road profiles are subject to the foundation benchmarks.

The project is a simulation sandbox rather than a quest-driven game. Residents have individual traits, schedules, needs, relationships and meaningful activities. Let their interactions produce surprising but plausible behaviour; e.g., two people meet on a walk or a resident takes a safe alternative around an obstruction. Do not script every anecdote.

## Priority order

1. A correct, observable, efficient simulation engine that can move 1,000 simple entities without detailed assets. Scale to larger synthetic cases to find the cliff; base intended capacity on measurements.
2. Shared editable world model, roads/lot fit, navigation and asset contracts. The editor itself comes later.
3. Original modular low-poly architecture, furniture, people, animals, vehicles and scenery.
4. Daily living, housing and employment, need-driven free time, local encounters and transport; one mechanic at a time.
5. Richer social systems, economy, public services and the eventual autonomous Boss.

## Reference scope, not a promise to rebuild everything

AIworld's capabilities and desired concepts provide a catalogue of future possibilities: small and medium homes, apartments, eateries/pubs, offices, schools, churches, parks and gym, shelter, hospital, police, fire station, prison, furniture store, bus stops; realistic walk cycles; furniture and working doors/windows/curtains, occupancy lights; personal schedules and shift coverage, lunch, free time, unhoused people, pets; nearby text chats, memories, commands; player travel by walking and aircraft, public transport.

All assets are redesigned from scratch. The original arrangements and numerical settings are not AIsland constraints. Choose designs with the user when their milestone arrives. See [Design standards](DESIGN_STANDARDS.md).

## Important distinctions

- Prototype stress cars are **test workload**, not a permanent 1,000-car city. As agreed 2026-12-26, the intended finished city has a few hundred cars, with public transport/player travel and possible other transport later.
- The initial moving-entity target was 1,000. The updated intended finished population is roughly **1,000–2,000 residents**, with natural fluctuations from future births and deaths. This is a planning scale, not a hard cap or a guaranteed capacity. 2,500 is useful above-target testing; 5,000/10,000 are stress loads. [Colossus free-walking results](COLOSSUS_FREE_WALKING_2026-12-26.md) support pausing movement changes and developing resident life next.
- No one LLM call per resident/tick. Most choices are cheap seeded scripted behaviours; dialogue may use Colossus asynchronously. One special autonomous resident can eventually choose intentions with a read-only world view and validated actions, live ordinary routines/sleep and initially believe the world is real. No actual OS access or unrestricted code execution.
- Editor-ready does not mean building the editor now. Do not delay the first moving-entity experiment for a large editor or production asset collection.

Keep deliberate scope boundaries to prevent the new engine developing the same accumulated patches as the prototype.
