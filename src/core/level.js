// Level model + path geometry.
//
// A level is a list of "sweeps": the signed arc (in degrees) the orbiting
// planet traces around the current tile before landing on the next one.
//   |sweep| = 180  -> half circle -> 1 beat   (straight path)
//   |sweep| =  90  -> quarter     -> 1/2 beat (right-angle turn)
//   |sweep| =  45  -> eighth      -> 1/4 beat (gentle turn)
// The planet always turns at 180 degrees per beat, so a sweep of `a` degrees
// always takes `|a| / 180` beats at a constant angular speed.

import { DEG, fromAngle } from './mathx.js';
import { windowsForBpm } from './timing.js';

export const MAX_SWEEP = 180;
export const MIN_SWEEP = 5;

export function beatsForSweep(sweep) {
  return Math.abs(sweep) / MAX_SWEEP;
}

export function durationForSweep(sweep, bpm) {
  return beatsForSweep(sweep) * (60 / bpm);
}

/**
 * @param {object} def
 * @param {string} def.id
 * @param {string} def.name
 * @param {number} def.bpm
 * @param {number[]} def.arcs signed sweeps, one per tile (arcs[i] = tile i -> i+1)
 * @param {number} [def.leadInBeats]
 * @param {object} [def.palette]
 */
export function createLevel(def) {
  const {
    id,
    name = id,
    bpm,
    arcs = [],
    leadInBeats = 4,
    radius = 78,
    palette = {},
    music = {},
  } = def;

  if (!Array.isArray(arcs) || arcs.length < 2) {
    throw new Error(`Level "${id}": needs at least 2 tiles`);
  }
  if (!(bpm > 20 && bpm < 400)) {
    throw new Error(`Level "${id}": bpm out of range (${bpm})`);
  }
  arcs.forEach((a, i) => {
    if (!Number.isFinite(a) || Math.abs(a) < MIN_SWEEP || Math.abs(a) > MAX_SWEEP) {
      throw new Error(`Level "${id}": bad sweep at tile ${i} (${a})`);
    }
    if (Math.abs(a) === 180 && i === 0) {
      // fine: straight opening
    }
  });

  const beatDur = 60 / bpm;
  const leadIn = leadInBeats * beatDur;
  const tiles = [];
  let x = 0;
  let y = 0;
  let time = leadIn;

  for (let i = 0; i < arcs.length; i += 1) {
    const sweep = arcs[i];
    // Direction from tile i back towards tile i-1 (planet's start point).
    const startDir = i === 0 ? 180 : tiles[i - 1].endDir + 180;
    const endDir = startDir + sweep;
    const duration = durationForSweep(sweep, bpm);
    const next = { x: x + Math.cos(endDir * DEG) * radius, y: y + Math.sin(endDir * DEG) * radius };

    tiles.push({
      index: i,
      sweep,
      beats: beatsForSweep(sweep),
      time,
      duration,
      x,
      y,
      startDir,
      endDir,
      isLast: i === arcs.length - 1,
    });

    x = next.x;
    y = next.y;
    time += duration;
  }

  // Final tile is a landing pad only: it has no outgoing sweep.
  const last = tiles[tiles.length - 1];
  last.sweep = 0;
  last.beats = 0;
  last.duration = 0;
  last.isLast = true;

  const totalBeats = tiles.reduce((acc, t) => acc + t.beats, 0);

  return {
    id,
    name,
    bpm,
    arcs: arcs.slice(),
    radius,
    beatDur,
    leadIn,
    tiles,
    totalBeats,
    duration: last.time,
    endTime: last.time,
    palette: { ...DEFAULT_PALETTE, ...palette },
    music,
    windows: def.windows || windowsForBpm(bpm),
  };
}

export const DEFAULT_PALETTE = {
  bg0: '#05070d',
  bg1: '#0d1424',
  fire: '#ff5a3c',
  fireHot: '#ffd7a8',
  ice: '#3f8cff',
  iceHot: '#d8ecff',
  path: '#7a6ba8',
  // Flat, pale track — the ADOFAI look: light tiles on a quiet backdrop.
  tile: '#e9ebf1',
  tileBand: '#d6d9e2',
  tileEdge: '#b4b9c6',
  ink: '#f4f4f8',
};

/** Shortest path to travel from tile i to tile j (used by the camera). */
export function tilePath(tiles, from, to) {
  const out = [];
  for (let i = Math.max(0, from); i <= Math.min(tiles.length - 1, to); i += 1) out.push(tiles[i]);
  return out;
}

/** Position + heading of the orbiting planet at progress `s` in [0,1]. */
export function orbitPoint(tile, radius, s) {
  const dir = tile.startDir + tile.sweep * s;
  const p = fromAngle(dir, radius);
  return { x: tile.x + p.x, y: tile.y + p.y, dir };
}

/** Total chord length of the path (for progress bars / camera fit). */
export function pathBounds(tiles) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const t of tiles) {
    minX = Math.min(minX, t.x);
    minY = Math.min(minY, t.y);
    maxX = Math.max(maxX, t.x);
    maxY = Math.max(maxY, t.y);
  }
  return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY };
}
