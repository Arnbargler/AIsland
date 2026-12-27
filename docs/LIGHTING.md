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

## High-quality rendering and resource limits

The initial flat room-brightness approximation was rejected after the first
Colossus night screenshot. The client now uses actual light sources and
depth-based shadows, with no server simulation changes. Two defects were
corrected separately:

- The original home exterior was recessed 45 mm. At corners it exposed
  painted end faces, and at the roof/eave it exposed the illuminated edge
  of the ceiling. Rendering closes the outer wall to the recipe perimeter,
  keeps trim just proud of the wall, and assigns outside corner caps the
  exterior material. The ceiling underside stops 20 cm inside the wall
  perimeter, slightly overlapping the real inner wall; an opaque cap closes
  the top and edge. Both roof axes are sealed. Shop ceiling/floor faces are
  partitioned at the real inside wall so exposed eaves/thresholds are not
  indoor-lit. These are render-only changes; collision, windows, door sizes,
  furniture, lots, and navigation are unchanged.
- The old shader replaced normally shaded outgoing colour with a bright
  uniform RGB value. It now retains the Three.js direct-light BRDF, normal
  maps and shadow tests. The small room-indexed bounce texture contributes a
  weak source-dependent indirect diffuse term and attenuates unoccluded
  global sky/sun indoors. A separate room-local spatial light lookup
  supplies direct illumination when a shadowed ceiling source is unavailable. Only powered fixture lenses are emissive. ACES
  filmic tone mapping in street worlds keeps bright highlights from simply
  clipping to white.

`src/client/local-lights.js` manages a fixed pool of actual Three.js
SpotLights with inverse-square falloff and soft penumbrae. Ceiling sources
point down from the real fixture; porch and street sources light the actual
nearby surfaces; modest inward/outward window sources represent transmitted
daylight/electric light at the opening. Dynamic light reaches furniture,
walls, floors, Sim markers, vehicles, roads, grass and other lit surfaces.
Opaque shell/floor/roof/furniture cast and receive shadows; panes cast an
opaque shadow to block unattenuated direct light, with the transmitted
fraction reintroduced by the corresponding directional window source.
Casters and receivers remain the existing merged/instanced geometry.

**G → Lighting quality** defaults to High · 16 shadowed lights (1024² PCF
maps) as requested after the Thinker benchmark. High · 8 retains the same
range, fade, resolution and refresh policy for direct comparisons. Balanced (4 slots with 512² maps) and Distant
only (no local spotlights) remain available. The 16-slot preset requires at
least 22 fragment texture units and 28 varying vectors (conservative room
for the 16 shadow samplers/coordinates, sun and material/room lookups).
The browser disables unsupported options and shows its reported limits;
if recreating the renderer makes the selected mode unavailable, it falls
back to a supported lower mode. This is a local graphics setting, not a
world restart. B reports the selected budget, active slots and GPU limits.
For A/B testing, keep the camera, night/day, antialiasing, drawing-buffer
dimensions and active circuits consistent. The graphics target is 1920×1080
at a sustained 60 displayed FPS; the client caps the drawing buffer at
1920×1080 independently of shadow-map resolution. B records the actual
dimensions. Uncapped render submissions are not displayed frames.
The extra shadow maps can increase GPU cost substantially; the one-periodic-
refresh-per-submission budget remains, so a larger pool may refresh each
individual map less frequently at a capped frame rate. Selection prioritizes
camera/inspection-focus distance, with stable slot assignment and hysteresis;
first-person uses camera position for both, so looking around in place
does not change priorities. Both High presets consider sources within 135 m
(full selection weight to 95 m, fading to zero at 135 m), Balanced within
90 m (full to 65 m). High fades out from 135–160 m camera altitude; Balanced
from 95–120 m. These generous thresholds replace the 85/60 m range of
the preceding revision. The distance
score uses the closer of the camera and the slightly discounted orbit/
inspection focus. This is an eligibility radius, not a guarantee that every
source within it gets a shadow map. To avoid forcing someone walking outdoors
to approach every street/porch lamp before it receives a map, the night-time
exterior selection reserves up to ceil(slots/3) for the nearest street lamps
and floor(slots/4) for the nearest powered porch lights (6 and 4 with High · 16).
Unused reservations return to the normal distance-ranked selection. A
small spatial building-room lookup determines whether the camera is indoors;
inside or roof-hidden inspection uses the normal selection. B exposes
selection mode, retiring lights and waiting assignments. Switch, curtain,
world, and day/night changes update source definitions; camera movements refresh
selection at most every 200 ms. Switching a light does not rebuild a scene
or change the shader light count; inactive slots carry zero intensity. A
newly assigned source refreshes its shadow immediately and its shadowed
contribution ramps in smoothly over one second. A still-powered source
losing its place fades for one second before its slot is reused; its
fallback receives the complementary power during that fade. A renewed
selection reverses the fade from the current weight. There is no spare
shadow slot allocation; a successor can wait for the previous map to
be retired. Actual power-off is immediate, not subject to the visual
handover. Moving-caster maps refresh periodically at 125 ms (High) or
250 ms (Balanced) with at most
one additional periodic local map refresh per render. This is a bounded GPU
quality cost, not a new Colossus workload. Nearby sunlight shadows are an
independent default-on daytime toggle, also bounded to the local region.
The source-swapping/occlusion policy is deliberately adjustable.

