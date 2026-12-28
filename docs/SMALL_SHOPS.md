# Small shops

**G → Shop design** selects a real building near the town centre. **Shop close-up** frames the frontage and **Shop interior** lifts the roof. Change designs with the roof lifted to compare the layouts. **B → Buildings** lists each design count, total parking and doorway activity. **N** identifies each employed resident’s job and actual work status.

| Design | Building width × depth | Usual lot | Parking | Display and checkout positions |
| --- | --- | --- | --- | --- |
| Bakery | 7.2 × 9 m | 9 × 13 m | None | 5 browse, 1 customer, 1 clerk |
| Willow Foods | 12 × 9.5 m | 14 × 17 m | 2 front bays | 9 browse, 1 customer, 1 clerk |

The **Small shops** setting controls the combined total. Set it to two on the default map for one of each. The default 100 shops on seed 42 split evenly. The 50 Willow Foods locations add 100 parking spaces to the 150 at medium homes. Each marked bay is 2.9 × 5.2 m with a driveway and a flush curb. The front walk stays clear of both bays. The current circulating traffic does not make parking trips.

The bakery has a timber gable, a glazed gold door on the right, a pastry stand and rolls in the window, three rear bread racks and a side counter. Willow Foods has a stepped brick entrance on the left, a curved teal canopy and glazed double doors. Three sloped window bins, a fourth produce bin, a pantry rack and four cold cases surround the aisles. The curved end panel is opaque. Each shop has working automatic [doors](EXTERIOR_DOORS.md), two wall lamps on an exterior switch and a separate ceiling switch. The lettering glows when the ceiling lights are on. Click a door to hold it open or release it. Display panes retain their own curtain controls.

## Generation and editing

- The world saves a stable lot ID, building ID, recipe and editable furniture placements. Both old grocery prototypes were retired. Regenerate old test maps or replace their placements and furniture with a new recipe on a suitable parcel.
- The catalogue in `src/shared/small-shops.js` combines `shop-shells.js` with `shop-interiors.js`. The two IDs are `bakery-v1` and `willow-foods-v1`. Local +Z faces the pavement. Each plan supplies its own entrance offset, storage, fixtures, clearance and setbacks.
- The generator shuffles compatible designs in seeded pairs and favours narrower plots for the bakery. It trims selected lots around the original frontage centre. An independently seeded shop draw keeps house selection and the road layout reproducible. If a wider site is unavailable, the bakery can still use smaller plots.
- The compiled doorway, sensor, walk, interior links and exterior landing use the same threshold. The existing claim and movement systems handle browsing and checkout conversations. Each work slot adds a clerk job. Named residents use the roster. In the anonymous activity test, staff are chosen before the nearest customers, so busy shops cannot take every nearby candidate before adjacent checkouts are staffed.
- Bread, pastry and packet geometry belongs to instanced shelf models. Produce and cold stock reuse the approved tiles. Their detail fades between 18 and 26 m. Both wordmarks share one atlas tile, one material and the existing shop light state. Rebuild with `npm run building-textures` then `npm run theme-textures`.

## Checks

For a small test, run `npm start -- --layout=streets --shops=2 --count=24 --residents=1 --activities=1 --free-walking=1 --cars=0 --buses=0`. In **G** inspect both designs at noon and at night. Walk or sprint through each door, check the switch plates beside the entrance and test both sides of the checkout. For the mixed city use bare `npm start`.

The focused automated checks include opposite flows, stationary blockers, round trips to every use position, editable furniture, parking and sidewalk clearance, glass door picking, circuit state, generated textures, clerk assignments and a worker reset. Run `npm test` for the full suite.
