# Resident identities, households and employment — first resident slice

## Run and inspect

This is an **opt-in** streets experiment. Enable **Resident identities, homes
and jobs** in G and reset, or start the server as follows:

```sh
HOST=0.0.0.0 PORT=8091 npm start -- --layout=streets --residents=1 --count=120 --homes=64 --shops=50 --activities=1 --pedestrian-recovery=1 --cars=50 --buses=5 --traffic-distribution=distributed
```

The original primitive and anonymous street/mobility stress modes are still
the default; omit `--residents=1` or disable the checkbox to retain those
fixtures, including the original shop and house test recruits. Resident mode
can also run without live shop activities, without recovery, or with no
housing/jobs. Excess population remains explicitly unassigned, not silently
given fictitious beds or jobs. No population cap tied to capacity.

N is enabled for residents even without the shop/recovery experiments.
The list is a paged roster (32 records per query) showing names and IDs.
Click a row, type an ID, or click the Sim in the world. The selected profile
contains separate first/last names, sex, age and birth date, lifecycle fields,
partner and household members, assigned home/bed/slot and coordinates,
job/venue/work slot and coordinates, employment-assignment status, all traits,
and the existing actual action, navigation, position, blocking and recent
history fields. B shows household and bed capacity, occupancy assignments
(not actual presence), job positions/vacancies, male/female and partnership
counts. G Verify checks physical invariants and roster/index integrity.
N JSON export contains the displayed page and selected resident detail;
it is not a full saved-game roster. N reads are revision-bound and rate
limited; no extra fields in the binary movement stream.

## Follow and full roster

In N, select a Sim and press **Follow Sim**. The camera centers on and
tracks the same interpolated stable-ID pose as the displayed capsule.
Orbit and zoom still work, and closing the inspector does not stop tracking.
The **Stop following** button in the top bar remains available. Selection
of a different Sim, explicit camera positioning (center, close-up, fit),
WASD/QE or right-drag panning cancels tracking, as do reset, disconnect and
actor removal. Roof visibility remains the existing G preference. This is
entirely local camera control; no Sim movement, command or activity changes.
The dense-slot cache re-resolves the stable ID if a slot is swapped.

**All Sims** opens a full-viewport scrollable roster inspired by the
old AIworld layout: 25 px tall cards in adaptive columns (235 px minimum
target width; 3 px gaps), with name and current activity side by side,
surname/name sorting, blue backgrounds for men, mauve for women and
neutral gray for anonymous test walkers. The entire card is clickable.
Hover for the full name, stable ID and activity, including truncated text.
Search by name, ID or activity;
click any row to return to the inspector with that person selected.
Back/Escape returns without changing the selected person. Named residents
and anonymous test walkers in supported N modes are included, even when
not participating in activities. Status is based on live actions/routes:
assigned but not arrived clerks are not marked working; a physical initial
home trip is labelled travelling home. No unsupported daily routines are
inferred from assignments.

The list uses an explicit revision-bound `inspect-resident-roster` request
with compact ID/name/action/phase/sex tuples. It refreshes at most once per
two seconds only while visible and the tab is active; server independently
rate-limits roster requests and uses existing bounded inspector/transport
backpressure. Live movement frames are unchanged. All living actor IDs
(up to 10,000) can be scrolled via a virtual grid: only visible rows
plus a small buffer have DOM elements. Column count follows the actual
scroll viewport width and the visible anchor is retained on resize. No per-tick roster scan or polling
while closed. Full roster/individual detail activity summaries share
the same owner read method. Follow uses interpolated movement frames
client-side whether or not the inspector is open.

Tests cover stable-ID follow through slot changes/removal, preserving
camera offsets, full-list filtering/render window, name-click selection,
live-work/home activity labels, rate limiting and stale revisions in
both owner modes. Final full suite: **99/99 passed** (development host).
Actual browser UI/camera feel remains for Colossus visual review; no
movement/traffic behaviour changed and no extended soak needed.

