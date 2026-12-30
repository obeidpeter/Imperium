# Campaign validation and performance

Use a fresh test profile and Node 22 or newer. Work from the repository root. Use `npx playwright install --with-deps chromium` after installing the workflow’s Playwright version if the matching browser is missing. The browser scripts also accept `PLAYWRIGHT_MODULE` and `PLAYWRIGHT_EXECUTABLE_PATH` for an existing setup.

## Choose a check

| Change | First check | Integration |
| --- | --- | --- |
| Manual saves, sessions and offline recovery | `node --test tests/manual-saves.test.mjs tests/session-boundaries.test.mjs tests/offline-cache.test.mjs` | `smoke:slots`, `smoke:tabs`, `smoke:recovery`, `smoke:light`, `smoke:field-load`, `smoke:update` |
| Returning to camp | `node --test tests/march-review.test.mjs tests/immersive-interface.test.mjs` | `smoke:march`, `smoke:immersive` |
| Command geometry and input | `node --test tests/realtime-order-review.test.mjs tests/field-controls.test.mjs tests/stage-label-layout.test.mjs` | `smoke:access`, `smoke:orders`, `smoke:cavalry`, `smoke:polish`, `smoke:labels` |
| Campaign, promotion or economy | `node --test tests/mission-contracts.test.mjs tests/campaign-consequences.test.mjs` | `check:missions`, `audit:careers`, `smoke:campaign` |
| Practice and replay | `node --test tests/practice-library.test.mjs` | `check:practice`, `check:scores`, `smoke:practice` |
| Performance | `node --test tests/perception-pass.test.mjs tests/play-performance.test.mjs tests/readable-figures.test.mjs` | `benchmark:active`, `smoke:measure`, `benchmark:stage` |
| Distribution | `npm run build:demo` and `npm run smoke:demo` | [Desktop packages and transfer](desktop.md#demo-to-full-game), [playtest kit](playtest-kit.md) |

Use `npm run` with the script names above. For a new checkout, run `npm run pretest` once to earn the campaign fixtures. Run `npm run verify` before integration. It prepares fixtures, runs the Node tests, checks the six practice cards against fresh campaigns, exercises legal play, builds the full website and audits its assets. Run browser checks after the build completes. Rebuilding the same output while a browser or a worker is using it invalidates the measurement.

## Exercise complete input paths

`npm run smoke:access` checks the browser’s accessibility tree and drives
touch, keyboard and emulated standard gamepad input. Once the earned
encounter is loaded, the controller cases navigate by button presses,
including selecting Lucan and resuming to rescue him, cancelling a formation,
persuading a delegate and loading a named slot. To repeat one case, use
`ACCESS_CASE=padCouncil npm run smoke:access`. Other cases include
`padOrder`, `padSave`, `rescue`, `formation`, `firstOrder`, `vote`,
`outfit` and `checkpoint`. Use `turnOrders` to check the selected unit,
objective markers and camera controls in both colour schemes. Use
`turnVotes` to check each voting mark and inspect a delegate at 200%
text. The formation case checks the roster label, reopens a scrolled roster,
changes units with the arrow keys and tabs in both directions at the edges
of the roster, order review and action list. It also checks where focus
lands when the compact roster expands inline and folds again after a
window resize. Use `hearingFocus` to open the
Chapter XI evidence at 200% text and return to the motion with Escape.
These checks sample what is drawn over the focused control, since a button
behind an open panel can still receive focus.

The checkpoint case holds the Web Lock through
two pauses, checks the restored position, plays a round and reloads
again. The formation case checks that the cost and confirmation fit
together at 320 pixels. The council case also returns from the speech
list to its toggle using B. Keep physical controller and screen reader sessions on the
[playtest checklist](playtest-kit.md).

## Rehearse an update

After `npm run build`, run `npm run smoke:field-load` to deliberately
interrupt each field import. It checks a conflict with a real second tab,
the portable copy, a saved reload and the automatic tactical fallback.
Chromium also checks the damage label on the 3D training partner. Run
`npm run smoke:light` to block the model and renderer downloads, stop the
server and play from an offline chapter before requesting a model upgrade.
To check the phone status panel and promotion copy at twice the text size
on their own, use `STAKES_CASE=largeText npm run smoke:campaign`.

Build the web edition first. Run `npm run smoke:update` for a self-contained
check with a different revision stamp and configuration. To test an actual
prior release, keep its complete web build in a separate directory and run
`BASELINE_DIST=../previous/dist npm run smoke:update` in a POSIX shell. Use a
trusted build with Chapter I and manual slots. The browser starts with an
empty profile. It downloads a chapter, exports slot one, rejects an HTTP 200
response with the wrong bytes, then stages a complete update. After the old
tab closes, the server shuts down. The new game must load offline, report the
same chapter available and export the same career from slot one.

The service worker keeps its file inventory and completion records separate
from player saves. A new build has to fit alongside the previous one during
installation. Serve static files unchanged. Normal HTTP compression is fine.
Static HTML injection or server-side script rewriting changes the bytes and
will prevent installation. Browsers can still evict site data.

## Time the return to camp

`npm run smoke:march` plays Chapter II to the marsh victory. It measures
both the menu and the camp strip through the same saved chapter transition
at 390 and 1280 pixels. It also opens the armourer's inventory through
conversation and through the review after visiting the station. The
JSON report counts trusted activations of buttons and disclosure headings.
Elapsed time includes automation, scrolling, drawing and saving. It excludes
human reading and decision time. Only the path and click counts gate CI.

## Check labels on each terrain

`npm run smoke:labels` restores six earned checkpoints at 1280, 580 and
390 pixels, including high contrast and 200% text. It reads the displayed
2D canvas and checks every visible label against other labels, reserved
controls and the edges of the view. The test requires at least 4.5 to 1
contrast between the dominant background and the lightest ink inside the
plate. The screenshots and sampled colours are saved under
`tests/visual-results/labels`. The Chapter XI check also opens all seven
speech choices, cycles through them by keyboard and verifies a touch
selection without advancing the clock. Review the images for missing, truncated
and hard-to-read names as well. A colour measurement alone cannot answer
those questions.

## Outcomes across both modes

```sh
mkdir -p tests/visual-results
npm run check:missions -- --report tests/visual-results/missions.json
npm run audit:careers -- 137 275 831
npm run check:practice
```

The first command after directory creation plays new Standard and Story characters in turns and real time. Both paths must reach all 25 encounters and 12 promotions. It checks saved starts, exact retries, earned outcomes and single commits. It compares the receipt with the actual commit and checks the same objective, consequence, promotion, next phase and ending. Training, supply, debt, leadership and duration can differ. The report records those differences. Turns and elapsed rounds use different clocks.

The strategy audit follows an Army defection, civilian relief and surrender, and a negotiated Senate settlement. Inspect the open routes, failed requirements, ledger before the last approach, and what the decree settles. These fixed strategies are feasibility tests. They give no estimate of the share of human players likely to choose each route.

Regenerate fixtures for the two scored challenges only with `node scripts/practice-cards.mjs`. It plays three complete legal careers. Compare diffs in `src/data/practice-cards.js` and update the exercise version if a scoring or rules change makes older comparisons unfair. The free demo omits later challenge states. Never substitute a player’s save for a fixture.

Run `npm run check:practice` to check the six starts. Then run
`npm run check:scores -- --report tests/visual-results/scores.json` to win
each of the 12 codes twice, reopening the career and the practice library
between attempts. The live hearing uses chamber movement, speeches and
the hour clock. Each attempt checks scoring, the local best, exact Retry
and the unchanged campaign. Create the output directory first or omit
the report option to print just the results.

## Simulation cost

```sh
npm run benchmark:active -- --campaign --repeats 3 --report tests/visual-results/active.json
```

Add `--against /path/to/trusted/checkout` for a comparison where the rules should be identical. This imports code from the named checkout. Both runs warm up first, alternate order and compare seed, first contact, movement, damage and state every 100 steps and at the end. The idle crowd is a separate control. Use `--check` on an idle reference machine for the 4 ms active p95 budget. Hashing and activity accounting are outside the timed step. A fast simulation alone says little about frame pacing.

## Live play

Each requested stop needs its own accepted order and measured movement, including a return to the same road. When a message changes the available map height, the recorder starts a new row within the same visit. The sustained run requires at least 15 recorded active steps per requested extra second across that visit. Different visits cannot share steps. Frame and movement percentiles stay separate for each buffer size.

1. Run `npm run smoke:measure` to restore the road, mine, convoy, inquiry, finale and road again through the game. The check requires accepted movement on every visit. It exports a Live play report and images named for the web revision. Default settings are Performance, 2D and reduced motion. Add `PLAY_MOTION=full PLAY_SUSTAIN=10` for ten extra seconds per scene. Use `PLAY_VIEW=3d` or `PLAY_TIER=balanced` for another view or tier. Keep profiles separate.
2. For physical tests launch from a cold profile. Play the same route and visit **Settings → Graphics → Performance diagnostics → Live play report**. Download the JSON. Make a second pass with automatic changes enabled, including a sustained warm-device session. Record hardware, display density, energy use, thermals and throttling alongside the reports. The report contains no save code or player name.
3. Run `npm run compare:performance -- old.json new.json`. The tool matches scene, kind, camera, tier, view and buffer dimensions and reports unpaired samples separately. Only compare like devices, inputs and motion preferences. An empty metric means unmeasured. A change in a percentile is a difference in milliseconds.

Performance aims for 30 fps and Balanced and High aim for 60. The proposed p95 allowances with 25% headroom are 41.7 and 20.8 ms. Also check active p95 simulation steps under 4 ms, movement under 100 ms and no main-thread task over 100 ms. The navigation clock includes reading, setup and menu time. A movement sample ends after drawing the first changed position, before physical display. Heap readings cover JavaScript when available. Draw calls, scene resources and shadow work are separate indicators. Counters have bounded sample windows. No telemetry is transmitted.

For a HUD change, compare the same trip with the browser’s DOM mutation inspector. Watch for repeated replacements of unchanged squad labels, health readouts or controls while the order panel is closed. While paused, open Review orders and focus a control. Resume and verify that focus returns to the battlefield. With full motion on, compare small marching squads and a zoomed view in both directions. A hit or attack must interrupt a marching pose immediately.

When a run misses a target, separate renderer, HUD and step timing. Test the matching camera in the 3D stage benchmark. Compare draw calls, triangles and program counts against `scripts/stage-ceilings.json`. A still synthetic camera, software renderer or passing functional smoke test cannot certify physical frame rate, controller behaviour, battery life or speech intelligibility.
