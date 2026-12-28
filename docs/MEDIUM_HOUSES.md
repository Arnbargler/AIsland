# Medium houses

| Design | Footprint | Storeys | Bed spaces | Rooms for sleeping | Parking |
|---|---|---:|---:|---|---|
| Juniper | 8 × 8.8 m | 2 | 5 | Double, twin, single | Open bay on left |
| Canyon | 14 × 10.2 m | 1 | 5 | Double at each end, single | Garage on left |
| Driftwood | 10.4 × 8.8 m | 2 | 6 | Two doubles, two singles | Garage on right |
| Tern | 7.4 × 8.8 m | 2 | 4 | Double, two private singles | Open bay on left |

All four plans share the [exterior schemes](HOME_SHELL_FINISHES.md) with the small houses. **G → Home design → Next home** cycles through the selected design and keeps the same floor or yard view.

Footprints include enclosed garages. Each home has a 3 m setback, a separate path to an inward-opening single front door, an unblocked inner passage, and one 2.9 × 5.2 m vehicle space. Both garages have a light switch and a pedestrian opening into the house. The vehicle shutters stay closed. The current test traffic does not enter driveways. Interior passages remain open. The shared family table uses four chairs and two standing eating positions at the ends.

## Backyards

Only medium house recipes include a backyard. Its width matches the rear wall, including an enclosed garage and excluding an open parking bay. Depth is the smaller of the house depth and the space left behind the house. A deeper custom lot can therefore have at most one house footprint of backyard. Generated lots retain their pre-cleared 18 m depth.

| Design | Yard on a standard lot | Layout |
|---|---|---|
| Juniper | 8 × 6.2 m | Courtyard with limestone paving and a corner border |
| Canyon | 14 × 4.8 m | Two trees, central lawn opening and wide terrace |
| Driftwood | 10.4 × 6.2 m | Timber deck, stepping stones and a long planted border |
| Tern | 7.4 × 6.2 m | Small paved patio, stepping stones and wraparound flower beds |

Select a medium home under **G → Home design** and click **Backyard**. Drag to orbit around the same instance as the floor previews. **Show lot outlines** in G toggles the boundaries and vacant footprints. Both overlays start hidden. Approach from outside through the open side or rear, or walk out from the kitchen in Juniper, Driftwood or Tern. Canyon has a separate lit passage beside the bedroom. Each 1.10 m [back door](EXTERIOR_DOORS.md) swings inward. In first person, click the panel from within 1.5 m and stand clear of the swing. The front and rear door states are independent.

Each recipe carries its layout. The shared compiler places it from the same facade origin and orientation as the house, including the sideways shift for a driveway. The world seed, placement ID and planting position control the tree and shrub shapes, flower colours, rotation and size. Each full garden has a one-in-four chance of no fence. Otherwise it has horizontal slats, three rails or crossbucks in cedar, cream, walnut, sage or blue. One finish covers all runs in a yard. About two thirds of full-size yards have a terrace armchair or a two-place bench. Tern has room for the chair only. Regenerating the same lot with the same seed repeats these choices. On shallow existing lots, a strip under 4.65 m gets a compact border, or plain grass if under 2.2 m. Regenerate the map for full gardens on previously shortened lots.

Fences, outdoor seats, cedar troughs, shrub cores and trunks share collision rectangles across outdoor Sim movement and the first-person camera. Openings and a clear strip along the rear wall provide access. Flower beds, stepping stones and terrace finishes are low ground details and keep the lawn's movement height and speed. A separate set of yard interaction points connects to the house via the rear door. The garden adds no indoor room or light. The client groups static geometry by 96 m cell with one shared material and uses existing shadow settings.