## Identity and generation

`src/server/residents.js` is the simulation owner's cold resident store.
One record per stable mover ID; no persistent references to dense hot-array
slots. Names are two independent string fields. The user explicitly authorized
the **only old-project data reuse** here: the three name arrays from
[AIworld/npc-names.js](https://github.com/Arnbargler/AIworld/blob/main/npc-names.js),
verified blob `583347089671251b18ff847f256903d7c6c419c4` (33 masculine
given names, 37 feminine given names, 51 surnames); copied verbatim to
`src/server/resident-names.js`. No old generator code or assets were copied.
Names may coincide; the ID, not a display name, uniquely identifies people.

All initial residents are male or female, aged 30. Selection and assignments
are deterministic from seed and IDs; separate purpose-keyed profile draws
do not consume movement or map RNG. Date of birth is currently 1925-01-01
relative to a provisional 1955-01-01 date anchor independent of house style.
Age is derived from dates. These are placeholder calendar dates,
originally not a running clock or an aging policy. The [civil clock](RESIDENT_LIFE.md) now uses this anchor; age remains frozen at 30 until lifecycle work. A future chosen calendar can replace
the anchor. Living status, nullable death date, empty parent IDs and derived
child lookup are the lifecycle foundation. No birth/death/aging events, child
actors, marriage ceremony, dating, or disk persistence yet.

The agreed named traits comprise 15 distinct scores (the earlier discussion
miscounted them as 16):

- Curiosity, sociability, chattiness, restlessness (existing).
- Friendliness, privacy, patience, persistence, assertiveness, anxiety,
  laziness, punctuality, cleanliness, frugality, rebelliousness.

All are integers 0–100. `personality.js` preserves the original four-value
legacy generator exactly and adds the other named traits independently of
list ordering. Resident mode shares the same immutable traits object with
the existing activity controller, never re-generates a second personality.
Only the original four traits currently influence the shop experiment;
the others are generated/inspectable for later behaviours. Rebelliousness
will influence discretionary rule decisions, never remove geometric
collision constraints. No jaywalking or rule-breaking mechanism added yet.

## Household and bed assignment

Each house is one unit (`buildingId:unit:0`). [The Kiln](SMALL_APARTMENTS.md)
has six independent units (`buildingId:unit:101` through `buildingId:unit:302`),
each with one single bed. The Cove has four units, 101 through 401, each
with one double bed. Its two assigned occupants share their own unit's
controls and living areas. Unit/bed/slot IDs
are distinct from household membership and physical occupancy. Each [small house](PHASE3_HOMES.md) has three sleep positions. A
`double-bed-v2` has an approach and lamp on either side, with two distinct
slots on one furniture instance. The separate single bed is oriented to
leave the aisle on the accessible side. A city of 500 small houses has 1,500
physical bed positions.

The generator groups compiled sleep slots by furniture instance, checks
single/double capacity, and reserves double beds first with one male and
one female. If a pair is unavailable, leave the double unassigned rather
than inventing a partner. Single beds accept either sex, initially spread
residents across units before filling spare singles. Some opposite-sex
single-bed cohabitants are generated as couples or married partners; the
remaining occupants are roommates. Singles, all-one-sex households and
mixed households are allowed. Partners are symmetric ID references with a
relationship label; their names need not match. Attribute new relationship
labels independently from housing in future mechanics. Double-bed pairing
is a **generation-only** test, not a permanent behavioural restriction.

A resident record owns their assignment; the roster maintains bed-owner and
unit-member indexes transactionally. Permanent sleeping position is not a
live occupancy claim or an assertion a Sim is physically there. Each sleeping position carries its navigation link and floor.
Apartment residents select domestic tasks and private light or curtain
controls from their own unit. Shared halls provide no bed capacity.

## Employment

A job is a stable position attached to a compiled work-capability slot.
[Shops](SMALL_SHOPS.md) provide jobs at their compiled work slots. Small shops have one bakery clerk, grocery clerk, barista or convenience clerk; Maple Table has two servers and one cook at distinct work positions. Future buildings can expose further roles and multiple work/shift positions via catalogue capabilities. Initial
assignments prefer nearby assigned home locations (straight-line estimate);
unhoused actors use their starting position. Each position and Sim has at
most one assignment, and vacancies/unassigned Sims remain explicit.
No economy, pay, shift schedules, or actual job-search AI yet.

With live shop activities enabled, only the assigned clerk gets the
initial test work route/claim. It is a genuine walk through the street
and entrance, with existing collision and recovery, and they work only
after actual arrival. A position can remain assigned when its employee
is not actively there. Non-working housed residents get an initial actual
walking trip to their own bed interaction position and then resume normal
roaming; this is not sleep or a household routine. Resident generation
doesn't reposition any spawned mover. Long initial commutes are expected
on a 1 km map because initial poses are still distributed street spawns.
Existing optional shop activities continue organically. Without live
activities, jobs are assigned but do not begin a work action. With them
enabled, no anonymous substitute clerk takes an assigned job. No shifts
or automatic restart of interrupted work yet; that belongs to the next step.

## Ownership, removal and extension

Resident data is deliberately outside hot motion arrays. The roster
initializes once, B stats are collected with normal stats windows, and N
builds bounded pages and one detailed profile on demand. No per-tick
roster scan, new threads, LLM calls, or per-frame personality decisions.
Assignment, temporary interaction claim and physical state remain separate
owners/interfaces, all within the existing authoritative worker. The
generation pass is bounded by residents times real job slots.

Kernel spawn registers a new identity if roster mode is active, with no
automatic home or job allocation for later spawns; removal first cancels
live activity and navigation state, then frees bed/job/member indexes and
unlinks the surviving partner before the dense mover slot is recycled.
Ordinary actor removal is not a death event. A later death handler can
archive identity/kinship separately, then release the active mover and
assignments via the same cleanup. No ID reuse within a revision. Reset can
recreate the same IDs and profiles under the same seed/new revision; this
is not persistence across arbitrary save/load. No automatic widow
replacement, new jobs on vacancy, birth events or silent relocation.
Introduce assignment relocation, explicit calendar and scheduling in the
next vertical slice; use validated transactions rather than scattered
writes to assignments.

## Validation

Development suite: **94/94 passed**, including:
- Deterministic profile/assignment replay and original name data counts;
  original four trait values and non-resident mode preserved.
- Actual bed/job capacity, excess residents, mixed households, double-bed
  model and paired physical use slots; insufficient pair stays unassigned;
  resource and partner cleanup on removal/slot swap, no reused identity.
- Real walking arrival by roster-assigned clerk; no anonymous reallocation.
- Inline and worker N named pagination, selected profile, reconnect and
  reset; UI tests exercise page controls and identity/assignment/trait display.
- Existing geometry, movement, traffic, recovery, activities and curtain
  regression tests remain passing.

Short raw replay on development host: seed 42, 1 km, 120 residents, 64
homes, 50 groceries, 50 cars/5 buses distributed, recovery and activities
enabled, 18,000 ticks (5 simulated minutes), verify every 1,200 ticks and
at final tick. 62 male / 58 female, all 120 housed, 64 occupied units,
8 vacant bed positions, 50 assigned jobs / 70 unassigned, 32 partnered.
279 arrivals, no failed movement or activity plans, 11 clerks actually
at work at final tick (others still on commutes), 26 home entries, 21 exits,
0 currently blocked pedestrians, 0 reported vehicle collision stops,
all invariant checks passed. This is a local headless replay, not a LAN
performance benchmark or full workday. Actual N visual inspection and
normal live observation on Colossus remain pending. No extended soak
needed for the cold identity/assignment slice. Test future clock/schedule
work across complete simulated days.

See [resident architecture](RESIDENT_ARCHITECTURE.md) for the next proposed
clock, event-driven needs and job/home routines.
