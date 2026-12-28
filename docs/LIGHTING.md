# Building lighting, switches and household preferences

## Ownership and modular construction

`src/shared/lighting.js` compiles light descriptors in the building's local
coordinates, from the same recipe/room map used for walls, furnishings and
windows. Rotated lots work without a separate set of coordinates.

Each small house starts dark. Each room has its own wall switch and ceiling
fixture. Cedar, Sage and Twin Gables have a pair of porch sconces. Clay
has one by its recessed entrance. One switch inside the front door operates
that home's porch lights together. Left-click an
exposed plate or the lamp itself in orbit or first person. Walls, roofs
and furniture block the click. Hiding roofs also hides ceiling fixtures.

| Location | Additional clickable lamp | Light range |
| --- | --- | ---: |
| Living room by the sofa | Floor lamp | 3.8 m |
| Double bedroom | Two independent bedside lamps | 2.7 m each |
| Single bedroom | Bedside lamp | 2.7 m |
| Bathroom, kitchen, dining and circulation areas | Ceiling lights only | |

The support model in `src/shared/furniture.js` supplies the bulb position,
height, physical control and standing point. The placement ID keeps a
lamp's identity stable when its support moves. An explicit older furniture
list keeps its contents. Only present supports provide lamps. The shared
room lookup allows two lamps alongside a home ceiling light. A recipe
can specify an off-centre ceiling fixture, plate normal, reachable switch
position and porch fixture positions independently of roof or door shape.
Small houses use the plain `writing-desk-v1`. The reading desks retain
the green banker's lamp for other designs and existing authored placements.
Older bungalow and cottage plans retain their table globe and single porch
light. The bakery has two ceiling fixtures; Willow Foods, Roast King and Quick Mart each have three. Maple Table and Burger World each have three dining-room and two kitchen fixtures.
Each small shop has a single indoor switch, initially on, and a separate switch
for its two exterior sconces, initially off. The plates flank the shop door
on the inside. Maple Table and Burger World have independent dining-room and kitchen circuits, with the kitchen plate on the partition, plus the same separate exterior circuit. The shop plan supplies the spot positions in `ceilings`.
Each shop sign reads that room’s existing fixture power mask. Its lettering
glows with the interior switch without allocating another shadow slot.
Unit-scoped IDs distinguish
devices and rooms within each home. There is no apartment layout yet.

`src/server/lighting.js` owns circuit state. An exposed switch works at
any visible distance for the player. As with curtains, a request needs
the desired boolean, stable switch ID and current revision. Invalid IDs,
stale revisions and excessive requests are rejected. No host token is
required. Each client can have one pending request and must allow 120 ms
between requests. Duplicate states do nothing. Both inline and worker
owners send ordered light-state deltas only on a change. Reconnect sends
the current compact circuit snapshot. Pose packets are unchanged. Server
restart or reset returns to the compiled initial state.

## Household behaviour

`lightPreferences(seed, resident)` is independent of movement and other RNG
streams. Stable preferences derive from identity and traits: anxiety and
frugality bias exterior after-dark preference; frugality/anxiety bias awake
brightness preference; privacy/anxiety bias curtain preferences separately
for day and night. No global household preference or head of household.

On a staggered Life decision, the Sim looks at the current room and the
first available domestic activity. Each Sim compares the shared
[ambient daylight estimate](DAYLIGHT.md) to a personal threshold. When
light is low, a dark destination can prompt a trip to its ceiling switch.
The Sim rechecks conditions on arrival, preserving bedtime switch-off. Sims who prefer
dim light, or are sitting down to eat, favour the local lamp if available.
Passing through a room alone never switches its lights on. The hall has
no domestic activity target and stays under player control for switch-on.
A lit room can already meet their need. A departing Sim gets one chance
to turn a light off, influenced by frugality and laziness. The next
opportunity is at the destination. There is no house-wide cleanup pass.

At bedtime a Sim in a dark bedroom can turn on the lamp nearest their
assigned bed approach, wait two game minutes at that spot and switch it
off. If the ceiling and lamp are on
and reachable together, the Sim can switch off the ceiling first and
then the lamp from the same spot. Sleep can proceed even when a control
is unavailable. Sims avoid brightening a room with a sleeping housemate
or switching off a light on an awake housemate. Arrival checks the room
again and rejects a stale circuit version if someone changed it en route
or during the bedtime pause. Player changes are unrestricted by occupancy.

Porch and curtain preferences stay independent. A 20-game-minute
per-resident, per-device cooldown limits repeated visits. Re-entering
home allows a fresh decision. Departing the room a Sim just lit and
preparing for sleep can override the usual cooldown.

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
changes and preference disagreements can take a while to manifest. Shop
circuits are functional for players. Employee lighting routines can join the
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
  supplies direct illumination when a detailed spot is unavailable. Powered lenses and shades glow. ACES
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
Camera batches stay intact. Shadow rendering uses the same triangles grouped by location.

