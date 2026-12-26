# First-person inspection camera (2026-12-26)

The header **First person** button (or **F**) drops the current orbit camera's X/Z to 1.65 m above the flat ground and levels its pitch while retaining its horizontal heading. If the current X/Z is outside the map, clamp to the edge; if it is inside a solid, find nearby clear ground (a bounded search in 0.25 m rings out to 24 m). If no clear point can be found the camera stays in orbit mode and reports that fact. There is no server spawn or teleport of a Sim.

| Input | Action |
| --- | --- |
| WASD | Walk forward/back/strafe at 1.8 m/s |
| Shift + WASD | Run at 4.5 m/s |
| Left or right mouse drag | Look around; pitch clamped just short of vertical |
| Left click without dragging | Existing window/vehicle/Sim inspection |
| F, Escape or header Orbit view | Return to orbit above the current location |

Drag was chosen rather than pointer lock so users can keep interacting with the existing panels and click curtains on trusted-LAN HTTP. Diagonals are normalized; elapsed time, not render count, drives movement. Q/E elevation remains orbit-only. Existing close-ups, Fit map, Follow Sim and inspector centering switch back to orbit mode. Reset/reconnect installs a new revision and discards the old camera collision index. Antialiasing recreation retains the active camera mode. B JSON exports include camera mode.

## Client-only architecture

`src/client/walk-camera.js` provides a small testable camera pose/controller and indexed static clear-space query. The browser uses the compiled building wall/door/window and independent furniture rectangles, original primitive obstacles and lamp bases. Radius 0.24 m is the observer clearance, not a change to the simulation's Sim radius. An eight-metre grid of expanded rectangles is built lazily once per world revision, not rebuilt per frame. Conservative segment/rectangle sweeps avoid clipping through solid walls and furniture; on contact the camera attempts axis-aligned sliding, with bounded bisection to approach the obstacle. The geometry is at grade, so no physics engine, jumping, stairs, vehicle boarding, dynamic collider sync or network input needed. Near clipping is 0.08 m in walk mode, restoring orbit clipping on exit.

The camera is a **non-authoritative local observer**, not a resident or collision body in the simulation. Sims and vehicles may pass through it; it does not make them yield, reserve roads, occupy a furniture use slot or otherwise change behaviour. That is deliberate for this inspection slice, not final player-character mechanics. A future real multiplayer/avatar milestone must implement server-owned player movement, snapshots, physical interaction and traffic rules separately; this observer should remain available for inspection.

All 152 automated tests passed. New tests cover clear/blocked drop and map edge, no tunnelling, sliding, frame-rate-independent walking, running, diagonal normalization, pitch independence and passing through real house apertures in four orientations while furniture stays solid. Real WebGL mouse and keyboard feel on Thinker remains to be checked; local installed Chromium wrapper does not have its browser executable. No long soak needed.
