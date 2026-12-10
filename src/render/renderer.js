// Canvas renderer. Reads game state each frame (never mutates it) and draws:
// backdrop + starfield, path, orbit arc, planets with trails, particles,
// bloom and screen flash.

import { Camera, zoomForViewport } from './camera.js';
import { VFX } from './vfx.js';
import { TAU, clamp, mod, mulberry32, rgba } from '../core/mathx.js';
import { orbitPoint } from '../core/level.js';
import { STATE } from '../game/game.js';

const TILE = 26;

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
    this.bokeh = [];
    this.trail = [];
    this.ambientT = 0;
    this.time = 0;
    this.lastHitFlash = 0;
    this.rng = mulberry32(0x9e3779b9);
    this.bloomCanvas = document.createElement('canvas');
    this.bloomCtx = this.bloomCanvas.getContext('2d');
    // Safari < 16.4 has no ctx.filter; skip bloom rather than draw a hard overlay.
    this.supportsFilter = typeof this.ctx.filter === 'string';
    this.bgGrad = null;
    this.vignette = null;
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
    this.bokehSprite = this.makeBokehSprite();
    this.trail.length = 0;
    const t = level.tiles[Math.min(2, level.tiles.length - 1)];
    this.camera.snap({ x: t.x, y: t.y });
    this.makeStars();
  }

  setGame(game) {
    this.game = game;
  }

  makeStars() {
    const rng = mulberry32(1337);
    const n = this.quality === 'low' ? 45 : this.quality === 'medium' ? 75 : 120;
    this.stars = Array.from({ length: n }, () => ({
      x: rng(),
      y: rng(),
      r: 0.4 + rng() * 1.6,
      a: 0.15 + rng() * 0.55,
      tw: 0.5 + rng() * 2.2,
      ph: rng() * TAU,
      depth: 0.2 + rng() * 0.8,
    }));
    this.bokeh = Array.from({ length: 5 }, () => ({
      x: rng(),
      y: rng(),
      r: 0.08 + rng() * 0.18,
      a: 0.02 + rng() * 0.05,
      sp: 0.005 + rng() * 0.02,
      ph: rng() * TAU,
    }));
  }

  makeBokehSprite() {
    const size = 128;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const g2 = c.getContext('2d');
    const grd = g2.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grd.addColorStop(0, rgba(this.level.palette.ice, 0.5));
    grd.addColorStop(0.55, rgba(this.level.palette.ice, 0.12));
    grd.addColorStop(1, rgba(this.level.palette.ice, 0));
    g2.fillStyle = grd;
    g2.fillRect(0, 0, size, size);
    return c;
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, this.quality === 'low' ? 1.5 : 2.5);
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
    this.bloomCanvas.width = Math.max(1, Math.round(this.canvas.width * 0.28));
    this.bloomCanvas.height = Math.max(1, Math.round(this.canvas.height * 0.28));
    this.buildGradients();
  }

  buildGradients() {
    const { ctx, w, h } = this;
    const p = this.level.palette;
    const g = ctx.createLinearGradient(0, 0, w * 0.3, h);
    g.addColorStop(0, p.bg1);
    g.addColorStop(0.45, p.bg0);
    g.addColorStop(1, '#020207');
    this.bgGrad = g;

    const v = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.18, w / 2, h / 2, Math.max(w, h) * 0.78);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(0.65, 'rgba(0,0,0,0.35)');
    v.addColorStop(1, 'rgba(0,0,0,0.88)');
    this.vignette = v;
  }

  get zoom() {
    return zoomForViewport(this.w, this.h) * (this.quality === 'low' ? 1.02 : 1);
  }

  // --- main entry --------------------------------------------------------
  render(dt, time) {
    this.resize();
    this.time = time;
    const { ctx, w, h, dpr } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    if (this.game) this.updatePlay(dt, time);
    else this.updateAmbient(dt, time);

    this.drawBackdrop(time);

    ctx.save();
    this.camera.apply(ctx, w, h);
    this.drawPath(time);
    this.drawOrbitGuide(time);
    this.drawPlanets(time);
    this.vfx.draw(ctx);
    ctx.restore();

    this.vfx.drawScreen(ctx, w, h);
    this.drawCountIn(time);
    this.drawBloom();
    this.drawVignette();
  }

  updatePlay(dt, time) {
    const g = this.game;
    const planets = g.planetsAt(time);
    const mid = {
      x: (planets.anchor.x + planets.orbiter.x) / 2,
      y: (planets.anchor.y + planets.orbiter.y) / 2,
    };
    const zoom = this.zoom * (g.state === STATE.FAILED ? 1.06 : 1);
    const lead = this.reducedMotion
      ? { x: 0, y: 0 }
      : { x: (planets.orbiter.x - planets.anchor.x) * 0.18, y: (planets.orbiter.y - planets.anchor.y) * 0.18 };
    this.camera.follow(mid, { zoom, lead });
    this.camera.update(dt, time);

    this.trail.push({ x: planets.orbiter.x, y: planets.orbiter.y });
    this.trimTrail(this.trail);

    // Embers streaming off the moving planet.
    if (Math.random() < (this.quality === 'low' ? 0.3 : 0.8)) {
      const c = g.index % 2 === 0 ? this.level.palette.ice : this.level.palette.fire;
      this.vfx.ember(planets.orbiter.x, planets.orbiter.y, c, { size: 1.4, life: 0.8 });
    }
  }

  updateAmbient(dt, time) {
    const tiles = this.level.tiles;
    const per = 2.0;
    const cycle = time / per;
    const idx = Math.floor(cycle) % Math.max(1, tiles.length - 1);
    const tile = tiles[idx];
    const frac = mod(cycle, 1);
    const orb = orbitPoint(tile, this.level.radius, frac);
    const anchor = { x: tile.x, y: tile.y };
    const mid = { x: (anchor.x + orb.x) / 2, y: (anchor.y + orb.y) / 2 };
    this.camera.follow(mid, { zoom: this.zoom * 1.02, lead: { x: 0, y: 0 } });
    this.camera.update(dt, time);
    this.ambientPlanets = { anchor, orbiter: orb, index: idx, frac };

    this.trail.push({ x: orb.x, y: orb.y });
    this.trimTrail(this.trail);
    if (Math.random() < 0.5) {
      this.vfx.ember(orb.x, orb.y, idx % 2 === 0 ? this.level.palette.ice : this.level.palette.fire, {
        size: 1.3,
      });
    }
  }

  trimTrail(a) {
    const max = this.quality === 'low' ? 8 : 18;
    if (a.length > max) a.splice(0, a.length - max);
  }

  // --- backdrop ----------------------------------------------------------
  drawBackdrop(time) {
    const { ctx, w, h, level } = this;
    ctx.fillStyle = this.bgGrad || level.palette.bg0;
    ctx.fillRect(0, 0, w, h);

    const beat = time / level.beatDur;
    const phase = mod(beat, 1);
    const pulse = Math.pow(1 - phase, 3);

    // Soft moving light pool behind the action.
    const cx = w / 2 + Math.sin(time * 0.13) * w * 0.06;
    const cy = h / 2 + Math.cos(time * 0.11) * h * 0.06;
    const r = Math.max(w, h) * (0.55 + pulse * 0.04);
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, rgba(level.palette.path, 0.16 + pulse * 0.08));
    g.addColorStop(0.55, rgba(level.palette.bg1, 0.12));
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Stars (screen space, parallax by camera).
    const px = -this.camera.x * 0.06;
    const py = -this.camera.y * 0.06;
    ctx.save();
    for (const s of this.stars) {
      const x = mod(s.x * w + px * s.depth, w);
      const y = mod(s.y * h + py * s.depth, h);
      const tw = 0.65 + 0.35 * Math.sin(time * s.tw + s.ph);
      ctx.globalAlpha = s.a * tw * (0.6 + pulse * 0.5);
      ctx.fillStyle = '#dfe6ff';
      ctx.beginPath();
      ctx.arc(x, y, s.r, 0, TAU);
      ctx.fill();
    }
    ctx.restore();

    // Bokeh fog (pre-rendered sprite: cheap fill-rate, no per-frame gradients).
    if (this.bokehSprite) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const b of this.bokeh) {
        const x = mod(b.x * w + Math.sin(time * b.sp * 6 + b.ph) * 60, w);
        const y = mod(b.y * h + Math.cos(time * b.sp * 4 + b.ph) * 40, h);
        const rad = b.r * Math.min(w, h) * 2;
        ctx.globalAlpha = b.a * 1.6;
        ctx.drawImage(this.bokehSprite, x - rad, y - rad, rad * 2, rad * 2);
      }
      ctx.restore();
    }

  }

  drawVignette() {
    if (!this.vignette) return;
    const { ctx, w, h } = this;
    ctx.fillStyle = this.vignette;
    ctx.fillRect(0, 0, w, h);
  }

  // --- path --------------------------------------------------------------
  drawPath(time) {
    const { ctx, level, game } = this;
    const tiles = level.tiles;
    const view = this.camera.view();
    const p = level.palette;
    const active = game ? game.index : this.ambientPlanets?.index ?? 0;

    // Connectors first.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < tiles.length - 1; i += 1) {
      const a = tiles[i];
      const b = tiles[i + 1];
      if (a.x < view.left && b.x < view.left) continue;
      if (a.x > view.right && b.x > view.right) continue;
      if (a.y < view.top && b.y < view.top) continue;
      if (a.y > view.bottom && b.y > view.bottom) continue;
      const passed = i < active;
      const near = Math.abs(i - active) <= 2;
      ctx.globalAlpha = passed ? 0.1 : near ? 0.55 : 0.22;
      ctx.strokeStyle = passed ? '#6b6b8a' : p.path;
      ctx.lineWidth = passed ? 2 : 4;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();

      if (near && !passed) {
        ctx.globalAlpha = 0.35;
        ctx.strokeStyle = p.ice;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    }
    ctx.restore();

    // Tiles.
    for (let i = 0; i < tiles.length; i += 1) {
      const t = tiles[i];
      if (i < active - 10) continue;
      if (t.x < view.left || t.x > view.right || t.y < view.top || t.y > view.bottom) continue;
      const passed = i < active;
      const isActive = i === active;
      const isNext = i === active + 1;
      const rot = (t.startDir + t.endDir) / 2;
      const size = TILE * (isActive ? 1.18 : isNext ? 1.06 : 1);
      const alpha = passed ? 0.11 : isActive ? 1 : isNext ? 0.95 : 0.55;
      const color = isActive ? p.fire : isNext ? p.ice : p.path;

      ctx.save();
      ctx.translate(t.x, t.y);
      ctx.rotate((rot * Math.PI) / 180);
      ctx.globalAlpha = alpha;

      if (isActive || isNext) {
        ctx.globalCompositeOperation = 'lighter';
        const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, size * 2.6);
        glow.addColorStop(0, rgba(color, isActive ? 0.5 : 0.3));
        glow.addColorStop(0.5, rgba(color, 0.12));
        glow.addColorStop(1, rgba(color, 0));
        ctx.fillStyle = glow;
        ctx.fillRect(-size * 2.6, -size * 2.6, size * 5.2, size * 5.2);
        ctx.globalCompositeOperation = 'source-over';
      }

      roundRectPath(ctx, -size / 2, -size / 2, size, size, 6);
      ctx.fillStyle = isActive ? rgba('#1a0d10', 0.92) : 'rgba(8,8,16,0.82)';
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = isActive ? 2.6 : 1.6;
      ctx.stroke();

      // Inner facet.
      ctx.globalAlpha = alpha * 0.55;
      roundRectPath(ctx, -size * 0.22, -size * 0.22, size * 0.44, size * 0.44, 3);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.restore();
    }

    // Landing marker on the next tile: a ring that closes in on the beat.
    if (game && game.state === STATE.PLAYING && !game.isLastTile) {
      const next = game.nextTile;
      const dt = next.time - game.time;
      const win = game.level.windows;
      const k = clamp(1 - dt / Math.max(0.001, next.duration || 0.5), 0, 1);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.55;
      ctx.strokeStyle = p.ice;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(next.x, next.y, TILE * 1.05 + 26 * (1 - k), 0, TAU);
      ctx.stroke();

      if (Math.abs(dt) < win.late + 0.2) {
        ctx.globalAlpha = 0.85;
        ctx.strokeStyle = '#ffe6a6';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(next.x, next.y, TILE * 0.9, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(game.beatPhase, 0, 1));
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  drawOrbitGuide(time) {
    const { ctx, level, game } = this;
    const tile = game ? game.currentTile : level.tiles[this.ambientPlanets?.index ?? 0];
    if (!tile || !tile.duration) return;
    const p = level.palette;
    const R = level.radius;
    const progress = clamp(
      game ? game.planetsAt(time).progress : this.ambientPlanets?.frac ?? 0,
      0,
      1,
    );
    const a0 = (tile.startDir * Math.PI) / 180;
    const a1 = ((tile.startDir + tile.sweep) * Math.PI) / 180;
    const aNow = a0 + ((a1 - a0) * progress);
    const ccw = a1 < a0;

    ctx.save();
    ctx.lineCap = 'round';

    // Remaining arc: thin dashed guide.
    ctx.globalAlpha = 0.2;
    ctx.strokeStyle = '#cfd6ff';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([5, 13]);
    ctx.beginPath();
    ctx.arc(tile.x, tile.y, R, aNow, a1, ccw);
    ctx.stroke();
    ctx.setLineDash([]);

    // Travelled arc: bright energy ribbon.
    if (Math.abs(aNow - a0) > 0.004) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.3;
      ctx.strokeStyle = p.fire;
      ctx.lineWidth = TILE * 0.5;
      ctx.beginPath();
      ctx.arc(tile.x, tile.y, R, a0, aNow, ccw);
      ctx.stroke();

      ctx.globalAlpha = 0.7;
      ctx.lineWidth = TILE * 0.1;
      ctx.strokeStyle = p.ice;
      ctx.beginPath();
      ctx.arc(tile.x, tile.y, R, a0, aNow, ccw);
      ctx.stroke();
    }
    ctx.restore();
  }

  // --- planets -----------------------------------------------------------
  drawPlanets(time) {
    const { ctx, level, game } = this;
    let anchor;
    let orbiter;
    let activeIndex;
    if (game) {
      const st = game.planetsAt(time);
      anchor = st.anchor;
      orbiter = st.orbiter;
      activeIndex = game.index;
    } else if (this.ambientPlanets) {
      anchor = this.ambientPlanets.anchor;
      orbiter = this.ambientPlanets.orbiter;
      activeIndex = this.ambientPlanets.index;
    } else return;

    const p = level.palette;
    const fireIsAnchor = activeIndex % 2 === 0;
    const anchorColor = fireIsAnchor ? p.fire : p.ice;
    const anchorHot = fireIsAnchor ? p.fireHot : p.iceHot;
    const orbColor = fireIsAnchor ? p.ice : p.fire;
    const orbHot = fireIsAnchor ? p.iceHot : p.fireHot;

    this.drawTrail(ctx, this.trail, orbColor);

    const beat = time / level.beatDur;
    const pulse = 1 + 0.1 * Math.pow(1 - mod(beat, 1), 4);
    const failing = game && game.state === STATE.FAILED;
    const shakeT = failing ? Math.sin(time * 60) * 1.5 : 0;

    this.drawPlanet(ctx, anchor.x + shakeT, anchor.y, TILE * 0.68 * pulse, anchorColor, anchorHot, time, 1);
    this.drawPlanet(ctx, orbiter.x, orbiter.y, TILE * 0.56, orbColor, orbHot, time, 0.9);
  }

  drawTrail(ctx, trail, color) {
    if (trail.length < 2) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    const n = trail.length;
    for (let i = 1; i < n; i += 1) {
      const t = i / n;
      ctx.globalAlpha = t * t * t * 0.26;
      ctx.strokeStyle = color;
      ctx.lineWidth = 0.8 + t * 5;
      ctx.beginPath();
      ctx.moveTo(trail[i - 1].x, trail[i - 1].y);
      ctx.lineTo(trail[i].x, trail[i].y);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawPlanet(ctx, x, y, r, color, hot, time, intensity = 1) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Outer bloom.
    const halo = ctx.createRadialGradient(x, y, 0, x, y, r * 5.2);
    halo.addColorStop(0, rgba(color, 0.55 * intensity));
    halo.addColorStop(0.32, rgba(color, 0.22 * intensity));
    halo.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(x, y, r * 5.2, 0, TAU);
    ctx.fill();

    // Corona spikes.
    const spikes = 7;
    ctx.globalAlpha = 0.14 * intensity;
    ctx.strokeStyle = color;
    for (let i = 0; i < spikes; i += 1) {
      const a = (i / spikes) * TAU + time * 0.35;
      const len = r * (1.8 + 0.7 * Math.sin(time * 3 + i * 1.7));
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8);
      ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
      ctx.stroke();
    }

    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    const body = ctx.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.15, x, y, r);
    body.addColorStop(0, '#ffffff');
    body.addColorStop(0.35, hot);
    body.addColorStop(0.78, color);
    body.addColorStop(1, rgba(color, 0.55));
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();

    ctx.strokeStyle = rgba(hot, 0.75);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.98, 0, TAU);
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
    const size = 44 + 34 * (1 - phase);
    ctx.save();
    ctx.globalAlpha = 0.42 + 0.45 * (1 - phase);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${size}px "Avenir Next", "Segoe UI", system-ui, sans-serif`;
    ctx.shadowColor = 'rgba(120, 220, 255, 0.65)';
    ctx.shadowBlur = 28;
    ctx.fillText(String(n), w / 2, h * 0.26);
    ctx.shadowBlur = 0;
    ctx.globalAlpha *= 0.6;
    ctx.font = '600 10px "Avenir Next", "Segoe UI", system-ui, sans-serif';
    ctx.letterSpacing = '4px';
    ctx.fillText('GET READY', w / 2, h * 0.26 + size * 0.95);
    ctx.restore();
  }

  // --- post --------------------------------------------------------------
  drawBloom() {
    // Bloom is the premium tier only: a full-frame blur every frame is the
    // single most expensive thing here, and tablets hit their fill rate fast.
    if (this.quality !== 'high' || !this.supportsFilter) return;
    const { ctx, canvas, bloomCanvas, bloomCtx } = this;
    bloomCtx.setTransform(1, 0, 0, 1, 0, 0);
    bloomCtx.clearRect(0, 0, bloomCanvas.width, bloomCanvas.height);
    bloomCtx.filter = 'blur(7px)';
    bloomCtx.drawImage(canvas, 0, 0, bloomCanvas.width, bloomCanvas.height);
    bloomCtx.filter = 'none';

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.38;
    ctx.drawImage(bloomCanvas, 0, 0, canvas.width, canvas.height);
    ctx.restore();
  }
}
