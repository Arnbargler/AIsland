# Comparing lighting on Thinker

Keep **High · 16 shadowed lights** and the same anti-aliasing,
drawing buffer and display sync setting across runs. The default city
still uses seed 42, 1,000 residents, 500 homes, 100 shops, 500 cars and
50 buses. Restart the server after pulling, then hard-refresh the
browser. No new packages are needed. Start with [the sun, twilight and star checks](DAYLIGHT.md#checks-on-thinker).

## Vehicle lighting

For a matched **Off / Fixtures only / Full** comparison use the
[vehicle test route and B fields](VEHICLE_LIGHTING.md#checking-the-result-on-thinker).
Keep vehicle lighting fixed when comparing other effects against a baseline.

## Porch and interior switches

Keep **G → Local view → Instant light radius** at **12 m**. A previous
40 m experiment will still be saved in that browser. Use night preview
for a visual check. Sims need actual evening on the server clock.

1. Pick a **Home design** in G and try **Home close-up** and **Home interior**.
   Flip the porch switch inside the front door. Both sconces on Cedar,
   Sage and Twin Gables should respond together. Clay has a single sconce
   inside the sheltered entry.
2. In the double bedroom, turn on the bedside lamps separately. Try the
   ceiling and both lamps together, then switch each one off in turn.
   Check the remaining spill on the nightstands and around the window.
3. Click the floor lamp by the sofa and the bedside lamp in the single
   bedroom. Check that the writing desk is clear and the home has four
   clickable lamps in total. Try the bathroom and bedroom wall plates.
   From close up, selected shadows should appear as the lights come on.
4. Compare with **0 m** at the same position, then restore **12 m**.
   Watch **B → Browser** for approximate and powered lamps, shadow
   slots and handovers. **N** lists the circuits for a resident's home,
   including the left and right bedside lamps. Watch for a two-game-minute
   bedside pause in the evening.

For an additional check, leave a light on and move across the radius.
Walking and flying should still use smooth transitions. The setting
affects the next nearby circuit change and never resets the world.

## What to try

1. In **G → Sky and sunlight**, choose **Night**. Check the effective slot count under
   **B → Browser**. Walk a residential street in first person, run back
   and turn around at a porch. Watch the *ground* under lamps and windows
   separately from the shadows of passing cars, people and fences.
2. Fly low through the same street, reverse direction, then orbit a
   fixed point. Watch **Light selection lead** and **Light handover /
   queued**. The lead should settle back to zero while stationary.
   A busy block can still need more than 16 detailed shadows.
3. Stop and compare a quiet street with a busy junction. A stationary
   camera can still have moving shadow casters. The number of refreshed
   maps should follow changes within the lights' reach.
4. Select **Noon** with **Nearby sun shadows** enabled. Pan across
   rooftops, then zoom out and back in. Sun shadows soften at the edge
   of their footprint and fade as altitude passes 75–100 m or distance
   to the orbit target passes 90–120 m. Either can finish the fade.
5. Export **B** JSON separately for each route after the initial load.
   Compare frame p95/p99, actual resolution, slot count and pending
   assignments alongside shadow work. Record the location and direction
   if a brightness step is still visible.

Camera calls and triangles describe the last frame. For rates, divide
`client.lighting.shadowPasses` counts by `client.windowSeconds`.
`sunMaps` is included in `maps`. `peakTriangles` is the largest single
map in the window. GPU timings and displayed FPS require measurement
on the target machine.

## Earlier bungalow and cottage checks on 2026-12-27

Node.js 24 passed all 253 tests with
`node --test --test-concurrency=4 test/*.test.js`. The route tests
walked to every control and back in six homes. Tests also covered
double beds, both house designs, occupancy changes, player overrides,
window transmission, shadow handover and reconnects in both server modes.

All 5,700 switches registered in the default city. The same 600 buildings
kept their IDs, lots and recipes. An evening run from 20:00 to 20:28
passed clearance and identity checks every 600 ticks. Two residents
used bedroom lamps and switched them off for sleep. In a separate
12-resident run over 50 game hours, limiting automatic switch-on to
activity destinations reduced control trips from 405 to 364. The
number of lights on at the end went from 18 to five.

Headless Chromium with SwiftShader clicked all eleven controls on and
off in a generated home connected to a worker server. Each click changed
only its own circuit. The desk and dining lamps lit their surfaces with
the ceiling lights off. The High preset stayed at 16 slots with the
radius at 12 m. These checks do not measure Thinker's GPU performance.

In a frozen full-city night replay, the first-person camera looked
from the hall into the kitchen with the porch on and roofs visible.
All 16 slots were occupied. The kitchen switch refreshed four maps on
the first frame, one for the ceiling and three for the windows. No
maps were queued. The first 384 × 216 frame and the frame 2.05 seconds
later matched pixel for pixel. Turning off the kitchen light released
its four maps and the other five ceiling lights stayed off throughout.

## Earlier lighting and shadow checks on 2026-12-27

Node.js 24 passed all 241 tests with
`node --test --test-concurrency=4 test/*.test.js`. Additional browser
checks used headless Chromium with SwiftShader. The following measurements
are controlled rendering checks, separate from the automated test suite.

### Brightness during a one-second handover

A fixed overhead camera sampled a 448 × 448 ground patch with Modern
textures at 0, 250, 500, 750 and 1,000 ms. Numbers are mean display luma
on a 0–255 scale, rounded to one decimal. The comparison starts with the
cheaper ground light and ends with the detailed spotlight.

| Ground sample | Before, start → end | After, start → end |
| --- | ---: | ---: |
| Street lamp, 1–2 m from centre | 73.6 → 138.0 | 138.0 → 138.0 |
| Porch, inner 0.5 m of the light pool | 60.6 → 111.0 | 111.0 → 111.0 |

The revised values also held at all three intermediate samples for
these regions. The samples used `r-2-3-z-lamp--1-0` and
`home-r-2-3-z-r-5:unit:0:porch`. The cheaper ground calculation has no
occlusion. Detailed shadows, vertical surfaces, moving actors and the
outer edges of the light pool can still change during a handover.

### Cost of refreshing all 16 local maps

One frozen night view used the full city, all circuits powered in the
test client, camera at (−222.72, 11.42, −33.19) and target at
(−231.8, 0, −12.09). Both paths used the same 16 spotlights and forced
all 16 maps to refresh. Only the geometry submitted to shadow passes
changed. This isolates the effect of filtering static and moving casters.

| Submitted work | Original geometry | Local geometry |
| --- | ---: | ---: |
| Shadow draw calls | 6,715 | 65 |
| Shadow triangles | 19,490,930 | 173,363 |
| Peak triangles for one map | 1,514,654 | 15,330 |
| Camera triangles | 1,368,331 | 1,368,331 |

The 512 × 288 RGBA captures matched byte for byte in this view. A
separate full-city check produced 16 initial maps followed by zero on
the next two frozen frames. Hiding roofs invalidated shadows. Daytime
sun strength measured 100%, 50% and 0% at camera heights of 11.42,
87.5 and 145 m on the test path. Recreating the renderer after changing
anti-aliasing rebuilt 16 local maps and one sun map, then settled to zero
on the next unchanged frame. No WebGL errors were reported.

The trade-off is extra setup work and memory. In this city the 347
static depth tiles used 17.8 MiB of typed arrays, plus 1.19 MiB for
ground lighting tables covering 6,265 possible sources. GPU buffers and
textures cost additional memory. The ground shader also evaluates nearby
lights per fragment. See [lighting design](LIGHTING.md) for the culling,
change detection and shader integration details.
