# Exterior doors

Cedar, Sage, Twin Gables, Juniper, Canyon, Driftwood and Tern have a 1.10 m single door, hinged on the left as seen from the street. Clay has a 1.42 m pair. All residential doors swing inward. The grocer keeps its automatic outward-swinging 1.70 m pair. Include a working exterior door in every new design. Interior passages remain open.

## Using a door

- In first person (**F**), aim at any visible part of a house door and left-click within **1.5 m** to open or close it. Reach is measured horizontally to the actual panel. From the inside, leave room for it to swing toward you. If prompted, step back and the motion will resume.
- The grocer opens on approach. Click a shop door to hold it open, then click again to release it.
- Orbit view keeps the same click controls at inspection distance. Explicit changes are shared across browsers. A home door you open can be shut by a Sim. Closing waits for the entrance to clear.
- **B → Buildings** shows server totals for open doors, shop holds and entrances. The cumulative home counts show decisions to leave a door open and completed closes by a Sim other than the opener, including doors opened by the player. A close follower can take over regardless of who opened the door.

## Sim behaviour

A Sim on a route across a closed residential threshold stops close to the door on entry or just beyond the inward arc on exit. The pause covers the 0.36 s swing and 0.08 s of delivery headroom. An already open door needs no new pause. Walking to an entry light switch alone does not open the door.

The last person through normally requests a close one real second after crossing. An occupant, stopped walker or close follower keeps the doorway clear until it is safe. A Sim with rebelliousness of 90 or higher has a 10–35% chance of leaving it open, increasing with laziness. The decision uses the seed, Sim ID, entrance ID and crossing number. There is no repeated roll while someone stands there. A forgotten door can stay open indefinitely. A less rebellious Sim walking within reach of the open leaf inside the entrance can shut it even when heading elsewhere.

## Authoring

Give the catalogue entry its `door` dimensions and centre in local metres. Set `door.leaves` to 1 (the default) or 2. Give a home its actual `door.jambDepth` so the pivot sits at the inner edge of the wall. Keep the full arc plus handle and body clearance free of furniture, switch positions and turning paths. The usable aperture must fit the navigation portal when open.

The small houses have a landing 1.85 m inside the threshold. The room and porch switches share a stance outside the swing. Clay has a short return wall for the switches and Sage turns beyond the landing. Check each route both ways on a rotated lot, including controls, and check switch picks with the door open.

## Implementation

- `src/server/doors.js` associates walking links with entrances once. The kernel checks intentional pauses after waypoint transfer, keeps recovery separate from the pause and checks accepted steps against the residential leaf. Only pending closes have deadlines. The grid supplies occupant checks. Dormant open doors require no recurring search.
- A trip that starts or replans inside a recessed home doorway can use its adjoining porch path to retreat when blocked. Recovery walks both directions with collision checks and retains the original destination.
- The existing `set-door` boolean requests open/close for a home and hold/release for a shop. A home never gets a permanent hold. The revision and door sequence protect reconnects and resets. The server sends changes separately from position snapshots. Reset clears doors and counters.
- `src/shared/doors.js` supplies the reach, hinge transforms and sweep checks. The first-person observer has no server body. The browser pauses moving panels locally to avoid clipping that observer. Shop proximity for this camera is also local. Opaque doors block picks through them.
- `src/client/door-mesh.js` packs the leaves into one instanced draw. Interior faces use existing room lighting and moving leaves use nearby actor shadows. They add no local light, shadow slot or texture.

Run `node --test test/door*.test.js test/shadow-geometry.test.js` for the focused checks.
