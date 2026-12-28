# Daylight and the island clock

A day takes one real hour at the default 24× rate when the server keeps up with its physics tick target. Both transitions count toward the 45 minutes of daylight. The clock starts at 07:00 on Saturday, 1955-01-01, so a fresh world reaches sunset after 35 real minutes and full night after 37½ minutes.

| Phase | Island time | Real duration at 24× |
| --- | --- | ---: |
| Sunrise | 04:00–05:00 | 2½ min |
| Day | 05:00–21:00 | 40 min |
| Sunset | 21:00–22:00 | 2½ min |
| Night | 22:00–04:00 | 15 min |

## Try it in G

- **Sky and sunlight** affects this browser. Drag **Time preview** by the minute or pick **Sunrise**, **Noon**, **Sunset** or **Night**. The footer identifies the preview. The header and Sims continue following the live world. Recheck **Follow world day/night** to return to live lighting. Reloading also restores live time.
- **[Surfaces and atmosphere](ENVIRONMENT.md)** controls local haze and drifting clouds. Heavy overcast softens the sun while the clock, star pattern and lamp activation times stay the same.
- **Moving sun** defaults on. Turn it off to compare against the old fixed light direction while keeping the sky and light levels on the same schedule. This choice is remembered in the browser. **Nearby sun shadows** remains a separate graphics option.
- **World clock · all players** sets the rate, daylight duration (6–22 game hours in half-hour steps) and length of each twilight (¼–2 hours in quarter-hour steps). G calculates the resulting daylight window and real minutes. **Apply clock and daylight (live)** updates every client without resetting the map, time, traffic or current activity deadlines. A duration change can immediately move the sky into a different phase.
- The live settings survive a reconnect. **Reset simulation** uses the selected values and starts a fresh calendar. A server restart uses its launch options again. The defaults are equivalent to `npm start -- --clock-rate=24 --daylight-hours=18 --twilight-hours=1`. The environment variables are `CLOCK_RATE`, `DAYLIGHT_HOURS` and `TWILIGHT_HOURS`.
- **B** reports the local sky time, phase, star visibility, sun mode and shadow statistics. A JSON export includes the server clock and local preview separately. **N** shows each resident’s preferred sleep hours and low light threshold.

## How it works

The server clock advances by completed physics ticks. A shared function in `src/shared/daylight.js` centres the daylight interval on 13:00. Smooth sunrise and sunset ramps control the sky, streetlights, windows and an estimate of available indoor light. The server uses that estimate at existing resident decisions. Each Sim has a stable threshold for treating a room as dark. A trip to a switch still takes time and can become unnecessary before arrival. Local previews never issue commands to Sims or toggle household circuits.

The client interpolates between server clock samples and stops advancing the sky after 1½ seconds without a sample. The sun rises in the east (+X), reaches 60° over the south (+Z) at 13:00 and sets in the west. Its disc crosses the horizon inside each twilight. **Noon** previews 12:00. The sky and the directional light use the same vector. A fixed pattern of 1,955 stars fades into view as daylight dims. Both layers ignore camera translation, so walking and flying preserve the star pattern. This is an artistic sky with a repeating daily path, independent of latitude and season.

The sun keeps one 1,024² shadow map. Ordinary sun and caster movement share a four-refreshes-per-second budget. Recentring, invalidation and large preview jumps can update immediately. Low sun lengthens shadows, then fades them before the projection reaches the horizon. High quality still has 16 local light slots on supported GPUs and the default instant-switch radius is still 12 m.

Street lamps have 16 staggered activation thresholds. Each lamp’s globe, nearby detailed light, ground pool and contribution through a facing window use the same ramp. The renderer quantizes twilight into 512 increments, reuses cached fixture and window data, and updates light membership when a source enters or leaves the active set. Brightness alone does not require a new local shadow image.

## Checks on Thinker

1. Walk to a post or house corner with roofs visible and nearby sun shadows enabled. Preview 08:00, 13:00 and 18:00. Shadows should point west, north and east respectively and be shortest near 13:00. Compare with **Moving sun** off.
2. Look west at Sunset, then scrub through 21:30–22:00. Watch the lamps and the light on the ground. Look up at night, move and turn. Stars should stay fixed in the sky and disappear behind solid roofs. Check the opposite horizon at Sunrise.
3. Return to **Follow world day/night** for resident behaviour. Compare the B and N panels with the live header. On a second client, preview a different hour and verify that the server clock stays in sync.
4. For performance comparisons keep theme, resolution, AA, light quality, radius, scene and route constant. Compare B exports for moving and fixed sun at the same hour, then repeat in twilight. See [lighting checks](LIGHTING_CHECKS.md) for the broader route.
