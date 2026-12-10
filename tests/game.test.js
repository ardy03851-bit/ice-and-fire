import test from 'node:test';
import assert from 'node:assert/strict';

import { ManualClock } from '../src/core/conductor.js';
import { createLevel, orbitPoint } from '../src/core/level.js';
import { Game, STATE } from '../src/game/game.js';

const makeGame = async (arcs = [180, 90, 90, 180, 180], extra = {}) => {
  const level = createLevel({ id: 'unit', bpm: 120, arcs, ...extra });
  const clock = new ManualClock(0);
  const counts = { hit: 0, miss: 0, start: 0, complete: 0 };
  const effects = {
    onStart: () => (counts.start += 1),
    onHit: () => (counts.hit += 1),
    onMiss: () => (counts.miss += 1),
    onRestart: () => {},
    onComplete: () => (counts.complete += 1),
  };
  const game = new Game({ level, clock, effects });
  await game.start();
  return { game, clock, level, counts };
};

test('a perfectly timed run completes with 100% accuracy', async () => {
  const { game, clock, level, counts } = await makeGame();
  assert.equal(game.state, STATE.PLAYING);
  assert.equal(game.index, 0);

  let guard = 0;
  while (!game.isLastTile && guard < 100) {
    const target = game.nextTile;
    clock.t = target.time;
    const r = game.press('test');
    assert.equal(r.type, 'hit');
    assert.equal(r.judgement, 'perfect');
    guard += 1;
  }

  assert.equal(game.state, STATE.COMPLETE);
  assert.equal(game.index, level.tiles.length - 1);
  assert.equal(game.score.accuracy, 1);
  assert.equal(game.score.maxCombo, level.tiles.length - 1);
  assert.equal(game.score.misses, 0);
  assert.equal(counts.complete, 1);
  assert.equal(counts.hit, level.tiles.length - 1);
});

test('early presses outside the window are free (no penalty)', async () => {
  const { game, clock } = await makeGame();
  const target = game.nextTile;
  clock.t = target.time - (game.level.windows.early + 0.05);
  const r = game.press();
  assert.equal(r.type, 'tooEarly');
  assert.equal(game.index, 0);
  assert.equal(game.score.score, 0);
  assert.equal(game.score.misses, 0);
  assert.equal(game.state, STATE.PLAYING);
});

test('hits inside the early window register', async () => {
  const { game, clock } = await makeGame();
  clock.t = game.nextTile.time - game.level.windows.perfect * 0.5;
  const r = game.press();
  assert.equal(r.type, 'hit');
  assert.equal(r.judgement, 'perfect');
  assert.equal(game.index, 1);
});

test('pressing too late fails the run', async () => {
  const { game, clock, counts } = await makeGame();
  clock.t = game.nextTile.time + game.level.windows.late + 0.01;
  const r = game.press();
  assert.equal(r.type, 'miss');
  assert.equal(game.state, STATE.FAILED);
  assert.equal(game.score.misses, 1);
  assert.equal(counts.miss, 1);
  assert.equal(game.failedAtTile, 1);
});

test('missing the window auto-fails on update', async () => {
  const { game, clock } = await makeGame();
  clock.t = game.nextTile.time + game.level.windows.late + 0.02;
  game.update();
  assert.equal(game.state, STATE.FAILED);
});

test('a failed run restarts from tile 0 after the lockout', async () => {
  const { game, clock } = await makeGame();
  clock.t = game.nextTile.time + game.level.windows.late + 0.01;
  game.press();
  assert.equal(game.state, STATE.FAILED);

  // Too fast: the retry guard swallows it.
  const blocked = game.press();
  assert.equal(blocked.type, 'blocked');

  clock.t += game.retryDelay + 0.01;
  const restarted = game.press();
  assert.equal(restarted.type, 'restart');
  assert.equal(game.state, STATE.PLAYING);
  assert.equal(game.index, 0);
  assert.equal(game.score.score, 0);
  assert.equal(game.conductor.time, 0);
});

test('pause freezes song time and resume continues', async () => {
  const { game, clock } = await makeGame();
  clock.t = 1.0;
  const before = game.time;
  game.pause();
  assert.equal(game.state, STATE.PAUSED);
  clock.t = 4.0;
  assert.equal(game.time, before);
  game.resume();
  clock.t = 4.5;
  assert.ok(Math.abs(game.time - (before + 0.5)) < 1e-9);
  assert.equal(game.state, STATE.PLAYING);
});

test('planet positions are continuous across a hit', async () => {
  const { game, clock, level } = await makeGame();
  clock.t = game.nextTile.time;
  const tile = game.currentTile;
  const next = game.nextTile;
  const atEnd = orbitPoint(tile, level.radius, 1);
  game.press();
  clock.t += 0.0001;
  const st = game.planetsAt(clock.t);
  assert.equal(game.index, 1);
  assert.ok(Math.hypot(st.anchor.x - next.x, st.anchor.y - next.y) < 1e-6, 'anchor lands on the tile');
  assert.ok(
    Math.hypot(st.orbiter.x - tile.x, st.orbiter.y - tile.y) < 0.1,
    'the old anchor becomes the orbiter',
  );
  assert.ok(Math.hypot(atEnd.x - next.x, atEnd.y - next.y) < 1e-6, 'sweep ends on the new anchor');
});

test('the orbiter sweeps at a constant 180 degrees per beat', async () => {
  const { game, clock, level } = await makeGame([180, 180, 180]);
  const tile = game.currentTile;
  clock.t = tile.time + tile.duration * 0.25;
  const a = game.planetsAt(clock.t).orbiter;
  clock.t = tile.time + tile.duration * 0.75;
  const b = game.planetsAt(clock.t).orbiter;
  const angA = Math.atan2(a.y - tile.y, a.x - tile.x);
  const angB = Math.atan2(b.y - tile.y, b.x - tile.x);
  const swept = Math.abs(((angB - angA + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
  assert.ok(Math.abs(swept - Math.PI / 2) < 0.02, `expected a quarter turn, got ${swept}`);
  assert.equal(level.tiles[0].sweep, 180);
});

test('autoplay mode clears the level on its own', async () => {
  const { game, clock } = await makeGame([180, 90, 45, 45, 90, 180], {});
  game.autoplay = true;
  for (let i = 0; i < 4000 && game.state === STATE.PLAYING; i += 1) {
    clock.advance(1 / 120);
    game.update();
  }
  assert.equal(game.state, STATE.COMPLETE);
  assert.ok(game.score.accuracy > 0.99);
});

test('presses do nothing on the menu-equivalent READY state before start', async () => {
  const level = createLevel({ id: 'ready', bpm: 120, arcs: [180, 180, 180] });
  const clock = new ManualClock(0);
  const game = new Game({ level, clock });
  assert.equal(game.state, STATE.READY);
  const r = game.press();
  assert.equal(r.type, 'start');
  assert.equal(game.index, 0);
});
