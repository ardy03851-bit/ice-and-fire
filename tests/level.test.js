import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createLevel,
  beatsForSweep,
  orbitPoint,
  pathBounds,
  MAX_SWEEP,
} from '../src/core/level.js';
import { LEVEL_DEFS } from '../src/levels/levels.js';

const level = (arcs, extra = {}) => createLevel({ id: 'test', bpm: 120, arcs, ...extra });

test('180 degrees is one beat, 90 half, 45 a quarter', () => {
  assert.equal(beatsForSweep(180), 1);
  assert.equal(beatsForSweep(90), 0.5);
  assert.equal(beatsForSweep(45), 0.25);
  assert.equal(beatsForSweep(-90), 0.5);
});

test('tile times accumulate at the sweep rate', () => {
  const lv = level([180, 90, 90, 45, 180], { leadInBeats: 2 });
  const beat = 0.5;
  assert.equal(lv.beatDur, beat);
  assert.equal(lv.leadIn, 1);

  assert.equal(lv.tiles[0].time, 1);
  assert.equal(lv.tiles[1].time, 1 + 180 / 180 * beat);
  assert.equal(lv.tiles[2].time, 1 + (1 + 0.5) * beat);
  assert.equal(lv.tiles[3].time, 1 + (1 + 0.5 + 0.5) * beat);
  assert.equal(lv.tiles[4].time, 1 + (1 + 0.5 + 0.5 + 0.25) * beat);
  assert.equal(lv.totalBeats, 1 + 0.5 + 0.5 + 0.25);
  assert.equal(lv.duration, lv.tiles[4].time);
});

test('a straight level lays tiles in a line, one radius apart', () => {
  const lv = level([180, 180, 180, 180], { radius: 100 });
  for (let i = 1; i < lv.tiles.length; i += 1) {
    const a = lv.tiles[i - 1];
    const b = lv.tiles[i];
    assert.ok(Math.abs(b.x - a.x - 100) < 1e-6, 'expected +x step of one radius');
    assert.ok(Math.abs(b.y - a.y) < 1e-6, 'expected no vertical drift');
  }
});

test('a 90 degree sweep turns the path by a right angle', () => {
  const lv = level([90, 90, 180], { radius: 50 });
  const [a, b, c] = lv.tiles;
  const u = { x: b.x - a.x, y: b.y - a.y };
  const v = { x: c.x - b.x, y: c.y - b.y };
  const dot = u.x * v.x + u.y * v.y;
  assert.ok(Math.abs(dot) < 1e-6, `vectors should be perpendicular, dot=${dot}`);
  assert.ok(Math.abs(Math.hypot(u.x, u.y) - 50) < 1e-6);
});

test('orbit landing point equals the next tile for every sweep', () => {
  const arcs = [180, 90, -90, 45, -45, 135, 60, 180, 90];
  const lv = level(arcs, { radius: 70 });
  for (let i = 0; i < lv.tiles.length - 1; i += 1) {
    const tile = lv.tiles[i];
    const next = lv.tiles[i + 1];
    const start = orbitPoint(tile, lv.radius, 0);
    const end = orbitPoint(tile, lv.radius, 1);
    assert.ok(
      Math.abs(Math.hypot(start.x - tile.x, start.y - tile.y) - lv.radius) < 1e-6,
      'start is one radius from the tile',
    );
    assert.ok(Math.hypot(end.x - next.x, end.y - next.y) < 1e-6, `tile ${i} lands on tile ${i + 1}`);
  }
});

test('the orbiting planet at progress 0 sits on the previous tile', () => {
  const lv = level([180, 90, -45, 90, 180], { radius: 80 });
  for (let i = 1; i < lv.tiles.length - 1; i += 1) {
    const p = orbitPoint(lv.tiles[i], lv.radius, 0);
    assert.ok(Math.hypot(p.x - lv.tiles[i - 1].x, p.y - lv.tiles[i - 1].y) < 1e-6);
  }
});

test('rejects malformed levels', () => {
  assert.throws(() => level([180]), /at least 2/);
  assert.throws(() => level([180, 200]), /bad sweep/);
  assert.throws(() => level([180, 0]), /bad sweep/);
  assert.throws(() => createLevel({ id: 'x', bpm: 0, arcs: [180, 180] }), /bpm/);
});

test('every shipping level is valid and playable', () => {
  assert.ok(LEVEL_DEFS.length >= 3);
  for (const def of LEVEL_DEFS) {
    const lv = createLevel(def);
    assert.ok(lv.tiles.length > 20, `${lv.id} is long enough`);
    assert.ok(lv.totalBeats > 8);
    assert.ok(lv.duration > 8, `${lv.id} lasts more than 8s`);
    for (const sweep of def.arcs) {
      assert.ok(Math.abs(sweep) <= MAX_SWEEP);
      assert.ok(Math.abs(sweep) % 5 === 0, 'sweeps snap to 5 degree steps');
    }
    const bounds = pathBounds(lv.tiles);
    assert.ok(bounds.w > 0 || bounds.h > 0, 'path has extent');
    assert.ok(lv.tiles.every((t) => Number.isFinite(t.time)));
  }
});

test('difficulty ordering matches BPM', () => {
  const bpms = LEVEL_DEFS.map((d) => d.bpm);
  for (let i = 1; i < bpms.length; i += 1) assert.ok(bpms[i] > bpms[i - 1]);
});
