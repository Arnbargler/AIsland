# Resident architecture — proposal for discussion

**Status: roster/identity, personality, household and job assignment approved and implemented in [RESIDENTS](RESIDENTS.md); calendar, needs, schedules, and richer policies remain proposals.** The existing movement,
traffic, modular building/interaction and shop activity testbed remains the
baseline. Current user acceptance: [Colossus mixed city](COLOSSUS_MIXED_CITY_2026-12-26.md).
Use small vertical slices and preserve deterministic regression fixtures.
See [NPC behaviour](NPC_BEHAVIOUR.md) and [engine architecture](ARCHITECTURE.md)
for earlier design guidance; this document develops the next slice without
committing to an economy, families, detailed shift policies or final trait list.

**Implementation update:** [resident life](RESIDENT_LIFE.md) implements the first civil clock, lazy needs, bounded decision deadlines and actual domestic furniture interactions. The details below are design guidance for later expansion, not a claim that full lifecycle/shift/economy features exist.

## 1. Identity is not a movement slot

Create a small authoritative resident roster keyed by stable entity ID.
The kernel already uses integer IDs and dense swap-remove slots; never
store a dense slot as a resident, employer, household, partner or reservation
reference. Under the initial life-test mode a resident and their mover can
share one stable ID within a world revision. Revisit durable save identity
before implementing persistence across world resets.

Keep cold data (names, traits, household and job references, action/event
history) outside hot position arrays. Do not add a second conflicting
personality store: today's Activities.record lazily creates four seeded
traits (curiosity, sociability, chattiness, restlessness); lift the shared
identity/traits into the roster in the new mode and have activities and
recovery read the same source. Preserve the old experimental mode and RNG
streams for comparison. Use per-resident and per-purpose deterministic
randomness so adding a trait does not re-roll other traits, the map or
movement speed.

Proposed boundaries, ordinary modules/interfaces rather than a new framework:

| Owner | Durable or runtime data | API responsibility |
|---|---|---|
| Resident roster | Stable ID, name, traits, household/job references | Validate identity, query profile; one writer for assignments via coordinated transactions |
| Housing | Unit IDs, resident/bed assignments, occupancy index | Assign/release/move home, validate capacity; distinguish ownership from actual presence |
| Employment | Job role definitions, position IDs, schedule, assignee | Assign/vacate jobs, query work availability, shift status |
| Needs/clock | Last evaluation tick, levels, threshold deadlines, civil time | Analytic elapsed-time update, next due event |
| Goal selection | Current intention/version, reason, policy weights, personal memory | Choose/reconsider an available goal or await a meaningful event |
| Activity execution | Pending action, resource claims, deadline, interrupt/resume state | Request existing navigation, wait for actual arrival, interact, release on finish/cancel |
| Movement, recovery, traffic | Existing coherent physical state | Safe route/steering/collision, local obstruction and arrival outcomes |
| Building compiler | Authored unit/bed/work/interact resources + geometry | Immutable validated capability IDs, locations, access and capacity |

All owners initially remain in the simulation worker, with explicit narrow
interfaces; not one thread per subsystem or Sim. Coordinate multi-owner
actions atomically at tick boundaries, and use stable revision and action
versions for stale event rejection. The authoritative assignment must not
be duplicated across several mutable maps; reverse indexes are derived
from the same transaction. Renderer consumes state, never owns assignments.

## 2. Homes and household membership

Each housing unit is identified independently of the lot, facade or recipe.
A unit declares valid bed positions and other interaction slots. A home is
one unit today, while future apartments can contain multiple units and
shared areas. A household is a logical grouping of residents with the same
assigned home, not necessarily relatives. Separate permanent assigned bed
from a temporary sleeping/using claim and physical presence. Moving requires
a valid destination unit/capacity, updating both assignment indexes and
releasing incompatible claims; never move the physical actor by teleport.

Use actual compiled resource slots, not building-name checks or a global
assumption that every house sleeps two. Currently 64 test homes offer 128
bed positions. A city of 1,000 movers cannot be fully housed in 128 slots.
Do not silently assign impossible beds or make 872 people permanently
homeless merely for a performance test. Suggested first life-mode fixture:
100–128 named residents using the existing houses and 50 shops; retain
the 1k ambient stress scenario separately. Alternatively represent
unhoused people or distinct visitors explicitly if the user wants it.
Initial world creation may spawn a resident at a clear valid home location;
after creation use actual routes and arrivals. No forced teleport to work or
bed and no hard-coded bedtime occupancy policy.

## 3. Jobs and workplaces

Define jobs using role/capability data (initially grocery clerk), not a
different hard-coded controller for every future building. A job position
references a venue/unit, eligible work interaction slot(s), shift template
and role. Assignment is distinct from presence, active shift and temporary
counter claim. A clock reaching shift start means the worker should try to
travel/claim/do the job, not appear behind a counter or displace someone.
One current clerk slot per grocery; future work sites can expose multiple
positions, roles, shared facilities and multiple non-overlapping shifts.
Choose assignments reproducibly respecting available positions and home
travel feasibility; don't require every resident to work. Leave unemployment,
leisure, visitors and later retirement legitimate. No money/payroll system
required now.

