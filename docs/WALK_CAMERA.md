# First-person inspection camera (2026-12-26)

The header **First person** button (or **F**) drops the current orbit camera's X/Z to 1.65 m above the [local finished surface](SURFACE_RELIEF.md) (flat ground in primitive layouts) and levels its pitch while retaining its horizontal heading. If the current X/Z is outside the map, clamp to the edge; if it is inside a solid, find nearby clear ground (a bounded search in 0.25 m rings out to 24 m). If no clear point can be found the camera stays in orbit mode and reports that fact. There is no server spawn or teleport of a Sim.

| Input | Action |
| --- | --- |
| WASD | Walk forward/back/strafe at 1.8 m/s |
| Shift + WASD | Run at 4.5 m/s |
| Stairs | Walk normally on both flights and turn on the half landing. See [medium houses](MEDIUM_HOUSES.md). |
| Mouse movement | Free look without pressing a button; pitch clamped just short of vertical |
| Left click (captured mouse) | Use the centre aiming dot for doors, windows, switches, lamps and inspections |
| Escape | Release the mouse and stay at the current first-person position |
| Click the scene after Esc | Capture the mouse again |
| F or header Orbit view | Return to orbit above the current location |

The user requested button-free mouse look. The header button and F request browser Pointer Lock on the stable viewport (not the replaceable renderer canvas); relative mouse movement changes yaw and pitch, including when no buttons are held. Esc releases the cursor so the panels can be used without leaving the first-person camera. Click the viewport to recapture; that capture click does not also activate an object. A small centre aiming dot identifies the existing interaction ray while captured. Native pointer-lock loss, focus loss, leaving walk mode, reset and reconnect clear held input and release capture; a late capture after exit is released. If the browser does not support or denies pointer lock, the previous drag-to-look and click interaction remain as a fallback. No automatic recapture. Diagonals are normalized; elapsed time, not render count, drives movement. The shared surface relief supplies eye-base height, eased during movement and at rest; curb transitions do not modify horizontal speeds or collisions. Q/E elevation remains orbit-only. Existing close-ups, Fit map, Follow Sim and inspector centering switch back to orbit mode. Reset/reconnect installs a new revision and discards the old camera collision index. Antialiasing recreation retains the active camera mode. B JSON exports include camera mode.

## Client-only architecture

`src/client/walk-camera.js` provides a small testable camera pose/controller and indexed static clear-space query. The browser uses the compiled building wall/door/window and independent furniture rectangles, original primitive obstacles and lamp bases. Radius 0.24 m is the observer clearance, not a change to the simulation's Sim radius. An eight-metre grid of expanded rectangles is built lazily once per world revision, not rebuilt per frame. Conservative segment/rectangle sweeps avoid clipping through solid walls and furniture; on contact the camera attempts axis-aligned sliding, with bounded bisection to approach the obstacle. An additional local check uses the current [door panel angles](EXTERIOR_DOORS.md) for walking, sliding and safe entry from orbit. Walk toward a door to open it locally or click it to hold it open across browsers. Near clipping is 0.08 m in walk mode, restoring orbit clipping on exit.

The camera is a **non-authoritative local observer**, not a resident or collision body in the simulation. Sims and vehicles may pass through it; it does not make them yield, reserve roads, occupy a furniture use slot or otherwise change behaviour. That is deliberate for this inspection slice, not final player-character mechanics. A future real multiplayer/avatar milestone must implement server-owned player movement, snapshots, physical interaction and traffic rules separately; this observer should remain available for inspection.

The original 152-test milestone covered clear/blocked drop and map edge, no tunnelling, sliding, frame-rate-independent walking, running, diagonal normalization, pitch independence and passing through real house apertures in four orientations while furniture stays solid. A fake-document input regression additionally exercises mouse movement without held buttons, native release, recapture, late grant and unsupported/denied capture. Real browser pointer-lock and WebGL feel on Thinker remain to be checked; the local installed Chromium wrapper does not have its browser executable. No long soak needed.