**G → Lighting quality** defaults to High · 16 shadowed lights (1024² PCF
maps) as requested after the Thinker benchmark. High · 8 retains the same
range, fade, resolution and refresh policy for direct comparisons. Balanced (4 slots with 512² maps) and Distant
only (no local spotlights) remain available. The 16-slot preset requires at
least 22 fragment texture units and 28 varying vectors (conservative room
for the 16 shadow samplers/coordinates, sun, material and room lookups,
and the shared [vehicle beam texture](VEHICLE_LIGHTING.md)).
The browser disables unsupported options and shows its reported limits;
if recreating the renderer makes the selected mode unavailable, it falls
back to a supported lower mode. This is a local graphics setting, not a
world restart. B reports the selected budget, active slots and GPU limits.
For A/B testing, keep the camera, night/day, antialiasing, drawing-buffer
dimensions and active circuits consistent. The graphics target is 1920×1080
at a sustained 60 displayed FPS; the client caps the drawing buffer at
1920×1080 independently of shadow-map resolution. B records the actual
dimensions. Uncapped render submissions are not displayed frames.
The two High presets share the same motion and coverage rules. Both High presets consider sources within 135 m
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
small spatial building-room lookup determines whether the camera is indoors.
Inside or during roof-hidden inspection, ordinary ranking applies.

### Walking and flying

The selector estimates shared horizontal motion of the eye and focus, with
180 ms smoothing, up to 1.5 seconds of lead and a 30 m cap. Walking uses
the eye as its own focus. Turning in place and orbiting a fixed point
produce no new lead. Camera jumps over 6 m and pauses over 250 ms reset
the estimate. Current distance still governs eligibility and brightness.
Prediction affects ranking only, with a bound on how far it can demote
an already nearby source. A source retaining its place receives a 0.68
multiplier on its distance score. Camera-driven rescans are limited to
one per 200 ms. Circuit, curtain and context changes can trigger a rescan.

During normal camera movement, an outgoing powered lamp fades down for
one second before its slot is reused. The incoming light gets its depth
map on assignment and fades up over one second. Reversing a fade starts
from its current brightness.

### Instant light radius

**G → Local view → Instant light radius** defaults to 12 m. Set it from
0 to 40 m in one-metre steps. Zero disables the exception. The setting
is local to this browser and persists across reloads when storage is
available. B shows the radius and exports it in metres under
`localGraphics.instantLightRadius` and `client.lighting.instantLightRadius`.

When the server confirms a circuit change by a player or Sim, the client
measures the 3D distance from the camera to the wall plate or lamp control. This works
in both camera modes, through a doorway and with roofs hidden. Crossing
the boundary, moving the slider, changing curtains or previewing night
does not trigger an instant handover.

Within the radius, the selected sources affected by that switch get
full shadow strength on the first lit frame. That includes light
transmitted through glass in either direction. Existing maps are reused,
then free slots, then slots already leaving the selection, preferring the
most faded and then the farthest. Replaced lights lose their detailed
shadows immediately. The normal ranking and slot limit still apply.

Switch-off always removes the switched contribution immediately and
preserves other light coming through the same windows. A nearby switch-off
also restores newly selected, already powered lights within the radius,
up to the number of maps it freed. Other replacements fade normally.
Multiple changes before the next frame use the final power state.

### Window transmission and room lighting

Open glass at base opacity 16% transmits 84%; closed curtains at opacity
90% transmit 10%, on either side. A powered local room fixture contributes
incident irradiance based on its distance from that pane. Nearby exterior
street/porch light and daylight contribute only when actually present.
Transmitted window sources scale their intensity by the same opacity
fraction. Clear panes show the lit room rather than a bright rectangle;
fabric transmits a subdued tinted fraction from the opposite side. Curtains
emit nothing by themselves. Powered ceiling lights and lamps stay illuminated at any distance,
including in Distant only or in a dense view where all the shadow slots are
occupied. The client records the actual world position, linear source colour,
cutoff range and remaining power of up to three fixtures per room in a
nearest-filtered RGBA32F texture (two texels per fixture, six per room).
The spare alpha channel of the existing room bounce lookup indicates which
fixtures are powered, so dark or empty slots skip the additional reads. This
uses the same samplers and shadow budget. Interior faces and furniture
already carry the room index. The fragment shader evaluates the same downward
spot cone, inverse-square attenuation and Three.js direct-light BRDF using the
material normal. Outside faces have zone zero. This fallback is unshadowed
within a room, not emissive texture brightening: furniture occlusion and shadows
are less accurate, but the room does not switch off when its detailed light
loses a slot. The existing room bounce remains independent.

The actual GPU slot contributes weight w (0–1) and the same fixture’s
analytical source contributes 1−w. This tracks source IDs, not camera distance alone.
A slot eviction gradually restores the full cheaper source, even nearby;
a newly selected slot gradually replaces it. Only changed coverage records
need updating. Switches still control real power, so an off source contributes
zero at every LOD.

