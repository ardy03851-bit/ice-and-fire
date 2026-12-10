import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_WINDOWS,
  JUDGEMENT,
  ScoreKeeper,
  judgeTiming,
  pointsFor,
  rankFor,
  windowsForBpm,
} from '../src/core/timing.js';
import { Conductor, ManualClock } from '../src/core/conductor.js';

test('dead-on input is perfect', () => {
  const r = judgeTiming(0, DEFAULT_WINDOWS);
  assert.equal(r.judgement, JUDGEMENT.PERFECT);
  assert.equal(r.accuracy, 1);
});

test('slightly early / late stays inside the good window', () => {
  const early = judgeTiming(-(DEFAULT_WINDOWS.perfect + 0.01), DEFAULT_WINDOWS);
  const late = judgeTiming(DEFAULT_WINDOWS.perfect + 0.01, DEFAULT_WINDOWS);
  assert.equal(early.judgement, JUDGEMENT.EARLY);
  assert.equal(late.judgement, JUDGEMENT.LATE);
  assert.ok(early.accuracy > 0.8 && early.accuracy < 1);
  assert.ok(late.accuracy > 0.8 && late.accuracy < 1);
});

test('outside the window is a miss and reports the reason', () => {
  const late = judgeTiming(DEFAULT_WINDOWS.late + 0.001, DEFAULT_WINDOWS);
  const early = judgeTiming(-(DEFAULT_WINDOWS.early + 0.001), DEFAULT_WINDOWS);
  assert.equal(late.judgement, JUDGEMENT.MISS);
  assert.equal(late.reason, 'late');
  assert.equal(early.reason, 'tooEarly');
  assert.equal(late.accuracy, 0);
});

test('accuracy never increases with error', () => {
  let prev = 1.1;
  for (let e = 0; e <= DEFAULT_WINDOWS.late; e += 0.005) {
    const r = judgeTiming(e, DEFAULT_WINDOWS);
    assert.ok(r.accuracy <= prev + 1e-9, `accuracy must be monotonic at ${e}`);
    prev = r.accuracy;
  }
});

test('windows tighten on fast songs but keep a floor', () => {
  const fast = windowsForBpm(240);
  const slow = windowsForBpm(60);
  assert.ok(fast.perfect < DEFAULT_WINDOWS.perfect);
  assert.ok(fast.perfect >= 0.03);
  assert.ok(slow.perfect <= DEFAULT_WINDOWS.perfect);
  assert.ok(fast.late >= 0.085);
});

test('points scale with accuracy and combo', () => {
  assert.equal(pointsFor(0, 10), 0);
  assert.ok(pointsFor(1, 10) > pointsFor(0.5, 10));
  assert.ok(pointsFor(1, 50) > pointsFor(1, 0));
  assert.equal(pointsFor(1, 5000), pointsFor(1, 100), 'combo multiplier is capped');
});

test('ranks map from accuracy', () => {
  assert.equal(rankFor(1), 'S+');
  assert.equal(rankFor(0.96), 'S');
  assert.equal(rankFor(0.91), 'A');
  assert.equal(rankFor(0.85), 'B');
  assert.equal(rankFor(0.72), 'C');
  assert.equal(rankFor(0.4), 'D');
});

test('ScoreKeeper tracks combo, accuracy and resets on miss', () => {
  const s = new ScoreKeeper();
  s.register(JUDGEMENT.PERFECT, 1);
  s.register(JUDGEMENT.PERFECT, 1);
  assert.equal(s.combo, 2);
  assert.equal(s.score, pointsFor(1, 1) + pointsFor(1, 2));
  assert.equal(s.accuracy, 1);

  s.register(JUDGEMENT.EARLY, 0.8);
  assert.equal(s.combo, 3);
  assert.ok(Math.abs(s.accuracy - (1 + 1 + 0.8) / 3) < 1e-9);

  s.register(JUDGEMENT.MISS, 0);
  assert.equal(s.combo, 0);
  assert.equal(s.misses, 1);
  assert.equal(s.maxCombo, 3);
  assert.equal(s.judged, 4);
});

test('conductor converts between beats and seconds', () => {
  const clock = new ManualClock(10);
  const c = new Conductor({ bpm: 120, clock, offset: 1 });
  c.start(0);
  assert.equal(c.beatDur, 0.5);
  assert.equal(c.time, 0);
  clock.advance(1);
  assert.equal(c.time, 1);
  assert.equal(c.beat, 2);
  assert.equal(c.timeAtBeat(4), 3);
  assert.equal(c.beatAt(3), 4);
});

test('conductor pause freezes song time', () => {
  const clock = new ManualClock(0);
  const c = new Conductor({ bpm: 100, clock });
  c.start(0);
  clock.advance(1.5);
  assert.ok(Math.abs(c.time - 1.5) < 1e-9);
  c.pause();
  clock.advance(5);
  assert.ok(Math.abs(c.time - 1.5) < 1e-9);
  c.resume();
  clock.advance(0.5);
  assert.ok(Math.abs(c.time - 2.0) < 1e-9);
});
