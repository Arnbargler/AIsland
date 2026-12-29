# Reproduce a simulation incident

## Capture on Thinker

Restart the updated server and refresh the browser once. Recording starts at world creation. Leave the profiler off unless you also need timing data. When a Sim gets stuck, a bus waits forever or something wonderfully improbable happens, click **Replay incident** before resetting the world.

| Panel | What to select | Default view in the offline report |
|---|---|---|
| **B · Stats** | Nothing | Island summary |
| **N · Sims** | A resident by name, ID or click | That Sim's position, activity and reason |
| **V · Vehicles** | A car or bus | Its position, motion and any blocker |

Every button saves the **entire simulation's inputs** to one `aisland-replay-*.json` download. An empty selection gives a world overview. You can investigate another resident or vehicle later using the same file. The capture tick is the completed server tick when the request arrives. The picture on screen can be a few ticks behind it.

Send the file with a sentence about what looked wrong. The old **Export JSON** buttons still provide performance or inspector histories. Include those too for a stutter or rendering problem. Replays exclude video, camera movement, frame timing, browser settings, network delivery and host tokens.

## Replay offline

In a checkout of AIsland with Node.js 22 or newer, run the command below using the downloaded filename. You can drag the file into a Linux terminal to insert its full path. The replay command uses built-in Node modules and runs in a separate process. It never contacts or changes the live island.

```sh
npm run replay -- ~/Downloads/incident.json
```

Prefer the recorded commit and Node version. Playback rebuilds the world and simulates every step from zero, as fast as the machine allows. A long recording can take a while, even when the file is tiny. The terminal shows progress during long runs. Starting from a different build prints a warning and still allows comparison.

| Result | Meaning |
|---|---|
| `MATCH` | The final kernel digest equals the recorded digest. Check for a separate integrity error. |
| `MISMATCH` | The final simulation digest differs. Check the build, runtime and file before drawing conclusions about a bug. A deliberate behaviour change can produce this result. |
| `PARTIAL` | Playback stopped at an earlier tick. The file only has a reference digest for the capture tick. |

The process exits with 0 for a matching or partial run that passes the integrity check, 1 for a mismatch or failed integrity check and 2 for a bad file, invalid request or playback error.

### Investigate the lead-up

For a capture after tick 29,067, these commands inspect Sim 274 at that tick, follow the last part of a journey at 60-tick intervals and print a detailed vehicle inspection. Adjust the numbers for your incident. Vehicle selection accepts the number shown in V or its full unsigned ID.

```sh
npm run replay -- incident.json --resident=274 --tick=29067
npm run replay -- incident.json --resident=274 --from=28800 --trace=60
node tools/replay.js incident.json --vehicle=3 --json > vehicle-report.json
```

`--from` controls trace output only. `--tick` limits simulation. Without a selection override, `--json` returns the captured N or V inspection, or world stats for a B capture. Use this mode separately from `--trace`. Use `npm run replay -- --help` for all options.

## What makes a capture reproducible

- One in-memory log belongs to the simulation owner for each world revision. A successful reset starts a new log. Failed resets preserve the previous one. A client joining late can capture inputs from the entire revision.
- Version 1 stores the original validated generation config including the seed, revision, capture tick, optional focus, build information, ordered events and the existing kernel digest. Current islands are generated deterministically. A future editor will need to include the authored definition or a resolvable immutable revision before edited worlds can use this format.
- Each accepted external change is recorded after completed tick T and applied before T+1. Array order settles ties. Inputs at tick zero and on the final tick count. The shared input handler covers clock speed and daylight, door operation, curtains, light switches and elevator calls or rides. Clock events store the full effective schedule. Kernel decisions are computed again during playback.
- Only accepted simulation fields are recorded. Host tokens, connection identities, browser metadata, rejected requests, profiler switches, inspections and acknowledgements are excluded. The build records Git HEAD at server startup plus the Node version, platform and architecture. An unavailable commit is marked `unknown`. Uncommitted code is outside Git's commit identity.
- Capture computes [the kernel digest](../src/server/kernel.js) once on demand. This can briefly delay a busy server. The server limits requests to one per second per connection with one in flight. Replay transfers have a 4 MiB limit. After 8,192 accepted external actions the next action still executes, but further exports fail explicitly until reset. No silent truncation or automatic reset occurs.
- A matching digest checks the existing simulation state covered by `Kernel.digest()`. Presentation and some diagnostic histories are outside that check. A reproducible jam is still a jam. No recovery action is triggered by capture or playback.

## Turn an incident into a regression test

Keep private captures out of Git. Confirm a baseline match, narrow the failure to a tick range and write a deterministic test for the physical or behavioural outcome. Compare the same seed and actions after changing the code. When behaviour changes intentionally, use the expected outcome to judge the fix.

```js
import {readFileSync} from 'node:fs';
import {runReplay} from './src/server/replay.js';

const incident = JSON.parse(readFileSync('incident.json', 'utf8'));
const {kernel, match} = runReplay(incident);
console.log(kernel.tick, match, kernel.verify());
```

An optional `observe(kernel)` callback runs after all inputs at each tick including zero. Keep it read-only. Pass `{until: tick}` to examine a prefix. Register future external mutations in [replay.js](../src/server/replay.js) and test both live application and playback before exposing the new control.
