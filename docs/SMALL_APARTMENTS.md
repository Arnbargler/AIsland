# Small apartments

In **G → Buildings on reset**, set **Small apartments** to 2 and use **Reset simulation**. On the standard seed-42 city this gives one of each design. The slider counts buildings, ranges from 0 to 100 independently of the 500-house cap, and defaults to zero. The generator draws from the designs with compatible parcels before repeating a design. A single draw can give either one.

| Measure | The Kiln | The Cove |
| --- | --- | --- |
| Recipe | `kiln-v1` | `cove-v1` |
| Main walls, frontage × depth | 8 × 13 m | 11 × 10 m |
| Minimum parcel | 9 × 16.3 m | 12 × 13.6 m |
| Storeys at 2.85 m spacing | 3 | 4 |
| Units | 101 / 102, 201 / 202, 301 / 302 | 101, 201, 301, 401 |
| Beds | Six singles | Four doubles |
| Sleeping spaces | 6 | 8 |
| Private balconies | None | 3 with two seats each |
| Parking | None | None |

## The Cove

One apartment occupies each floor beside a shared stairwell. Each has a living area with a sofa, TV and floor lamp, a kitchen and dining area, a separate bedroom with a wardrobe, double bed and two bedside lamps, and a bathroom with a tub, basin, toilet and washing machine. The curved balconies project 1.55 m into the front setback.

Apartments **201, 301 and 401** each have a 1.32 m sliding glass door and two street-facing timber chairs between the planters. Click the glass or handle from either side. The panel slides across the fixed living-room window. If the blind covers the open panel from inside, click to raise it first. Walk through the opening in first person. The railings, divider, planters and seats stop the camera. Ground-floor 101 keeps its fixed windows.

With resident life enabled, housemates can [relax together](RESIDENT_LIFE.md#balcony-breaks) during daylight. Each seat belongs to one apartment. The walk crosses its own slider, branches left or right and ends at the seat. The same path leads back inside. The navigation links stay on that floor and never join the street below. Chairs are fixed parts of the balcony, so replacing indoor furniture leaves them in place.

Each building keeps an ivory stucco shell. The world seed and placement ID choose one coordinated set of stair panels, timber and metal trim for the whole building. The options pair sea glass with honey oak, terracotta with walnut, or slate blue with pale ash. **G → Home design → The Cove** displays the selected finishes. Use **Next home** to compare placements.

## The Kiln

Each studio has a single bed and bedside lamp, sofa, fridge, kitchen counter, breakfast table, shower, sink and toilet. The shell stays cut limestone across seeds and authored placements. The projecting walnut bay uses golden, natural, smoked or red walnut. Rebuild the shared colour and normal atlases with `npm run home-textures`.

## Doors and household behaviour

Both buildings have one street entrance and [numbered doors](EXTERIOR_DOORS.md) at each private entrance, including on the ground floor. In first person, click within 1.5 m of a panel. Doors open into the apartments and respond independently on each floor. Sims use the existing residential opening, courtesy closing and personality rules. A resident waiting to leave a shared Cove apartment can step to the side of the landing inside the unit while a housemate comes in. Bedroom and bathroom openings remain clear.

The compiler checks sleeping capacity per unit, including edited furniture. Domestic tasks, furniture, window treatments and private light switches use the resident's unit ID. Each unit has one window covering style and colour, with independent open and closed states. A shared hall circuit starts on per floor and the porch has its own switch. The High setting retains 16 local shadow slots.

## Inspection and checks

- Use **G → Home design** and the individual floor buttons to inspect the building. Press **F** to walk the stairs. **B → Buildings** reports building, unit and bed counts plus occupied and total balcony seats. **N** shows the assigned household, bed, lights and **Relaxing on balcony** during a visit.
- For the regular city, append `--small-apartments=2` or set `SMALL_APARTMENTS=2`. Adding buildings leaves the population unchanged. Actual occupancy depends on available residents and the existing [double-bed assignment rules](RESIDENTS.md#household-and-bed-assignment).
- The same geometry drives Sim and first-person stair heights. Snapshot v5 uses 85 increments per storey, so all four landings fit exactly in one elevation byte per walker. While any balcony chair is occupied, v6 uses that same layout plus a count at header offset 38 and one 16-bit walker index per seated Sim after the elevations. The client lowers the capsule onto the seat while preserving the physical floor height and collision radius. Empty chairs add no snapshot bytes. Worlds with at most three storeys retain the older formats.
- Run `node --test test/*apartment*.test.js test/cove*.test.js test/balcony-door-view.test.js` for the focused checks.

For an occupied test with 14 Sims, both designs and no vehicles, use this seed and configuration.

```sh
npm start -- --layout=streets --size=300 --small-apartments=2 --count=14 --residents=1 --life=1 --free-walking=1 --cars=0 --buses=0 --curved-roads=1 --irregular-roads=1 --seed=43
```
