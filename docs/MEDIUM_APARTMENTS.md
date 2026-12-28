# Medium apartments

In **G → Buildings on reset**, set **Medium apartments** to **2** and reset. The generator draws both designs before repeating either, so two gives one of each. The slider and exact number field accept 0–50 buildings, defaulting to zero. The server also accepts `--medium-apartments=2` or `MEDIUM_APARTMENTS=2`. A site must fit its parking, building and access. If the island runs out of compatible sites, the existing city stays live.

| Measure | Solana | The Beacon |
| --- | --- | --- |
| Storeys including ground | 7 | 8 |
| Shell, width × depth | 16 × 10 m | 12 × 11 m |
| Lot, width × depth | 18 × 18 m | 17 × 19 m |
| Apartments | 14 studios, two per floor | 8 suites, one per floor |
| Sleeping spaces | 14 singles | 16 across eight double beds |
| Upper-floor balconies | 12 | 7 |
| Marked parking spaces | 5 | 5 |

Solana has pale stucco arches and an open terracotta screen. The Beacon has a blue tiled spine, curved balcony edges and timber soffits. Each home has a numbered door, private kitchen and bathroom, furniture, switches and coordinated window coverings. The upper-floor balconies have sliding doors and two usable chairs each. The marked bays are part of the site geometry. Driving and parking behaviour have not changed.

The buildings add capacity without changing the population. As with [small apartments](SMALL_APARTMENTS.md), home assignments, private controls and domestic activities belong to individual households. The building shares the street entrance, stairs and elevator.

## Trying a ride

1. Choose **Solana** or **The Beacon** in **G → Home design**. Use **Inspect floor** to see individual storeys. For a ride, choose **Front view**, press **F** and walk through the entrance.
2. Click the call button beside the elevator and wait for the sliding doors. Walk fully into the car.
3. Click the numbered panel inside or press a floor number. **1** is the street. The indicator counts through the floors. Other riders can add stops.
4. Walk out when the doors open. If they close before you leave, select the current floor again.

The observer shares the live car and can call it from any floor. Like the other first-person interactions, the camera has no Sim body. It takes no physical standing place and contributes no passenger statistic. Local door panels pause if you straddle the threshold. Step inside or clear the doorway.

## How it works

The simulation owner operates one car per building, with four standing places and a four-person line per floor. Only active cars participate in dispatch. Each floor has separate entry and exit routes. A landing call can be shared, passengers leave before anyone boards, and boarding follows arrival order at that landing. When there is a free place the oldest call has priority for it. Other pickups on the way can use spare capacity. A Sim whose line filled during the approach can replan via the stairs.

A route search compares stair effort against travel distance, current load, expected wait, patience and laziness. Searching has no side effects. A Sim physically joins the queue, walks through open doors, stands clear of the centre aisle and walks out to continue the same trip. The car spends one second per floor in simulation ticks, independent of the 24× calendar. Only a closed car transfers occupants between the matching landing links. The buttons and doors use the same revisioned server state for all clients. Each change is sent once, and a joining client gets the current car state and remaining time.

**B → Buildings** reports apartment buildings by size, apartment units, sleeping spaces, balcony seating and parking. Elevator counts include moving cars, waiting and riding Sims, peak occupancy, trips, completed passenger journeys and waits. A trip is one run between stops, including an empty pickup. Completed waits run from joining a line until boarding starts. The oldest current wait is reported separately. **N** distinguishes waiting, boarding, riding and leaving.

## Height transport

Worlds with more than four storeys use snapshot v7. After the fixed walker and vehicle records, each walker has one little-endian unsigned 16-bit elevation in centimetres above the ground floor, from 0 through 655.35 m. A 2.85 m storey is exactly 285 units. Overflow fails encoding. The v6 seated count at header offset 38 and sparse seated indices after the height block are retained. The extra byte per walker relative to v5/v6 costs 30,000 bytes/s per observer at 1,000 walkers and 30 snapshots/s. Shorter worlds retain their previous formats.

Ordinary stair movement interpolates. A height change of at least half a storey resets both the marker and follow-camera interpolation. The first-person camera changes floors at the car's arrival. Cabin panels and indicators require no additional local shadow slots.

## Checks

For a fully occupied two-building run with no traffic, use the following fixture.

```sh
npm start -- --layout=streets --size=300 --medium-apartments=2 --count=30 --residents=1 --life=1 --free-walking=1 --cars=0 --buses=0 --curved-roads=1 --irregular-roads=1 --seed=42
```

Run `node --test test/medium-apartment*.test.js test/elevator*.test.js test/tall-protocol.test.js test/building-controls.test.js` for focused coverage of both designs, stairs and seating, generation, first-person rides, queue handling, live clients, resets and height transport.