The compiler works in the yard’s local frame. It connects the landing, lawn and tree approaches before attaching one work position per reachable shrub or flower group, a position for each seat and up to three exploration points. The server checks the swept corridors against solid objects. The [resident activity scheduler](RESIDENT_LIFE.md#backyard-activities) uses these positions only for members of the household. In **N** look for **Gardening**, **Looking around backyard** and **Relaxing in backyard**. **B → Buildings** reports yards, unfenced yards, outdoor seats and reachable plants.

## Tern

The roof rises to the right. The original Tern palette pairs an apricot door with pale ash and marine teal siding. Generated colours vary. The dining window faces the street. A path past the TV keeps the rear kitchen accessible when both sofa seats are occupied. The WC and laundry share a room beside the stairs.

The two single bedrooms face the street, separated by a full bathroom. Each has a side wardrobe and a lamp at the foot of the bed to leave the entrance clear. The rear double has a writing desk, a wardrobe and a separate lamp and approach on each side of the bed.

## Try it on Thinker

1. Pull the update, restart the server and hard-refresh the browser to load the new catalogue.
2. In **G → Buildings on reset**, set Small houses to 0 and Medium houses to 4. On the default map this draws one of each. For a full-house test set 20 residents, no shops or traffic and enable domestic activities. Resetting affects everyone connected.
3. Choose **Home design** and **Home close-up**. Inspect Juniper, Driftwood and Tern with **Ground floor** and **Upper floor**. Canyon uses **Home interior**. In **F**, walk through the front door and take the left flight up, turn on the rear landing and take the other flight to the bedrooms. The ground-floor cutaway is cleared when you enter first person.
4. Check lamps, room and porch controls, blinds, curtains and the garage. Look for light leaks on the stairwell. **B → Buildings** reports actual placement and bed counts. **N** shows assignments and home circuits. No changes to the 16 light slots or the 12 m instant radius.

The default preset has 350 small and 150 medium homes, 100 groceries, 1,801 bed spaces and 350 parking spaces on seed 42. The medium mix is 37 Juniper, 38 Canyon, 38 Driftwood and 37 Tern. Small and medium use separate seeded shuffle bags and share a 500-home limit. On maps with only narrow lots, a design can repeat if the wide bungalow will not fit. Each house count accepts an exact value or a slider. G previews a capacity range because the final mix depends on compatible plots. The CLI accepts `--homes` (small), `--medium-homes` and `--shops`. Setting either house flag explicitly defaults the other to zero. The same applies to HOMES and MEDIUM_HOMES.

## Geometry and movement

- The shared shell kit places walls and openings from each plan. The house recipe provides the stair aperture, rooms, partitions, fixtures, furniture and circulation points in the same local metres. No medium-specific code runs in the tick loop. Furniture and walls only exclude placements on the same level. All beds, switches and activity slots use the same navigation graph as other buildings.
- Lot selection reserves broad plots first. Where needed, the irregular generator checks a 40 cm extension on each side of a 14 m straight frontage against roads and neighbouring plots. Juniper and Tern each sit 1.61 m to the right of the lot centre to leave room for an open bay. Driveway and front path stations are measured independently from the frontage midpoint.
- The compiler builds a clear aisle graph per floor and joins it through a two-flight staircase. Floors are 2.85 m apart. Treads, upper slab, guard and central divider use the same bounds as the half landing. The local observer and the server interpolate the grade over each run. Household claims, collision, obstruction checks and reach tests distinguish stacked rooms. Occupants upstairs cannot hold the entrance open.
- Snapshot v3 keeps the pedestrian and vehicle record offsets. After both arrays comes one unsigned byte per walker with the rise above the local surface in 2 cm increments. With 1,000 Sims at 30 Hz this adds 30 kB/s per client. Worlds without upper floors keep the original v1/v2 encoding. For [apartment worlds](SMALL_APARTMENTS.md), three storeys use v4 with 2.5 cm increments and four use v5 with 85 increments per storey. Both use the same byte count. Ground surfaces still come from the relief mesh.
- Upper-floor inspection changes the visible index and instance counts of existing batches. Furniture, glazing, fixtures, light switches and shadow geometry follow the cutaway. The server keeps simulating both floors.
- Focused tests run with `node --test test/medium-*.test.js test/backyards.test.js test/garden-plants.test.js test/yard-*.test.js test/building-controls.test.js test/shadow-geometry.test.js`. They include trips to furniture and controls and back on straight and rotated plots, paired-bed access, kitchen access with an occupied sofa, observer stair travel, snapshots, parking and cutaways. Run `npm test` before a release.