Open glass at base opacity 16% transmits 84%; closed curtains at opacity
90% transmit 10%, on either side. A powered local room fixture contributes
incident irradiance based on its distance from that pane. Nearby exterior
street/porch light and daylight contribute only when actually present.
Transmitted window sources scale their intensity by the same opacity
fraction. Clear panes show the lit room rather than a bright rectangle;
fabric transmits a subdued tinted fraction from the opposite side. Curtains
emit nothing by themselves. A powered ceiling light remains illuminated in every room at any distance,
including in Distant only or in a dense view where all the shadow slots are
occupied. The client records the actual world position, linear source colour,
cutoff range and remaining power of up to two ceiling fixtures per room in a
nearest-filtered RGBA32F texture (two texels per fixture, four per room; one
additional shared texture, no new mesh/draw call). Interior faces and furniture
already carry the room index. The fragment shader evaluates the same downward
spot cone, inverse-square attenuation and Three.js direct-light BRDF using the
material normal. Outside faces have zone zero. This fallback is unshadowed
within a room, not emissive texture brightening: furniture occlusion and shadows
are less accurate, but the room does not switch off when its detailed light
loses a slot. The existing room bounce remains independent.

The actual GPU slot contributes weight w (0–1); the same ceiling's analytical
source contributes 1−w. This tracks source IDs, not camera distance alone.
A slot eviction gradually restores the full cheaper source, even nearby;
a newly selected slot gradually replaces it. Only changed coverage records
need updating. Switches still control real power, so an off source contributes
zero at every LOD.

### Persistent exterior ground illumination

The user noticed that street lamps and window spill appeared to switch off
too close to the camera and on turning around. The previous street pool
shader faded the cheap representation between 20–38 m even when the lamp
had no shadowed slot, leaving a dark gap. Building wash planes were also
small, very dim and could sink into taller terrain. The first-person look
direction previously changed the selection focus four metres ahead of the
camera, provoking unnecessary source reassignment when turning on the spot.

The reusable `makeGroundLightWashes` in `src/client/street-view.js` drapes
each source's elliptical falloff on the existing clipped terrain surfaces
(including slopes); no independent elevated planes or server geometry
changes. There is one merged transparent draw for street lamps and one for
building windows/porches. Per-source vertex ranges update the tint only
when source power changes and the remaining coverage only when assigned
slot weight changes. No camera-distance fade. At night every unassigned
lamp or powered window contributes its full cheap wash regardless of
distance or look direction. As a spot takes over, its wash fades down
to 15% of the approximation, representing a small persistent unshadowed
ground bounce instead of extinguishing it. The other 85% follows the
complementary real-shadow weight. Off circuits remain zero and curtains
retain their 84%/10% transmission. This is a deliberately approximate
ground contribution: it does not reproduce all occlusion and shadow
edges of the high-quality source.

Street wash radius grows from 4.2 to 6 m, and the real street spot range
from 12 to 15 m. Window wash footprints grow from 2.3×2.3 m to 4.2×5.6 m
centred 2.8 m outside the pane, with stronger incident-light tint and a
smooth falloff; the outward spot range grows from 5 to 8 m. Porch fallback now covers 4.8×5.3 m (previously 3×3 m),
centred 2.65 m outward with increased source-dependent brightness to better
approximate the detailed porch spot. The high-quality eligibility radius
and outdoor priority policy above change the LOD only, not texture/shadow
resolution, the underlying ceiling BRDF, inward window spots or sun shadows. First-person
selection uses position, not heading; orbit inspection retains focus bias.

Future multi-fixture rooms can extend the two-ceiling-source lookup
deliberately when desk/table/floor lamps are added. Day/night preview is visual
only, not a change to civil time, preferences or circuit state.

This is still direct lighting with an approximate indirect component, not
ray-traced global illumination, spectral transmission, multiple inter-room
bounces, area-light penumbras or exact projection of a rectangular window.
A bounded pool can omit detailed shadows on some nearby sources in a very dense view, and nearby
dynamic shadow maps update on a budget rather than at every uncapped
submission. The intent is to tune GPU quality on Thinker rather than
spend simulation resources on visual lighting.

## B / N and validation

B: active inside/outside circuits, lit/total fixtures, switch/circuit counts,
player/Sim changes, successful trips/unavailable attempts, bedtime-off
changes, relights by a different Sim, and preference-driven curtain changes.
B / Browser additionally reports local graphics quality, active/allocated GPU light slots, eligibility range, approximate/powered ceiling fixture counts, shadow-map resolution and total requested shadow refreshes; these are included in exported JSON. Existing curtain and Life counters remain. N: home circuit states, day/night
curtain and lighting preferences, last physical control action and existing
activity/reason history; All Sims labels control trips. G Verify checks
circuit and identity invariants. Inspection is read-only; stats are exported
through the existing B JSON. Tests cover physical switch visits before bed,
awake household relighting, reach/occlusion, independent circuits, actual
window transmission, render zone data, theme/shader composition and wire
state/reconnect/reset in both owner modes. See the handoff for test results.
