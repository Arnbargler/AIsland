# Building lighting, switches and household preferences

## Ownership and modular construction

`src/shared/lighting.js` compiles light descriptors in the building's local
coordinates, from the same recipe/room map used for walls, furnishings and
windows. Rotated lots work without a separate set of coordinates. Every
current home and grocery is one unit with two stable-ID circuits (inside and
outside), a ceiling fixture per home room (two in a grocery), one exterior
porch fixture and two switch plates beside the inside of its entrance. Left
as seen facing the door from outside is indoor, right is exterior; viewed
from indoors the sides are reversed. Circuit, fixture, room and switch IDs
are distinct. No authored map migration, new obstacle, collision radius, new
pedestrian route, furniture shape or movement algorithm. There is no
independent apartment layout yet, but the unit-scoped IDs and fixture model
catalogue allow later per-unit circuits, desk/floor lamps and individual room
circuits. Fixture geometry and rendering for those new models must be added
when authored; they are not implemented yet. Existing homes start with both
circuits off; groceries start with their inside circuit on.

`src/server/lighting.js` owns mutable circuit state. Each fixture points to
its circuit; switches control circuits rather than meshes. Left-click an
exposed switch (including in first-person free look); the camera may operate
one at any visible distance, as with curtains. Wall, furniture and roof
occlusion apply. Switch plates are independent from the panes, and display
different off colours and pale on colours. Show ceilings/roof to see ceiling
fixtures. As with any other LAN gameplay action, no host token is required:
desired boolean, stable switch ID and current revision are required. Invalid
IDs, stale revisions and excessive requests are rejected. One pending action
per client, at least 120 ms between light requests. Duplicate states do
nothing. Inline/worker owner emits ordered light-state deltas only on a
change. World, reconnect and reset contain the current compact circuit
snapshot. Pose packets are unchanged. State is in-memory, reset returns to
the compiled initial state.

## Household behaviour

`lightPreferences(seed, resident)` is independent of movement and other RNG
streams. Stable preferences derive from identity and traits: anxiety and
frugality bias exterior after-dark preference; frugality/anxiety bias awake
brightness preference; privacy/anxiety bias curtain preferences separately
for day and night. No global household preference or head of household.

The existing staggered Life scheduler considers one optional physical
control visit before resuming needs, only when indoors at home or on an
intended domestic trip. After dark (18:00–06:00), an awake resident can set
the inside circuit to their preferred on/off state, and another can change
it back. Before attempting sleep they try to turn off any lit interior
circuit, once per bedtime. A frugal occupant may switch interior lighting off
during daylight or before leaving for work. Exterior lights are a personal
after-dark preference, not mechanically linked to the inside circuit.
Curtains are likewise per-person preferences; each reachable pane is
considered independently. A 20-game-minute per-actor/device opportunity
cooldown prevents pointless immediate back-and-forth; a fresh home entry
can reconsider. Bedtime has a separate once-per-episode attempt, not a
continuous enforcement of darkness. An awake roommate can relight a room
after someone went to bed. A blocked/unavailable control or a changed
intention does not teleport anybody or prevent sleep forever.

Switches and reachable curtains use the existing physical trip, goal memory,
position claims, clearance and arrival mechanisms. A switch action is
validated against an actual indoor/inside-doorway position within 1.65 m and
unobstructed static reach. Curtain actions use the pre-existing reach
validator; candidate stance points are projected onto current interior
aisles, so not every window is currently operable by a Sim. Controls compete
with furniture and each other for close positions, just like existing use
slots. No per-tick all-person/all-light scans and no extra movement
overrides. Once an interaction starts, completion is handled at actual
arrival. Existing active activities need not be interrupted, so clock
changes and preference disagreements can take a while to manifest. Grocery
circuits are functional for players; employee lighting routines can join the
same interaction system when shifts/business opening rules are implemented.
In the old `--life=0` experiment the original opportunistic curtain-toggle
arrival behaviour remains; household preferences require Life mode.

## Rendering and resources

`src/client/lighting-view.js` is an intentionally approximate light model,
not global illumination or shadow casting. Interior materials use a small
RGBA8 data texture containing one colour per room; static shell faces carry
room-zone indices and reusable furniture carries an instanced zone index.
The ceiling has one underside quad per room rather than one per house.
Global daylight is attenuated indoors, and light from the real circuit and
windows provides the room's illumination. Exterior house shell materials
keep existing shading. Texture packs preserve the zone shader wrapper and
share all existing geometry and textures. Fixture models, switches and
subtle exterior ground washes are four instanced batches, not a point light
per fixture. Ceiling lights are hidden along with roof inspection. A light
state change refreshes only its building; a curtain change refreshes its
building; a day/night change refreshes all. There is no new per-frame
resident/light search, shadow map, reflection capture, or dynamic point-light
loop. Static street lamp influence is evaluated once at view creation.

Open glass at base opacity 16% transmits 84%; closed curtains at opacity
90% transmit 10%. Daylight, nearby street lamps and the unit's active
exterior fixture provide incoming light; active room fixtures provide
outgoing light. The pane shader uses independent incoming/outgoing values,
and exterior wash intensity multiplies the room contribution by the actual
curtain transmission. Curtains themselves emit nothing: an unlit house
does not acquire a fake warm glow just because it is night. The source
colours and powers are deliberately approximate and adjustable. Day/night
preview affects rendering only, not the civil clock or Sim decisions.
No accurate shadow/door-to-room light transport, reflected light, inter-building
bounce, furniture cast shadows or illuminated individual Sim markers in this
slice. Ground washes approximate local terrain elevation, not exact
area-light projection. No additional art assets are needed.

## B / N and validation

B: active inside/outside circuits, lit/total fixtures, switch/circuit counts,
player/Sim changes, successful trips/unavailable attempts, bedtime-off
changes, relights by a different Sim, and preference-driven curtain changes.
Existing curtain and Life counters remain. N: home circuit states, day/night
curtain and lighting preferences, last physical control action and existing
activity/reason history; All Sims labels control trips. G Verify checks
circuit and identity invariants. Inspection is read-only; stats are exported
through the existing B JSON. Tests cover physical switch visits before bed,
awake household relighting, reach/occlusion, independent circuits, actual
window transmission, render zone data, theme/shader composition and wire
state/reconnect/reset in both owner modes. See the handoff for test results.
