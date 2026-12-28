# Surfaces and atmosphere

In a street world, open **G → Surfaces and atmosphere**. All four controls work live and apply to this browser. They share the local storage key `aisland.environment`. **Enable effects** toggles the entire group and keeps the sliders where you left them. **Defaults** restores the values below and switches the group on. These controls never reset the town.

| Control | Default | What to look for |
| --- | ---: | --- |
| Ground weathering | 75% | Light and dark lawn patches, dirt at footings and curbs, wheel tracks, asphalt repairs and worn paint |
| Contact shading | 80% | Soft shading under furniture, tyres and vehicles, beside walls, below sills and under eaves |
| Distance haze | 35% | Softer far streets, especially at twilight. The haze thins as the camera climbs |
| Cloud cover | 40% | Moving clouds over the sun and stars. Above 56% the light shifts gradually toward overcast |

The percentages are effect controls. The cloud slider sets a density threshold, so 40% need not cover 40% of the screen. At full overcast the sun retains 26% of its direct intensity and the sky provides more diffuse daylight. Clouds drift slowly in real time, even while previewing a fixed hour. The [world clock](DAYLIGHT.md), lamp schedules and residents' light decisions are unchanged.

## Compare on Thinker

1. Keep the same seed, AA, resolution, 16-slot quality, instant radius and render cap. Use **G → Sky and sunlight → Noon**. Frame a busy street and keep the camera still.
2. Open **B → Surfaces and atmosphere**. Collect a few steady seconds with the effects on, toggle **Enable effects** in G, then collect another few seconds. Repeat at **Night**. Use **B → Export JSON** to save both parts within the last 60 windows.
3. Compare mean and p95 frame intervals. In uncapped mode these are submission intervals. Where available, the GPU mean times the whole rendered frame, including beams and shadow passes. A GPU sample is requested at most every 100 ms with B open. Timing never waits for a result. Without the WebGL timer extension the panel shows **Unavailable**.
4. In first person, look along a road and at a house foundation, then inspect the furniture at floor level. Check an upper floor with roofs on and off. Fly above the block to see contact fade and the clearer map view. Try full cloud cover, then **Defaults**.

The export includes the saved slider positions under `localGraphics.environment` and the effective values, ground map counts, contact geometry, atmospheric values and GPU sample count under `windows[].client.environment`. Ignore windows with `changedInWindow` set. **Haze at 400 m** estimates the fog blend at that view depth. **Direct sun through clouds** reports transmission, independent of the time of day. Counts for contact geometry are before camera frustum culling. Map sizes are raw base levels. The master switch skips the effects while keeping reusable geometry, texture storage and shader layouts ready for immediate comparison.

## Rendering cost and scope

- Ground wear uses one seeded, two-channel texture derived from the actual relief boundaries and lane paths. It is capped at 2,048 pixels per side. The normal 1 km map uses 2,000 × 2,000 texels, about 7.63 MiB plus mipmaps. The terrain shaders apply wear before lighting. No new ground meshes are needed.
- Each distinct furnished floor plan shares a single-channel contact mask across its rotated copies. Geometry follows floor slabs and the surrounding surface elevations. Building batches are grouped in 128 m cells and culled beyond the fade. Vehicle contacts share the existing interpolated chassis matrices, with at most one additional draw per vehicle class. Contacts fade from 45 to 100 m. These are local shading approximations and follow the authored furniture layout. They neither cast shadows nor respond to light direction.
- The existing sky and star draws share a 256 × 256 noise texture. The scene uses distance fog with a time-dependent tint. Overcast scales the existing sun and hemisphere lights across the whole scene. Individual clouds do not cast moving ground shadows.
- All three effects run on the client. They add no light slots, server simulation work, map data on the wire or new dependencies. High quality retains the 16-slot budget and 12 m instant-switch default on supported hardware.