Lamp meshes are instanced by style and region. They receive light and
shadows but do not cast their own shadows. Their narrower cone uses the
sign of the stored cutoff range, so both light types share the same
texture and shader loop. A lamp has a ranking multiplier of 1.65 versus
0.78 for a ceiling light. Lower scores win. A very close lamp can still
earn a map. The ceiling and lamp share the room’s windows, so switching
one off preserves the other's contribution. G night preview changes only
the local rendering. Sims follow the server clock.

### Exterior light during a handover

Street lamps, porches and light shining out of windows use the same fixture
pose, linear colour, cone, penumbra, inverse-square attenuation and cutoff
for both levels of detail. `ground-lighting.js` indexes static fixtures into
4 m cells. The ground shader reads nearby sources, tests distance and adds
the remaining unshadowed part of each light through the Lambert material
before tone mapping. Slopes, pavement markings and lawn colours respond
to the illumination. A detail weight of 0.7 leaves 0.3 for that fixture in
the lookup. The earlier terrain-draped patches supply only their constant
15% bounce. The room fallback above continues independently.

The cell index holds every overlapping source, including currently dark
fixtures. The second texture holds source parameters. Power and handover
changes update just the affected colour texels when possible. The previous
two-design seed-42 city used about 1.19 MiB for 6,265 exterior sources. A
renderer rebuild requires a full upload. A curtain change still modifies
both the real and analytical outward light. The analytical part illuminates
terrain, not cars, walls or moving people, and cannot reproduce occlusion.
Some differences remain visible where detailed shadows appear or disappear.

### Shadow updates and geometry

- Each new assignment requires a depth map. Afterwards a changed rendered
  actor pose marks the lights within reach of its previous or current
  footprint. Dirty flags persist until serviced. The cooldown is 125 ms
  on High and 250 ms on Balanced, with one deferred local refresh per frame.
  These are minimum intervals. A clean map has no periodic refresh.
  Roof visibility and renderer changes also invalidate relevant maps.
- The sun uses an 84 m orthographic map with 1,024 texels per axis. Its
  camera snaps along the light's axes in whole texels. A continuous mask
  follows the eye or target and fades from 30 to 37 m on either shadow axis.
  Shadow strength fades between 75 and 100 m of altitude or 90 and 120 m
  eye-to-focus distance. At zero weight no map refresh is requested. The
  sun updates on recentering, invalidation and large preview jumps.
  Ordinary solar motion and moving casters share a four-refreshes-per-second
  budget. The moving projection keeps a square footprint on the ground.
  Shadows fade out near the horizon. See [Daylight](DAYLIGHT.md).
- Buildings, furnishings and panes contribute position-only triangles
  grouped into 32 m tiles. Whole faces and their actual bounds are retained,
  including boundary straddlers. Roof triangles occupy a removable suffix.
  The original geometry is used for selective home-only casting. The
  seed-42 city adds 347 tiles with 17.8 MiB of typed arrays plus GPU resources.
  The visible mesh batches and picking geometry are unchanged.
- Each shadow pass copies only nearby rendered Sim, body, glass, roof and
  wheel transforms into reusable instance buffers. Multiple maps drawn in
  one frame have independent buffers. The original camera casters are
  restored even on an exception. The Three.js r180 integration wraps
  `shadowMap.render` before the default render-counter reset. Recheck that
  ordering, the shader chunk hooks and the per-frame instance upload rule
  when upgrading Three.js.

This is still direct lighting with an approximate indirect component, not
ray-traced global illumination, spectral transmission, multiple inter-room
bounces, area-light penumbras or exact projection of a rectangular window.
A bounded pool can omit detailed shadows on some nearby sources in a very dense view, and nearby
dynamic shadow maps update on a budget rather than at every uncapped
submission. The intent is to tune GPU quality on Thinker rather than
spend simulation resources on visual lighting.

## B / N and validation

B shows active inside/outside circuits, lit/total fixtures, lamps on,
bedtime lamp uses, switch-offs prevented at arrival, switch/circuit counts,
player/Sim changes, successful trips/unavailable attempts, bedtime-off
changes, relights by a different Sim, and preference-driven curtain changes.
B / Browser keeps the camera draw and triangle counters for the last
rendered frame. `client.lighting.shadowPasses` reports maps, the subset
for the sun, draw calls, submitted triangles and maximum triangles for one
map over the client window. Compare rates using `client.windowSeconds`.
The cumulative local update request count is separate. B also reports
sun strength, forecast distance, pending assignments, dirty maps, ground
sources and static depth geometry memory. See the
[Thinker lighting comparison](LIGHTING_CHECKS.md) for the test procedure. B also shows how many powered lamps use any approximate light.
N shows named home circuit states, day/night
curtain and lighting preferences, last physical control action and existing
activity/reason history. All Sims labels control trips and bedtime pauses. G Verify checks
circuit and identity invariants. Inspection is read-only; stats are exported
through the existing B JSON. Tests cover physical switch visits before bed,
awake household relighting, reach/occlusion, independent circuits, actual
window transmission, render zone data, theme/shader composition and wire
state/reconnect/reset in both owner modes. See the handoff for test results.
