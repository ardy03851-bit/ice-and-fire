# Ice &amp; Fire

A one-button orbit rhythm game inspired by *A Dance of Fire and Ice*.
Two planets (fire and ice) travel a path of tiles. One stays anchored while the
other sweeps around it; tap on the beat and they swap. Miss, and the run
restarts.

The look follows the original game: a pale tile track on a quiet starfield, two
solid planets, a thin arc trailing the moving one and a dashed orbit guide.
Nothing else glows, shakes or sparkles.

This repository is the **playable base**, not a finished game: a small, clean,
well-tested engine with a flat canvas renderer, procedural audio and a level
format that is easy to extend.

**Play:** https://ardy03851-bit.github.io/ice-and-fire/

## Controls

| Input | Action |
| --- | --- |
| Any key / click / tap | Hit the next tile (anywhere on screen) |
| `Esc` | Pause / resume |
| `M` | Mute |
| `↑` / `↓` | (reserved for volume in a future pass) |

Works on desktop, iPad and phones. The canvas is DPR-aware, uses safe-area
insets and locks scrolling/zoom.

## How the rhythm works

A level is a list of **sweeps** — the signed arc, in degrees, that the orbiting
planet travels around the current tile before it lands on the next one.

| Sweep | Arc | Beats |
| --- | --- | --- |
| 180° | half circle, straight path | 1 |
| 90° | quarter turn | 1/2 |
| 45° | gentle bend | 1/4 |
| -90° | counter-clockwise corner | 1/2 |

The planet always turns at **180° per beat**, so the angular speed is constant
and the timing is simply `|sweep| / 180` beats. Tile times are precomputed at
load, so a hit is judged with a single subtraction against the audio clock.

Timing windows (scaled slightly for fast songs, `src/core/timing.js`):

- **Perfect** ±46 ms
- **Early / Late** up to ±135 ms
- Outside that: pressing early is ignored (no penalty), pressing late or
  letting the window pass is a **miss** and restarts the run.

## Project layout

```
index.html            markup + overlays (menu, HUD, pause, fail, results)
styles.css            UI shell, responsive layout, safe-area handling
src/
  main.js             app shell: renderer/audio/game wiring, RAF loop, UI state
  core/
    mathx.js          pure math, seeded RNG, colour helpers
    timing.js         judgement windows, scoring, ranks
    level.js          level model + path geometry (pure, unit tested)
    conductor.js      song clock with pluggable time source
    input.js          keyboard/pointer/touch unification, settings store
  game/game.js        state machine: ready → playing ⇄ paused → failed/complete
  render/
    renderer.js       flat canvas scene: tile track, dashed orbit, planets, trail
    camera.js         smooth follow camera (path-following, no shake)
    vfx.js            thin hit / miss rings and a faint fail wash
  audio/audio.js      WebAudio graph, generative band, hit/miss SFX
  levels/levels.js    three level definitions (data only)
tests/                node:test unit tests for the pure core
scripts/              build, dev server, Playwright smoke + screenshot tools
```

The renderer never mutates game state; `Game` exposes read-only views
(`planetsAt(time)`, `progress`, `score`) and emits events to the VFX system.
That split is what makes the whole loop testable with a fake clock.

## Run it

```bash
npm start          # static server on http://localhost:4173
npm test           # 30 unit tests, no browser needed
npm run build      # copies the runtime into dist/
```

Optional browser checks (need Playwright available):

```bash
node scripts/serve.mjs &
node scripts/smoke.mjs   # real input, pause, fail/retry, level switch
node scripts/shot.mjs    # screenshots to /tmp for visual review
```

No dependencies are required to play or build. `playwright` is only used by the
optional scripts above.

## Adding a level

Append to `LEVEL_DEFS` in `src/levels/levels.js`:

```js
{
  id: 'new-route',
  name: 'New Route',
  bpm: 140,
  leadInBeats: 4,
  // sweep per tile; the last entry is only a landing pad
  arcs: [180, 180, 90, 90, 45, 45, 180],
  palette: { fire: '#ff6a3d', ice: '#4fe6ff', path: '#6d5b9c' },
  music: { root: 45, scale: [0, 2, 3, 5, 7, 8, 10], progression: [0, 5, 2, 4] },
}
```

`createLevel` validates sweeps (5°–180°), BPM and tile count, then derives
positions, directions, durations and per-level timing windows.

## Extending the engine

The base is deliberately small, but the seams are in place:

- **Custom songs** — `AudioEngine` already exposes a song clock and a music
  bus. Swap the generative sequencer for `AudioBufferSourceNode` playback and
  drive `Conductor` from `audioContext.currentTime`; judgement code does not
  change.
- **More tile types** — add fields to the tile record in `createLevel`
  (holds, twirls, speed changes) and branch in `Game.attemptHit`.
- **Charts from JSON** — `createLevel` takes a plain object, so a level can be
  fetched at runtime.
- **More feedback** — `VFX` deliberately holds just rings and a faint wash;
  extend `draw()` if a level ever needs more.
- **Judgement variants** — `timing.js` is pure, so alternate windows
  (e.g. "strict" mode) drop in as data.

## Performance & devices

- One canvas, no DOM per entity, one gradient reused per frame, no blur passes.
- The camera tracks the path (tile to tile), never the swinging planets, so the
  view cannot bob or judder on every hit; positions are exponentially damped.
- Quality tiers (low / balanced / high) only change star count and the DPR cap;
  the game downgrades itself if the average frame time stays above ~26 ms.
- `prefers-reduced-motion` removes the count-in growth and overlay motion.

## Deployment

`.github/workflows/deploy.yml` runs the tests, builds `dist/` and publishes it
with GitHub Pages on every push to `main`. `ci.yml` runs the test suite on pull
requests. No build step is required locally; the site is plain ES modules.

## License

MIT — do what you like, credit is appreciated.
