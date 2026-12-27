# Small contemporary houses

Every new small house has one storey, two bedrooms, one bathroom and **three bed spaces**. A double has separate approaches on the two sides. A single has its own bedside lamp and a plain writing desk. The reusable banker’s lamp is reserved for other designs. Small houses have no parking bay, driveway or curb cut.

The table shows the original catalogue colours. All plans can use any [exterior scheme](HOME_SHELL_FINISHES.md). Use **Next home** under **G → Home design** to compare examples on the same island.

| Design | Shell width × depth | Catalogue example | Layout |
|---|---|---|---|
| Cedar | 9.4 × 10 m | Honey timber and teal, front gable | Front lounge and kitchen, bedrooms either side of a short rear hall |
| Sage | 7.6 × 12.2 m | Sage and oak, sloping roof | Side passage from an offset entry to a rear kitchen and lounge |
| Clay | 10.4 × 10.4 m | Terra cotta and ivory, flat roof with a trellis | Sheltered entry between the lounge and single room, double at the back |
| Twin Gables | 11.2 × 8.6 m | Rust and warm cream with a saffron entrance | Two bedrooms on one side, wide living and dining area on the other |

Dimensions are outer walls including the footprint of a recessed entry. The generator reserves a 3 m front setback, at least 0.38 m at each side and 0.8 m behind. It trims the unused part of a compatible vacant plot while keeping its frontage midpoint. The recipe specifies minimum space. An authored plot can be larger.

## Compare on Thinker

1. Restart the server with the updated code and reload the browser. Use **G → Buildings on reset** in the street layout. Enter an exact number or drag each slider. **Small houses** runs from 0 to 500 and **Small shops** from 0 to 100. The current shop is the furnished grocery. Beds previewed in G are physical capacity. [Household pairing](RESIDENTS.md#household-and-bed-assignment) can leave some empty.
2. Use four small houses, zero medium houses and zero shops for a compact comparison, then **Reset simulation**. This replaces the world for everyone. For a small population use 12 Sims. The CLI equivalent on the standard city is `npm start -- --homes=4 --shops=0 --count=12`. With the normal population most Sims will have no home in this test.
3. Pick **Home design** and use **Home close-up** or **Home interior**. The latter hides roofs and ceilings for inspection. Check the per-design totals in G and B. F enters first person. Click the door within 1.5 m and leave room for it to swing inward. Night preview makes individual lights easier to see. Test the porch, room switches, three bedside lamps and floor lamp. [Lighting checks](LIGHTING_CHECKS.md) cover the 16-slot budget and 12 m instant radius.
4. Restore 350 small homes, 150 medium homes and 100 shops for a full city. Restore the population and enable Live shop activities again if they were turned off by zero shops. Run the clearance check after resetting. The normal preset also comes back on a bare server restart.

For a fixed seed the shuffle is reproducible. On standard lots each consecutive group of four gets a random permutation, so 500 houses gives 125 of each. A partial group uses a random subset. Only compatible recipes can be drawn for restricted plots. The generator completes roads and grocery placement before the house draws. The selected IDs and individual furniture placements are serialized in the world.

## Construction and access

- `src/shared/small-shells.js` defines the wall strips, window openings, deep entries, roof geometry, trims and porch positions. `src/shared/small-houses.js` adds partitions, room uses, light plates, furnishings and a circulation path in the same local metres. The [contemporary palette](VISUAL_THEMES.md) uses shared atlases.
- The [modular furniture](PHASE3_FURNISHING.md) includes wardrobes, cupboards, a TV console, a coffee table, a two-seat sofa and a dining table with four chairs. The table has two eating positions at its ends. Chairs are individual pieces. Interactions still use standing points, without seated or sleeping poses.
- `src/shared/interior-paths.js` builds the catalogue paths once per recipe, using radius-expanded walls and furniture to choose clear aisles. No per-house search runs during rendering. Both the offset sidewalk spur and the threshold follow the actual entrance, including its recess. The [exterior doors](EXTERIOR_DOORS.md) swing inward. The entry landing and switch positions stay clear of the swing. Cedar, Sage and Twin Gables use a single 1.10 m door. Clay has a 1.42 m pair. Interior passages remain open. World compilation checks the resulting access with the same rules for generated and authored plots.
- The two original recipes remain addressable for earlier authored worlds and regression tests. They are excluded from generation and from the new design picker. See [medium houses](MEDIUM_HOUSES.md) for the one-car category.

Run `npm test` for the full suite. The focused files are `test/small-houses.test.js`, `test/small-shells.test.js`, `test/small-house-lights.test.js` and `test/building-controls.test.js`. They cover the mix, serialization and shop stability, physical trips from sidewalks to each use point and switch and back, shared beds, light operation, glazing, roof removal and reset controls.
