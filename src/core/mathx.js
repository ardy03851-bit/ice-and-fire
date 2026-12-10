// Small math helpers shared by the simulation and the renderer.
// Pure functions only: this module must stay importable from Node for tests.

export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, v) => (b === a ? 0 : (v - a) / (b - a));
export const smoothstep = (t) => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};

/** Frame-rate independent exponential smoothing. lambda ~ 1/s. */
export const damp = (current, target, lambda, dt) =>
  lerp(current, target, 1 - Math.exp(-lambda * dt));

/** Ease-out that never overshoots integer 1. */
export const easeOutCubic = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
export const easeOutBack = (t, s = 1.7) => {
  const x = clamp(t, 0, 1) - 1;
  return 1 + (s + 1) * x * x * x + s * x * x;
};

export const rand = (rng = Math.random) => rng();
export const randRange = (a, b, rng = Math.random) => a + (b - a) * rng();
export const randInt = (a, b, rng = Math.random) => Math.floor(randRange(a, b + 1, rng));
export const pick = (arr, rng = Math.random) => arr[Math.floor(rng() * arr.length) % arr.length];

export const mod = (n, m) => ((n % m) + m) % m;

/** Deterministic PRNG so particle bursts can be replayed identically. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const vec = (x = 0, y = 0) => ({ x, y });
export const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
export const mul = (a, s) => ({ x: a.x * s, y: a.y * s });
export const len = (a) => Math.hypot(a.x, a.y);
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const normalize = (a) => {
  const l = len(a);
  return l < 1e-9 ? { x: 0, y: 0 } : { x: a.x / l, y: a.y / l };
};
export const fromAngle = (deg, radius = 1) => ({
  x: Math.cos(deg * DEG) * radius,
  y: Math.sin(deg * DEG) * radius,
});
/** Rotate a vector by `deg` degrees (screen space: +y is down, so positive = clockwise). */
export const rot = (v, deg) => {
  const c = Math.cos(deg * DEG);
  const s = Math.sin(deg * DEG);
  return { x: v.x * c - v.y * s, y: v.x * s + v.y * c };
};
export const angleOf = (v) => Math.atan2(v.y, v.x) / DEG;
/** Signed shortest delta from angle a to angle b, in degrees, within (-180, 180]. */
export function shortestDelta(aDeg, bDeg) {
  let d = mod(bDeg - aDeg + 180, 360) - 180;
  if (d === -180) d = 180;
  return d;
}

export const rgba = (hex, alpha = 1) => {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(full, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
};

export const mixHex = (a, b, t) => {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const ch = (shift) => Math.round(lerp((pa >> shift) & 255, (pb >> shift) & 255, clamp(t, 0, 1)));
  return `#${((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1)}`;
};
