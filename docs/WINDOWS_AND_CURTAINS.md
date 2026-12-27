# Modular glazing and curtains

## Shared window metadata and rendering

All current grocery and home windows are real transparent panes. Existing
frame, sill, mullion, wall openings, physical glass obstacles and walk routes
remain unchanged. The compiler derives stable window IDs from building/part IDs
and adds a unit ID, fabric style, initial state and inside reach points. No map
file migration, generation RNG changes or duplicated window-placement data.
For future multi-unit recipes the glass part can specify `unit`; absent that,
the building is one unit. Apartments themselves are not implemented yet.

The renderer replaces each former opaque glass box (12 triangles) with one
double-sided, two-triangle quad. Open curtains use tinted glass at 16% base
opacity with a small angle-dependent reflection and glint. Closed curtains use
the same quad, 90% opacity, and a fabric texture. No curtain rods, extra meshes,
reflective camera or environment capture. The [higher-quality lighting system](LIGHTING.md) also makes panes cast opaque depth shadows and models the attenuated light on the other side as a real local source. All panes share one
material and texture, batched in the same spatial regions as the buildings.
Transparent depth writes are disabled; intersecting views through several panes
can have approximate region-level blending order. Distant fabric detail fades
to the unit colour at 35–75 m.

Eight original period-appropriate fabrics (ivory linen, sage stripe, dusty
rose, teal damask, ochre check, slate blue, terracotta and buttercream) are
generated in a single 512 by 256 RGB atlas with padded tiles. Regenerate with
`npm run curtain-textures`; files in `assets/textures/curtains` are committed,
including manifest and RGB hashes. A deterministic visual hash of seed and
unit ID chooses the pattern and colour. All windows of a unit match, but
each opens/closes independently. At world initialization shops are open,
and roughly one quarter of home panes have closed curtains. A failed atlas
load falls back to fabric colours. No external image/model dependency.

## Interaction and ownership

Left-click exposed glass (not its solid frame) to toggle a curtain. Dragging
the camera is not a click; walls, furniture and visible roof geometry occlude
picking. Both sides of the pane are interactive. Like other trusted LAN
gameplay, no host token is needed. This is not a player-avatar reach system:
the observer camera can click a visible window at any distance.

The simulation owner holds the mutable state in `src/server/curtains.js`.
Commands specify world revision, stable pane ID and desired boolean state.
Unknown IDs and stale revisions are rejected; duplicate desired states are
no-ops. At most one pending request/client and 120 ms between requests.
Full world/reset/reconnect messages contain a revisioned snapshot of closed
windows; ordered, reliable curtain-state deltas are sent on change only,
not as part of movement keyframes. A delta changes just four dynamic vertex
flags in the shared pane batch. Reset restores the seed-generated defaults;
state is currently in memory, not a saved-game feature.

## Sims

`Curtains.setBySim(slot,id,closed)` is a reusable operation for future resident
behaviour. The actor must actually occupy an interior pedestrian link in the
same building and be within 1.65 m of a visible interior reach point; walls
and furniture block the reach segment. No teleportation, walkable region
changes, new pathfinding or per-tick window scanning.

When Life mode is enabled, the household preference/physical control-trip behaviour in [Building lighting](LIGHTING.md) replaces the provisional toggle. Each pane transmits 84% open or 10% closed of real source light in either direction, with no unconditional night glow. The original demonstration is retained only when Life is off.

In that old mode, a small provisional live behaviour checks only genuine final indoor route
arrivals, not recovery/backtracking waypoints. A stable separate hash selects
one in eight opportunities. If a reachable pane has not changed within 120
simulated seconds, the Sim toggles the nearest eligible curtain. This allows
real Sim operation now without assuming home ownership, schedules, sleep,
occupancy or personality rules. It works without live shop activities as
well. The arrival hook in street-walking.js is now gated on Life being disabled. The cooldown is for the autonomous demonstration, not manual
player operations. In Life mode Sims deliberately walk to reachable curtains; see the lighting document.

## Diagnostics and tests

B / Buildings shows total windows, closed curtains, and changes by player/Sim.
G / Verify includes curtain state invariants. Tests cover deterministic
matching fabrics and atlas pixels, original solid panes, quad geometry and
shader setup, click ray/opaque occlusion, actual interior reach in both
building types, arrival hook/cooldown, and inline/worker synchronization,
reconnect, reset and stale actions. For visual review on Colossus, load shops
and homes, use G close-ups (including night and roof inspection), click
the glass from inside/outside and check two clients see the same change.
The development container lacked a working Chromium executable, so actual
GPU/browser appearance remains a live visual acceptance check.
