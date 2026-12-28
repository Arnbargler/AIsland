# Small apartments

## The Kiln

The first design, `kiln-v1`, has a limestone exterior, a projecting walnut bay, dark bronze trim and an inward-opening street entrance. The world seed and building ID select golden, natural, smoked or red walnut. The shell stays cut limestone across seeds and authored placements. The shared home colour and normal atlases include the stone and walnut patterns. Regenerate them with `npm run home-textures`.

| Measure | The Kiln |
| --- | --- |
| Main walls | 8 × 13 m |
| Minimum compatible parcel | 9 × 16.3 m |
| Storeys | 3 at 2.85 m spacing |
| Front and rear studios | 101 / 102, 201 / 202, 301 / 302 |
| Beds | One single in each studio, six total |
| Parking | None |

Each studio has a single bed and bedside lamp, sofa, fridge, kitchen counter, breakfast table, shower, sink and toilet. A shared hall and two flights of stairs connect to the street. Interior doorways remain open. The front door follows the normal residential click, swing and Sim closing rules.

## Generate and inspect

- In **G → Buildings on reset**, set **Small apartments** to the desired count and use **Reset simulation**. The range is 0–100 buildings, separate from the 500-house cap and subject to lot fit. Zero preserves the existing city.
- Pick **The Kiln** under **Home design**. Use **Home close-up**, **Ground floor**, **Middle floor**, **Top floor** and **Next home** to compare actual placements.
- **B → Buildings** shows apartment buildings and units separately, along with total bed positions. **N** shows the selected resident's housing unit, assigned bed, household and lighting.
- For the city preset, append `--small-apartments=1` or set `SMALL_APARTMENTS=1`. For a six-resident test with just one building run the command below.

```sh
npm start -- --layout=streets --size=300 --count=6 --cars=0 --buses=0 --small-apartments=1 --residents=1 --life=1 --free-walking=1
```

Adding buildings leaves the population setting unchanged. As with houses, empty units are possible if the town has more housing than residents.

## Implementation

- The shared catalogue holds the design, unit bounds, furniture, interaction positions, doors, stairs and light controls. The compiler checks sleeping capacity per unit, including on maps with edited furniture.
- Residents have separate unit, bed and interaction IDs. Household membership, domestic activities, light switches, bedside lamps and window treatments use the dwelling ID. A unit shares a blind or curtain style and colour across its three windows. Open and closed states remain independent.
- Each floor has a shared hall circuit which starts on. The porch has a separate switch. The hall belongs to the building and carries no resident capacity. All lights use the existing renderer with its 16-slot High setting.
- The same walk links and floor heights support Sim movement and first-person navigation. A three-storey world uses snapshot v4 with one byte per walker at 2.5 cm per increment, representing 0, 2.85 and 5.70 m exactly. Existing one- and two-storey worlds keep their earlier formats.
- Run `node --test test/*apartment*.test.js` for generation, assignment, stairs, finish and interaction checks.
