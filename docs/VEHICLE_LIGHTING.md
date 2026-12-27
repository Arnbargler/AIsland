# Vehicle lighting

The normal city has 500 cars and 50 buses. Every vehicle can show two warm headlights, red running lights and brighter brake lights. Buses also have amber markers. The client projects nearby low beams in a separate pass and leaves all 16 local shadow slots available for buildings and streetlights. The 12 m instant-switch radius still applies to household controls.

## Local controls

Open **G → Headlights and brake lights** in a world with traffic. Each setting takes effect on the next frame, persists in this browser and leaves other players and the server unchanged.

| Setting | Default | Effect |
| --- | --- | --- |
| Vehicle lighting | Full | Off hides all vehicle lights. Fixtures only retains lenses, markers, brake lights and distant points. Full adds projected light. |
| Headlight range | 30 m | Adjust from 10 to 50 m. At 30 m the two beams span roughly 10 m together. |
| Headlight brightness | 100% | Adjust from 25 to 200%. Affects headlamps and their projection. Brake lights stay independent. |
| Vehicle light obstruction | On | Clip each beam against nearby vehicle bodies and building footprints. |
| Headlight glow | On | Add a soft halo strongest when looking towards oncoming lights. Distant points remain visible when disabled. |

Use **G → Sky and sunlight → Night** to test at any hour. At twilight, each vehicle has its own repeatable switch-on threshold and a short fade. Daylight suppresses the running lights and beams. Braking remains visible in daylight. **Follow world day/night** resumes live lighting.

## How the renderer works

- The existing rear-axle position, heading, type and shared vehicle dimensions place the lenses and the beam origins. Both use the same interpolated pose as the vehicle body. Two instanced batches per vehicle type cover lenses and glows. At 100–250 m the lens geometry fades into points. Turning away or looking down from above changes the apparent glow.
- The stopped flag holds the brake lamps on. For moving traffic the client estimates deceleration from two consecutive pose intervals using simulation ticks. It uses a 1.5 m/s² threshold and a short 150 ms hold to avoid flicker. It drops invalid history after discontinuities, identity changes or resets. The timing is independent of the civil clock, network arrival jitter and rendering speed. This is a visual estimate. The simulation and 20-byte vehicle records are unchanged.
- At full strength within 60 m, projected light fades towards 100 m. Walking centres the projection at the eye. Orbiting keeps it on the target even from high above. A north-up, texel-aligned 200 × 200 m map covers that area. Nearby beams taper again at its outer edge so the texture boundary stays invisible.
- Two fans per vehicle use 17 rays apiece. Each ray stops independently, which lets light pass beside a narrow obstruction. A 12 m spatial grid indexes static building bounds and nearby vehicle boxes, including unlit vehicles. The impact margin allows filtering to light the actual face of the blocker. These are approximate silhouettes. Buildings can stop light at an open doorway, and small objects and pedestrians do not cast individual headlight shadows.
- One additive draw writes four directional contributions to a 1024² RGBA8 target without depth or mipmaps. Opposite directions are kept separate so oncoming traffic lights the correct sides of objects. The 4 MiB target is allocated on demand. Projection is skipped with no active beams and the target is released on switching to Fixtures only or Off, resetting the world or recreating the renderer.
- Road and marking materials, pedestrians, vehicle surfaces and lower exterior walls sample that shared texture. The lighting respects surface colour and normal, fades to zero at 1.85 m above road level and excludes interior wall zones. A gradual brightness limit keeps overlapping beams in a queue from turning the street white. There are no new Three.js lights or shadow maps. The stationary streetlight grid remains separate.

## Checking the result on Thinker

1. Use the default city, High · 16, a fixed night preview and a busy intersection. Compare **Off**, **Fixtures only** and **Full** with the same view, rendering cap, resolution, theme and antialiasing. Let initial loading and shader compilation settle. Record the same length of time for each mode.
2. Stand beside a crosswalk. Watch a turning vehicle light the paint, curb and passing Sims. Look along a queue and toggle obstruction. Light should land on the leading vehicle, with some spill around its sides.
3. Try Noon. Watch the red lights brighten under braking and remain bright while stopped. At Sunset, scrub through the transition and look for staggered activation.
4. Fly up and back down. Check the gradual change from lenses to points and back. Try rotating in place and switching between day and night previews.
5. Keep **B → Vehicle lighting · browser** open during timed comparisons. It shows lit and braking vehicles, projected vehicles, clipped and total beams, triangles, vertex upload, map size and cumulative update count, shadow slots and mean CPU submission time. A beam counts as blocked if any of its rays was shortened. CPU timing runs only while B is open and excludes GPU completion and the main scene draw. Compare the browser frame-time percentiles as well.
6. **B → Export JSON** includes the settings at export under `localGraphics.vehicleLighting`, the most recent sampled values under `client.vehicleLighting` and each retained sample under `windows[].client.vehicleLighting`. Camera rendering, local shadows and the offscreen beam pass have separate counters.

## Focused tests

```sh
node --test test/vehicle-lamps.test.js test/beam-geometry.test.js test/headlights.test.js test/vehicle-light-controls.test.js
```
