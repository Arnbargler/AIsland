# Exterior doors

Cedar, Sage and Twin Gables have a 1.10 m single door, hinged on the left as seen from the street. Clay and the grocer keep paired doors across openings of 1.42 m and 1.70 m respectively. All swing outward and have brass pulls. Keep a working exterior door in each new building design. Interior openings remain clear.

## Using a door

- Sims open the door on the way in and out. It stays open for the last person in the crossing and closes about one real second after the way clears.
- Walk or run toward an entrance in **F** to open it locally. Pausing in the doorway keeps it clear in that view. If a leaf would hit the observer, step back so it can finish opening. Flying over a house in orbit leaves the door alone.
- Left-click a door in orbit or first person to hold the entrance open for all connected browsers. Click an open panel to release the hold. Sims can finish walking through before the door closes. A hold survives a browser reconnect. Reset simulation clears it.
- **B → Buildings** shows open, held and total entrances. Open includes held doors. Counts reflect the server. First-person inspection is local.

## Authoring

Give the catalogue entry its `door` dimensions and centre in local metres. Set `door.leaves` to 1 (the default) or 2. The opening width determines the jamb positions and the walkable path. The width of one leaf determines how far the door swings into the approach. The compiler derives a stable ID and the world hinge reference from the same coordinates used by the threshold. Recessed and offset porches use the actual wall opening. Keep room for the full outward arc, including the pulls. The usable aperture with the door open must accommodate the portal width. Use a walkable, at-grade approach. Check both directions on a rotated lot, plus access to porch and interior switches. Avoid placing switches behind an open panel.

## Implementation

- `src/server/doors.js` associates route links with their entrance once at compilation. Accepted movement checks the current route and remaining approach distance. A trip to a porch light alone does not request entry. Only doors awaiting closure need a deadline check. The owner checks nearby spatial buckets before closing and holds clear for stopped or following Sims. A door does not take a route reservation or add a new right-of-way rule.
- The server sends only state changes for automatic openings and explicit holds. The current revision and a door sequence protect resets and reconnects. The trusted LAN controls follow the existing light and curtain pattern. Position snapshots are unchanged. A hold is an explicit open request, never a lock.
- `src/shared/doors.js` supplies hinge transforms, a 0.36 s swing duration and the panel sweep used by the walk camera. `src/client/door-view.js` animates just the changing entries. The observer can yield to moving panels without affecting any Sim or another browser. Opaque doors block picks through them.
- `src/client/door-mesh.js` packs one instance per leaf into one draw across the city. A lookup maps either leaf of a pair to the same entrance for picking. Interior faces use existing room lighting. Moving leaves use nearby actor shadow batches and stay out of static depth tiles. They add no local light source, shadow slot or texture.

Run `node --test test/door*.test.js test/shadow-geometry.test.js` to check motion timing, occupied thresholds, manual holds, reconnect, reset, walking and sprinting, picks, rotation and shadow passes.
