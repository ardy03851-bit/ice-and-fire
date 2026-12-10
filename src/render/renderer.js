// Flat, minimal canvas renderer in the spirit of A Dance of Fire and Ice:
// a pale tile path, two solid planets, one thin trail and a dashed orbit
// guide. No bloom, no particles, no vignette, no moving background.
//
// The renderer only reads game state; it never mutates it.

import { Camera, zoomForViewport } from './camera.js';
import { VFX } from './vfx.js';
import { TAU, clamp, lerp, mod, mixHex, rgba } from '../core/mathx.js';
import { orbitPoint } from '../core/level.js';
import { STATE } from '../game/game.js';

const TILE = 34; // tile side, in world units
const BAND = 30; // path ribbon width (slightly narrower than a tile)
const STARS = 110;

function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export class Renderer {
  constructor(canvas, { level, game = null, quality = 'high' } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
    this.level = level;
    this.game = game;
    this.camera = new Camera();
    this.vfx = new VFX({ quality });
    this.quality = quality;
    this.dpr = 1;
    this.w = 0;
    this.h = 0;
    this.stars = [];
    this.time = 0;
    this.view = null;
    this.rng = Math.random;
    this.bgGrad = null;
    this.reducedMotion =
      typeof matchMedia !== 'undefined' &&
      matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.setLevel(level);
  }

  setQuality(q) {
    this.quality = q;
    this.vfx.setQuality(q);
  }

  setLevel(level) {
    this.level = level;
    this.vfx.setPalette(level.palette);
    const p = level.palette;
    const tileColor = p.tile || '#e9ebf1';
    this.colors = {
      tile: tileColor,
      band: p.tileBand || mixHex(tileColor, '#000000', 0.06),
      edge: p.tileEdge || mixHex(tileColor, '#000000', 0.24),
      ink: p.ink || '#f4f4f8',
    };
    const t = level.tiles[Math.min(2, level.tiles.length - 1)];
    this.camera.snap({ x: t.x, y: t.y });
    this.makeStars();
    this.buildGradients();
  }

  setGame(game) {
    this.game = game;
    if (game) {
      const t = game.currentTile;
      this.camera.snap({ x: t.x, y: t.y }, this.zoom);
    }
  }

  makeStars() {
    const rng = (() => {
      let a = 20240117;
      return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    })();
    const n = this.quality === 'low' ? 60 : STARS;
    this.stars = Array.from({ length: n }, () => ({
      x: rng(),
      y: rng(),
      r: 0.5 + rng() * 1.1,
      a: 0.25 + rng() * 0.5,
      tw: 0.4 + rng() * 1.4,
      ph: rng() * TAU,
    }));
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    if (this.w === w && this.h === h && this.dpr === dpr) return;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.camera.resize(w, h);
    this.buildGradients();
  }

  buildGradients() {
    const { ctx, w, h } = this;
    if (!w || !h) return;
    const p = this.level.palette;
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, p.bg1);
    g.addColorStop(1, p.bg0);
    this.bgGrad = g;
  }

  get zoom() {
    return zoomForViewport(this.w, this.h);
  }

  // --- main entry --------------------------------------------------------
  render(dt, time) {
    this.resize();
    this.time = time;
    const { ctx, w, h, dpr } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    this.drawBackdrop(time);

    // Menu: just the stars. The track only exists while a level runs.
    if (!this.game) return;

    this.buildPlayView(dt, time);

    ctx.save();
    this.camera.apply(ctx, w, h);
    this.drawPath();
    this.drawOrbit();
    this.drawPlanets();
    this.vfx.draw(ctx);
    ctx.restore();

    this.vfx.drawScreen(ctx, w, h);
    this.drawCountIn(time);
  }

  buildPlayView(dt, time) {
    const g = this.game;
    const tile = g.currentTile;
    const next = g.nextTile;
    const planets = g.planetsAt(time);

    // Camera walks the path itself (tile to tile), never the swinging
    // planets, so it cannot bob or judder on every hit.
    const travelled =
      time < tile.time ? 0 : clamp(planets.progress, 0, 1);
    const target = {
      x: lerp(tile.x, next.x, travelled),
      y: lerp(tile.y, next.y, travelled),
    };
    this.camera.follow(target, { zoom: this.zoom });
    this.camera.update(dt);

    this.view = {
      planetAnchor: planets.anchor,
      planetOrbiter: planets.orbiter,
      orbitTile: tile,
      progress: planets.progress,
      index: g.index,
      state: g.state,
    };
  }

  buildMenuView(dt, time) {
    const tiles = this.level.tiles;
    const idx = Math.min(2, tiles.length - 2);
    const tile = tiles[idx];
    const next = tiles[idx + 1];
    const per = 1.9;
    const frac = mod(time / per, 1);
    const planets = {
      anchor: { x: tile.x, y: tile.y },
      orbiter: orbitPoint(tile, this.level.radius, frac),
    };
    const target = { x: lerp(tile.x, next.x, frac), y: lerp(tile.y, next.y, frac) };
    this.camera.follow(target, { zoom: this.zoom });
    this.camera.update(dt);
    this.view = {
      planetAnchor: planets.anchor,
      planetOrbiter: planets.orbiter,
      orbitTile: tile,
      progress: frac,
      index: idx,
      state: null,
    };
  }

  // --- backdrop ----------------------------------------------------------
  drawBackdrop(time) {
    const { ctx, w, h, level } = this;
    ctx.fillStyle = this.bgGrad || level.palette.bg0;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = '#dfe6ff';
    for (const s of this.stars) {
      const tw = 0.75 + 0.25 * Math.sin(time * s.tw + s.ph);
      ctx.globalAlpha = s.a * tw;
      ctx.beginPath();
      ctx.arc(mod(s.x * w, w), mod(s.y * h, h), s.r, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Quiet scrim so HUD text stays legible over pale tiles.
    if (this.game) {
      const top = ctx.createLinearGradient(0, 0, 0, 130);
      top.addColorStop(0, 'rgba(0, 0, 0, 0.42)');
      top.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = top;
      ctx.fillRect(0, 0, w, 130);

      const bottom = ctx.createLinearGradient(0, h - 90, 0, h);
      bottom.addColorStop(0, 'rgba(0, 0, 0, 0)');
      bottom.addColorStop(1, 'rgba(0, 0, 0, 0.35)');
      ctx.fillStyle = bottom;
      ctx.fillRect(0, h - 90, w, 90);
    }
  }

  // --- path --------------------------------------------------------------
  visibleRange() {
    const tiles = this.level.tiles;
    const active = this.view ? this.view.index : 0;
    const from = Math.max(0, active - 6);
    const to = Math.min(tiles.length - 1, active + 18);
    return { from, to };
  }

  strokeTrack(list, color, width, alpha) {
    const { ctx } = this;
    if (list.length < 2) return;
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(list[0].x, list[0].y);
    for (let i = 1; i < list.length; i += 1) ctx.lineTo(list[i].x, list[i].y);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  drawPath() {
    const { ctx } = this;
    const tiles = this.level.tiles;
    const { from, to } = this.visibleRange();
    const active = this.view ? this.view.index : 0;
    const c = this.colors;

    const passed = [];
    const ahead = [];
    for (let i = from; i <= to; i += 1) {
      if (i <= active) passed.push(tiles[i]);
      if (i >= active) ahead.push(tiles[i]);
    }

    // The ribbon itself: passed part slightly faded, upcoming part solid.
    this.strokeTrack(passed, c.band, BAND, 1);
    this.strokeTrack(ahead, c.band, BAND, 1);

    // Tiles.
    for (let i = from; i <= to; i += 1) {
      const t = tiles[i];
      const isPassed = i < active;
      const isCurrent = i === active;
      const isNext = i === active + 1;
      const rot = (t.isLast ? t.startDir : t.endDir) || 0;
      const size = TILE;

      ctx.save();
      ctx.translate(t.x, t.y);
      ctx.rotate(((rot % 360) * Math.PI) / 180);
      ctx.globalAlpha = isPassed ? 0.85 : 1;

      roundRectPath(ctx, -size / 2, -size / 2, size, size, 6);
      ctx.fillStyle = c.tile;
      ctx.fill();
      ctx.strokeStyle = c.edge;
      ctx.lineWidth = 1;
      ctx.globalAlpha = isPassed ? 0.6 : 0.75;
      ctx.stroke();

      // Faint inner seam, so tiles read as tiles rather than blobs.
      ctx.globalAlpha = isPassed ? 0.18 : 0.22;
      roundRectPath(ctx, -size / 2 + 4, -size / 2 + 4, size - 8, size - 8, 3);
      ctx.stroke();

      if (isCurrent) {
        ctx.globalAlpha = 0.45;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        roundRectPath(ctx, -size / 2 - 2.5, -size / 2 - 2.5, size + 5, size + 5, 7.5);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Aim ring on the next tile: closes in as the beat arrives.
    if (this.game && this.game.state === STATE.PLAYING && !this.game.isLastTile) {
      const next = this.game.nextTile;
      const dt = next.time - this.game.time;
      const k = clamp(1 - dt / Math.max(0.001, next.duration || 0.5), 0, 1);
      const r = TILE * 0.92 + TILE * 0.9 * (1 - k);
      ctx.save();
      ctx.globalAlpha = 0.28 + 0.3 * k;
      ctx.strokeStyle = this.level.palette.ice;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(next.x, next.y, r, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
  }

  // --- orbit + trail -----------------------------------------------------
  drawOrbit() {
    const view = this.view;
    if (!view) return;
    const { ctx } = this;
    const tile = view.orbitTile;
    const p = this.level.palette;
    const R = this.level.radius;
    if (!tile || !tile.duration) return;

    // Dashed guide showing where the planet will travel.
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 8]);
    ctx.beginPath();
    ctx.arc(tile.x, tile.y, R, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  /** Short arc trailing the moving planet, tapering to nothing. */
  drawTrail(anchor, orbiter, tile, progress, color) {
    const { ctx } = this;
    const R = this.level.radius;
    const sweep = tile.sweep || 0;
    if (!sweep) return;
    const nowDeg = tile.startDir + sweep * clamp(progress, 0, 1);
    const tailDeg = nowDeg - Math.sign(sweep) * Math.min(Math.abs(sweep), 48);
    const ccw = tailDeg > nowDeg;
    const steps = 9;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = color;
    for (let i = 0; i < steps; i += 1) {
      const a0 = lerp(tailDeg, nowDeg, i / steps);
      const a1 = lerp(tailDeg, nowDeg, (i + 1) / steps);
      const k = (i + 1) / steps;
      ctx.globalAlpha = 0.5 * k * k;
      ctx.lineWidth = lerp(1.2, TILE * 0.34, k);
      ctx.beginPath();
      ctx.arc(
        anchor.x,
        anchor.y,
        R,
        (a0 * Math.PI) / 180,
        (a1 * Math.PI) / 180,
        ccw,
      );
      ctx.stroke();
    }
    ctx.restore();
  }

  // --- planets -----------------------------------------------------------
  drawPlanets() {
    const view = this.view;
    if (!view) return;
    const { ctx } = this;
    const p = this.level.palette;
    const fireIsAnchor = view.index % 2 === 0;

    const anchorColor = fireIsAnchor ? p.fire : p.ice;
    const orbiterColor = fireIsAnchor ? p.ice : p.fire;

    if (view.orbitTile && view.orbitTile.duration) {
      this.drawTrail(
        view.planetAnchor,
        view.planetOrbiter,
        view.orbitTile,
        view.progress,
        orbiterColor,
      );
    }

    this.drawPlanet(view.planetAnchor.x, view.planetAnchor.y, TILE * 0.33, anchorColor);
    this.drawPlanet(view.planetOrbiter.x, view.planetOrbiter.y, TILE * 0.29, orbiterColor);
  }

  drawPlanet(x, y, r, color) {
    const { ctx } = this;
    ctx.save();

    // A small, quiet halo keeps the planet readable over pale tiles.
    const halo = ctx.createRadialGradient(x, y, r * 0.6, x, y, r * 2.2);
    halo.addColorStop(0, rgba(color, 0.18));
    halo.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(x, y, r * 2.2, 0, TAU);
    ctx.fill();

    // Flat body with a soft top-left highlight.
    const body = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
    body.addColorStop(0, mixHex(color, '#ffffff', 0.45));
    body.addColorStop(0.55, color);
    body.addColorStop(1, mixHex(color, '#000000', 0.18));
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();

    ctx.strokeStyle = rgba('#000000', 0.18);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }

  /** Beat count-in during the lead-in, drawn in screen space. */
  drawCountIn(time) {
    const g = this.game;
    if (!g || g.state === STATE.READY || g.state === STATE.COMPLETE) return;
    const t = g.time;
    const lead = g.level.leadIn;
    if (t < 0 || t >= lead) return;
    const b = t / g.level.beatDur;
    const n = Math.max(1, Math.ceil(lead / g.level.beatDur - b));
    const phase = mod(b, 1);
    const { ctx, w, h } = this;
    const size = 30 + 12 * (1 - phase);
    ctx.save();
    ctx.globalAlpha = 0.35 + 0.4 * (1 - phase);
    ctx.fillStyle = this.colors.ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 ${size}px "Avenir Next", "Segoe UI", system-ui, sans-serif`;
    ctx.fillText(String(n), w / 2, h * 0.22);
    ctx.restore();
  }
}
