# Medium houses

| Design | Footprint | Storeys | Bed spaces | Rooms for sleeping | Parking |
|---|---|---:|---:|---|---|
| Juniper | 8 × 8.8 m | 2 | 5 | Double, twin, single | Open bay on left |
| Canyon | 14 × 10.2 m | 1 | 5 | Double at each end, single | Garage on left |
| Driftwood | 10.4 × 8.8 m | 2 | 6 | Two doubles, two singles | Garage on right |
| Tern | 7.4 × 8.8 m | 2 | 4 | Double, two private singles | Open bay on left |

Footprints include enclosed garages. Each home has a 3 m setback, a separate path to an inward-opening single front door, an unblocked inner passage, and one 2.9 × 5.2 m vehicle space. Both garages have a light switch and a pedestrian opening into the house. The vehicle shutters stay closed. The current test traffic does not enter driveways. Interior passages remain open. The shared family table uses four chairs and two standing eating positions at the ends.

## Tern

Look for the apricot door, pale ash ground floor and marine teal siding under a roof that rises to the right. The dining window faces the street. A path past the TV keeps the rear kitchen accessible when both sofa seats are occupied. The WC and laundry share a room beside the stairs.

The two single bedrooms face the street, separated by a full bathroom. Each has a side wardrobe and a lamp at the foot of the bed to leave the entrance clear. The rear double has a writing desk, a wardrobe and a separate lamp and approach on each side of the bed.

## Try it on Thinker

1. Pull the update, restart the server and hard-refresh the browser to load the new catalogue.
2. In **G → Buildings on reset**, set Small houses to 0 and Medium houses to 4. On the default map this draws one of each. For a full-house test set 20 residents, no shops or traffic and enable domestic activities. Resetting affects everyone connected.
3. Choose **Home design** and **Home close-up**. Inspect Juniper, Driftwood and Tern with **Ground floor** and **Upper floor**. Canyon uses **Home interior**. In **F**, walk through the front door and take the left flight up, turn on the rear landing and take the other flight to the bedrooms. The ground-floor cutaway is cleared when you enter first person.
4. Check lamps, room and porch controls, curtains and the garage. Look for light leaks on the stairwell. **B → Buildings** reports actual placement and bed counts. **N** shows assignments and home circuits. No changes to the 16 light slots or the 12 m instant radius.

The default preset has 350 small and 150 medium homes, 100 groceries, 1,801 bed spaces and 350 parking spaces on seed 42. The medium mix is 37 Juniper, 38 Canyon, 38 Driftwood and 37 Tern. Small and medium use separate seeded shuffle bags and share a 500-home limit. On maps with only narrow lots, a design can repeat if the wide bungalow will not fit. Each house count accepts an exact value or a slider. G previews a capacity range because the final mix depends on compatible plots. The CLI accepts `--homes` (small), `--medium-homes` and `--shops`. Setting either house flag explicitly defaults the other to zero. The same applies to HOMES and MEDIUM_HOMES.

## Geometry and movement

- The shared shell kit places walls and openings from each plan. The house recipe provides the stair aperture, rooms, partitions, fixtures, furniture and circulation points in the same local metres. No medium-specific code runs in the tick loop. Furniture and walls only exclude placements on the same level. All beds, switches and activity slots use the same navigation graph as other buildings.
- Lot selection reserves broad plots first. Where needed, the irregular generator checks a 40 cm extension on each side of a 14 m straight frontage against roads and neighbouring plots. Juniper and Tern each sit 1.61 m to the right of the lot centre to leave room for an open bay. Driveway and front path stations are measured independently from the frontage midpoint.
- The compiler builds a clear aisle graph per floor and joins it through a two-flight staircase. Floors are 2.85 m apart. Treads, upper slab, guard and central divider use the same bounds as the half landing. The local observer and the server interpolate the grade over each run. Household claims, collision, obstruction checks and reach tests distinguish stacked rooms. Occupants upstairs cannot hold the entrance open.
- Snapshot v3 keeps the pedestrian and vehicle record offsets. After both arrays comes one unsigned byte per walker with the rise above the local surface in 2 cm increments. With 1,000 Sims at 30 Hz this adds 30 kB/s per client. Worlds without upper floors keep the original v1/v2 encoding. Ground surfaces still come from the relief mesh.
- Upper-floor inspection changes the visible index and instance counts of existing batches. Furniture, glazing, fixtures, light switches and shadow geometry follow the cutaway. The server keeps simulating both floors.
- Focused tests run with `node --test test/medium-*.test.js test/building-controls.test.js test/shadow-geometry.test.js`. They include trips to furniture and controls and back on straight and rotated plots, paired-bed access, kitchen access with an occupied sofa, observer stair travel, snapshots, parking and cutaways. Run `npm test` before a release.
