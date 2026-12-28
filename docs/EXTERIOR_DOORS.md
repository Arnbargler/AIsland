# Residential and shop doors

Cedar, Sage, Twin Gables, Juniper, Canyon, Driftwood and Tern have a 1.10 m single front door, hinged on the left as seen from the street. Clay has a 1.42 m pair. Every medium house also has its own 1.10 m back door, hinged on the left when viewed from the yard. Hinged residential doors swing inward. The Cove has sliding glass doors on its upper balconies. The bakery has a single mustard-framed glass door with a 1.70 m opening. Willow Foods has a pair of teal-framed glass doors with a combined 1.80 m opening. Roast King has a pair of dark green glazed doors with a combined 1.80 m opening. Quick Mart, Maple Table and Burger World also have glazed double doors (1.80 m combined clear opening). All shops swing outward automatically. Include a working exterior door in every new design. Interior passages remain open.

## Using a door

- In first person (**F**), aim at any visible part of a house door and left-click within **1.5 m** to open or close it. Reach is measured horizontally to the actual panel. From the inside, leave room for it to swing toward you. If prompted, step back and the motion will resume.
- All shops open on approach. Click the door frame, pull or glass to hold the entrance open. Click again to release it. The display windows beside the door retain their own curtain controls.
- Orbit view keeps the same click controls at inspection distance. Explicit changes are shared across browsers. A home door you open can be shut by a Sim. Closing waits for the entrance to clear. Front and back doors operate independently. Try **G → Home design → Backyard** to see the rear entrance of a medium house.
- **B → Buildings** shows server totals for open doors, shop holds and entrances. The cumulative home counts show decisions to leave a door open and completed closes by a Sim other than the opener, including doors opened by the player. A close follower can take over regardless of who opened the door.

## Sim behaviour

A Sim on a route across a closed residential threshold stops close to the door on entry or just beyond the inward arc on exit. The pause covers the 0.36 s swing or slide and 0.08 s of delivery headroom. An already open door needs no new pause. Walking to an entry light switch alone does not open the door.

At a rear door, an arriving resident makes room for someone leaving. The incoming resident walks to the side of the outside landing opposite the departing person's next turn. Once clear, they line up with the doorway and continue their original trip. The same physical collision checks apply throughout. This uses the clear strip alongside the rear wall on lots with at least 1.5 m of yard depth.

The last person through normally requests a close one real second after crossing. An occupant, stopped walker or close follower keeps the doorway clear until it is safe. A Sim with rebelliousness of 90 or higher has a 10–35% chance of leaving it open, increasing with laziness. The decision uses the seed, Sim ID, entrance ID and crossing number. There is no repeated roll while someone stands there. A forgotten door can stay open indefinitely. A less rebellious Sim walking within reach of the open leaf inside the entrance can shut it even when heading elsewhere.

## Private apartment entrances

The Kiln and The Cove have a working street entrance and a numbered, inward-opening timber door between each unit and its shared hall. The click distance, Sim pause and closing rules apply to both door types. The apartment threshold stays on the interior route. Each floor has independent clearance, animation, light zones and picking, so a walker on the ground floor cannot hold the door upstairs.

Supply each unit's `door` at the hall face in building-local coordinates, including its outward normal, clear width and height, jamb depth and hinge side. The unit ID determines the plaque and door ID. Use one clear navigation link across the aperture and reserve the open leaf's hinge strip. The optional `waiting` point is a checked side aisle inside the apartment where an exiting housemate can yield to an arrival. Ordinary swept movement and collisions still apply.

## Balcony doors

In [The Cove](SMALL_APARTMENTS.md#the-cove), each upper apartment has a glass panel that travels 1.38 m sideways. Click the glass, pull or frame within the usual reach. The adjacent fixed pane has its own covering. A closed blind takes the first click from indoors when it hides the open panel. Sims use the residential opening and courtesy closing rules. The whole track must be clear of people on that floor before the panel closes.

The unit's `balcony` describes the opening, track displacement and seat centres in local metres. The front wall has a real opening with two jambs, a head and a low track. One link crosses it and two private links lead to the chairs. The slider has a separate ID from the unit's hall door. Walkers above and below have independent routes, door states and seat claims.

## Authoring

Give the catalogue entry its `door` dimensions and centre in local metres. Set `door.leaves` to 1 (the default) or 2. Give a home its actual `door.jambDepth` so the pivot sits at the inner edge of the wall. Keep the full arc plus handle and body clearance free of furniture, switch positions and turning paths. The usable aperture must fit the navigation portal when open.

Small and medium houses have a landing 1.85 m inside each threshold. The room and porch switches share a stance outside the swing. Clay has a short return wall for the switches and Sage turns beyond the landing. Check each route both ways on a rotated lot, including controls, and check switch picks with the door open.

For a rear entrance, give the recipe a `rearDoor` in the same plan frame, with a clear opening through the rear wall. Reserve the entire inward arc. Connect the indoor landing to the yard landing with a dedicated doorway link. Its `door` field identifies the rear entrance. The opening faces away from the street, so its two horizontal axes reverse. Sample lighting just inside the opening in the original house coordinates.

## Implementation

- `src/server/doors.js` associates walking links with entrances once. The kernel checks intentional pauses after waypoint transfer, keeps recovery separate from the pause and checks accepted steps against the residential leaf. Only pending closes have deadlines. The grid supplies occupant checks. Dormant open doors require no recurring search.
- A trip that starts or replans inside a recessed home doorway can use its adjoining porch path to retreat when blocked. Recovery walks both directions with collision checks and retains the original destination.
- The existing `set-door` boolean requests open/close for a home and hold/release for a shop. A home never gets a permanent hold. The revision and door sequence protect reconnects and resets. The server sends changes separately from position snapshots. Reset clears doors and counters.
- `src/shared/doors.js` supplies the reach, hinge and track transforms and sweep checks. The first-person observer has no server body. The browser pauses moving panels locally to avoid clipping that observer. Shop proximity for this camera is also local. When sprinting towards an automatic door, the observer waits outside the leaf sweep until it opens. Door leaves block picks through them, including the clear glass.
- `src/client/door-mesh.js` uses one instanced draw for residential exterior leaves and one for numbered unit doors. Apartment plaques share a shader with the leaf and require no per-door textures. Shop doors and balcony sliders each use two shared draws. The frames and transparent glass share one set of transforms per type. Interior frame faces use existing room lighting. Moving leaves use nearby actor shadows, with both parts of a shop leaf culled together. They add no local light, shadow slot or texture.

Run `node --test test/door*.test.js test/apartment-door*.test.js test/*balcony*.test.js test/shadow-geometry.test.js` for the focused checks.
