# Phase 3D — first two homes, flexible authored lots

**Appearance update:** [Hybrid home visual detail](HOME_VISUAL_DETAIL.md) supersedes the original basic visual materials and roof trim described below, preserving all functional geometry, layouts and lot requirements. Grocery remains the baseline. [Home finish palettes](HOME_FINISHES.md) extend this with coordinated, seeded material/colour properties and editor-compatible window-level overrides, without changing geometry.

The [room lighting update](LIGHTING.md) adds a nightstand, reading desk and floor lamp to the original eleven furnishings in each generated house. The dining table also carries a lamp. The current glazing/curtain implementation is documented in [Windows and curtains](WINDOWS_AND_CURTAINS.md); it supersedes any earlier opaque test-pane rendering.

User approved concepts 1 and 2 (brick bungalow and Cape Cod cottage) on 2026-12-25, requested small plots with one car spot, and explicitly rejected committing to a universal standard lot size. The approved concepts share a two-bedroom, one-bathroom layout. This is an original asset and physical-access slice, not a household simulation.

## Run on Colossus

```sh
cd ~/AIsland
git pull
HOST=0.0.0.0 PORT=8091 npm start -- --layout=streets --homes=12 --shops=6 --cars=100 --buses=20 --activities=1 --traffic-distribution=distributed
```

G → Test homes (0–500), then Reset simulation. Generation alternates bungalow/cottage. Home design → Home close-up or Home interior selects a nearby example of either recipe; the latter hides all building roofs for inspection, another client-only setting. Shop controls remain available separately. B reports homes, actual bed-use positions, initial planned home visits, doorway crossings and current interior occupancy. The original no-home configurations remain unchanged. CLI and raw/paced benchmark support `--homes=N`; startup environment `HOMES`.

## Reusable building and lot compatibility

- Both original versioned recipes (`brick-bungalow-v1`, `cape-cod-v1`) share an 8 × 10.5 m **gross shell**, 2.85 m wall height, actual two-bedroom/one-bath partitions, open living and kitchen/dining area, and a central rear bedroom/bath hall. Use at-grade entry, no steps, no attic storey or stairway. Clear doorway is 1.7 m; all interior travel corridors are 1.6 m wide, compiled from the same authored geometry and checked against radius-expanded walls and furniture.
- Bungalow: red brick from the existing building atlas, shallow front-facing gable. Cottage: cream horizontal siding, steeper side-facing gable, understated green shutters. Siding uses a lightweight derivative-faded analytic stripe shader, not meshes or a second texture; each pitched roof is two slope quads and two end triangles, batched by existing material/region/roof state. Shared window and wall parts, geometry and furniture catalogue. No new dependencies or runtime texture file. No extra lights, shadow maps, or detailed shrubs.
- Each recipe declares a 5.5 m front setback, a 2.9 × 5.2 m real unstriped driveway parking bay, independent pedestrian approach, 1 m side and 0.75 m back clearance. For this particular shell, the minimum compatible rectangular lot is therefore **10 × 16.75 m**, not a mandated citywide lot dimension. Authored lots may be larger or fractional dimensions, subject to road/lot overlap and all physical validation. Generation replaces only the selected vacant lot's dimensions (preserving frontage midpoint) with a mix of 10 × 17, 11 × 17.5, 12 × 18 m compact plots; it does not re-layout any roads. Existing shop/empty-lot envelopes remain unchanged. Use the existing shared definition and compiler for future editor placement; no editor UI or arbitrary shell scaling yet.
- Eleven independently posed furniture objects per house: two beds, two-seat sofa, kitchen counter with cooktop and sink, fridge, table, two separate chairs, bath, sink and toilet. Ten validated use positions include two bed approaches and two sofa approaches. Dining chairs are separate reusable movable catalogue objects but do not yet have validated seated use slots. Use positions are approaches, not seated/sleeping animations; one bed position per bed is provisional. Furniture may be authored/repositioned subject to clearance, but live moving objects and general dynamic interior navigation are future work.
- The kernel first assigns at most two nearby existing Sims per home a physical test route to a bed approach, then recruits existing shop test visitors from other walkers. No additional actors or position changes. After reaching the target the usual local wandering resumes. Commercial activity venues exclude homes; only tested geometry and temporary visits exist, not ownership, families, home privacy, domestic activities, operational door leaves or actual parking maneuvers. General household schedules and capacity/claim semantics are the next separate discussion.

## Verification

68/68 automated tests passed (Node 24 development host). Five new tests cover generated recipe mix and JSON round trip, custom fractional lots and too-small rejection in all four orientations for both recipes, parking envelope, independent furniture/roof batches, physical travel in and out to all 60 furniture use positions across six houses (60 entries and 60 exits), mixed shop/house/vehicle run, CLI/worker module and reset. Both no-home source configuration and earlier 7,200-tick mixed traffic digest (`9a60c3d6574e3234a6d9295c1efe00e78e99e5318c04749ad69fcf62ee66457c`) retained.

Short raw development replay (seed 42, 1 km, 1,000 Sims, 24 homes, 50 active shops, 100 cars + 20 buses, distributed traffic, 7,200 ticks / 120 simulated seconds):

| Metric | Result |
|---|---:|
| Final clearance / identity | Pass |
| Initial home test visits | 48 |
| Actual home entries / exits | 50 / 42 |
| Home bed approaches / total parking bays | 48 / 124 |
| Pedestrian arrivals / failed plans | 4,602 / 0 |
| Shop activity plan failures / vehicle clearance vetoes | 0 / 0 |
| Completed vehicle turns | 498 |
| Total furniture objects / use positions | 614 / 640 |
| Mean raw step | 0.750 ms |

One raw run is not a sustained-rate claim (max sampled step 38.25 ms), comparison with different trajectories is not a performance A/B. No WebGL visual or Colossus LAN validation yet. Inspect both roof/exterior variants and interiors, use B/G for short correctness and performance check; no long soak required solely for the new mesh styles.
