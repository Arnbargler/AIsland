# Window coverings

Left-click exposed glass from either side to open or close that window’s
covering. Each window operates independently, even in a room with several
matching blinds. Frames, furniture, walls and visible roofs block clicks.
Dragging the camera does not toggle a window. The inspection camera can click
any visible pane at any distance. No host token is required on the trusted LAN.

## Generation

The residential palette includes the following options.

| Covering | Choices | Typical placement |
|---|---|---|
| Horizontal Venetian blinds | Pearl, maple, walnut, oat | Bathrooms, garages and most kitchens |
| Vertical blinds | Porcelain, flax, eucalyptus, sand | Large living room windows and some kitchens |
| Fabric curtains | Ivory linen, sage stripe, slate blue, buttercream | Especially bedrooms |

The compiler uses the room assignments from [building lighting](LIGHTING.md).
This includes upper floors and shared stairwell windows. The world seed, unit
ID and stable room ID determine the type and finish. The same house can have
different coverings in different rooms. Shops retain the original eight
fabric choices with one style per unit. Each home pane has a one-in-four chance
of starting closed. Shop windows start open.

The compiler still derives window IDs from the building and glass part IDs.
A glass part can specify a unit. Without one, all windows belong to the
building’s single unit. The visual hashes do not consume movement or world
generation random numbers. No migration is needed for saved map definitions.

## Rendering

Each pane uses one double-sided transparent quad. It shares a material and
atlas with all other panes in its spatial batch. Open windows show glass with
16% base opacity, an angle-dependent reflection and a glint. Closed blinds
and curtains use 90% opacity. The lighting system treats the pane as an opaque
shadow caster, then models transmitted light from the other side using the
same 84% open and 10% closed fractions. Transparent depth writes are disabled,
so overlapping windows may blend in approximate order at a distance.

The offline generator bakes pleats and seams, slat shadows, lift cords,
vertical vanes and hems into a 512 × 512 RGB atlas of sixteen padded tiles.
Small windows use a crop along the relevant axis to preserve the approximate
slat spacing. There are no additional slat meshes, lights or texture samplers.
Detail fades to the covering’s base colour at 35–75 m. The same colour is
available if the atlas cannot load. Opening hides the covering in one step.
There is no intermediate tilt or draw animation.

Run `npm run curtain-textures` to rebuild the base atlas and manifest in
`assets/textures/curtains`, then `npm run theme-textures` for the contemporary
pack in `assets/textures/themes/modern`. Commit the changed assets with the
generator and catalogue.

## State and Sim behaviour

The simulation owner keeps mutable state in `src/server/curtains.js`.
Commands carry the world revision, stable pane ID and desired boolean state.
The server rejects stale revisions and unknown IDs. Repeating the current
state has no effect. Each client can have one request pending and must leave
at least 120 ms between requests. World, reset and reconnect messages carry
a revisioned snapshot of closed windows. Ordered state changes update four
vertex flags per pane outside the movement packets. Reset restores the seeded
defaults.

With domestic activities enabled, Sims walk to reachable controls according
to their [lighting and privacy preferences](LIGHTING.md). The actor must
occupy an interior link on the correct floor of the building and stand within
1.65 m of a clear interior reach point. Furniture and walls can block access.
Some windows have no reachable stance from the current indoor aisles.

With Life off, the earlier demonstration runs only at genuine final indoor
arrivals. A separate hash chooses one in eight opportunities. The Sim toggles
the nearest reachable pane that has remained unchanged for at least 120
simulation seconds. Player actions have no such cooldown.

## Verification

Use **G → Home design** to inspect a house, then click individual panes from
inside or outside. Compare day and night and check that another client sees
the same state. **B → Buildings** reports closed windows and changes made by
players and Sims. **G → Verify** checks state invariants.

The window and theme tests cover all eight plans, stable room assignments,
opening state, shop fabrics, regenerated pixels, slat direction and scale,
pane geometry, shader flags, picking and Sim reach. Server tests exercise
inline and worker synchronization, reconnects, resets and stale requests.