## 4. Personality and needs

Keep personality stable from day to day; needs and context change.
Potential 0–100 traits, with clear observable effects:

- Sociability and chattiness (existing): interest in approaching and talking.
- Curiosity and restlessness (existing): exploring, varying optional activities.
- Patience and persistence: duration willing to wait and whether to try a
  different physically possible approach before reconsidering.
- Assertiveness: tendency to yield or politely wait for space; never changes
  collision clearance or traffic safety rules.
- Anxiety and privacy: preference for quieter venues, personal space and
  closing/opening curtains at appropriate moments, not global admission caps.
- Punctuality and industriousness later: prepare for a shift or decide how
  much optional work to undertake.

Only implement traits with meaningful current consumers. Weights modulate
choice, not deterministic labels or a probability roll every frame. Use a
small initial set, retain existing four, and agree additional traits before
coding. Distinguish long-lived personality, temporary hunger/rest/comfort
and social needs, factual observations (busy venue), and activity history.
No full psychological model or trait correlations needed at first.

Example: a hungry sociable Sim tolerates a crowded grocery; a hungry
privacy-preferring/anxious Sim may choose another shop; a tired Sim may
go home instead. Same physical rules. Goals that matter (leave a building,
reach assigned home or job) retain intent through a temporary setback;
discretionary browsing may be abandoned when evidence supports it. Persistent
inability to complete an essential goal is observable and can cause a
genuine failure/reschedule, never a fabricated arrival.

## 5. Time and decision/action interface

Use one simulated monotonic clock and configurable civil-time mapping.
First establish the day length/acceleration and how to handle routine delays.
No schedule changes based on browser FPS. Fixed-step movement remains
independent of civil time. Do not accelerate walking simply by accelerating
the calendar. Stagger optional choices, never fake time or miss real deadlines.

On meaningful event: evaluate needs lazily -> enumerate a small number of
eligible local actions -> score with need, obligation, traits, observed
availability, travel estimates and memory -> choose/tie-break with stable
per-resident randomness -> request executor. Use simple goal/action state
machines rather than general-purpose planners, LLMs or large behavior trees
for every resident. Each action defines eligibility, expected outcomes,
physical target/required capabilities, finish/cancel/interrupt conditions
and optional resumption. Threshold/timer events and arrivals drive
transitions; no re-scoring 60 times a second. Keep real movement and safety
at existing cadence. Stationary idle/sleep/work controllers wake only
when due or interrupted. B count decision work and N show why choices were
made. Staff shifts, grocery activities, at-home behaviour and later
social visits are the same general action interface.

Example lifecycle (illustration, not a mandatory script):
rest at assigned bed -> wake due to schedule/rest -> select breakfast or
work considering time and hunger -> walk to workplace -> arrive -> claim
counter -> perform work until a meaningful event -> release slot -> select
free-time activity/home. A delayed journey means physically arriving late.
A closed or occupied resource can lead to waiting, yielding, an alternate
available option or actual cancellation, not instant completion.

## 6. Incremental rollout and review

1. Roster and stable identities, one source of traits, real bed and initial
   job assignment from capability slots, explicit unassigned state. N
   inspect identity/profile, home/bed, role/workplace. B total housed,
   unhoused/unassigned, employed, vacant, capacity. Existing mobility and
   shop experiments still run. No full population schedule change yet.
2. Calendar and event-driven home/sleep/wake, first grocery-clerk shift,
   real commuting, missed/late shift and occupied-slot tests; at most a few
   relevant needs. Keep legacy synthetic stress mode for 1k/10k tests.
3. Need/trait-driven optional activities and individual conflict policies;
   N shows goal scores/reasons, next due event, current action, blocked
   observations, cancellation. B aggregate counters, no permanent verbose
   per-Sim logs. Add relationship/family/economy/LLM later only when useful.

Tests before broadening: deterministic seed, stable-ID removal, valid unit
and role references, no duplicate assigned beds or incompatible live claims,
unfilled positions and insufficient housing, reset ordering, same profile
across repeated generation, actual arrivals and delayed shifts, no invalid
time/walk-rate coupling, midnight deadlines, interruption and cleanup, and
unchanged dense movement/traffic regressions. Compare event/step cost and
real LAN B/N samples. Match the soak length to the change: verify full
simulated day cycles for schedule changes, no prolonged soak for a cosmetic
or documentation edit.

Resolved: initial population consists of 30-year-old male/female adults,
initial double-bed assignments are opposite-sex pairs, single-bed cohabitants
may have any sex combination, and households/relationships are separate.
15 named traits including rebelliousness are generated; only existing four
are consumed for now. Unassigned homes/jobs are explicit. Still discuss
calendar/time ratio, needs, later work scheduling/role policies and birth/death
events. No implementation beyond the current approved milestone before discussion.
