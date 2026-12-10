// Particle / light FX system. Everything is procedural and pooled-ish:
// particles are compact structs updated in place and drawn additively.

import { randRange, TAU, clamp, rgba, easeOutCubic } from '../core/mathx.js';

const MAX_PARTS = 900;

export class VFX {
  constructor({ quality = 'high' } = {}) {
    this.parts = [];
    this.rings = [];
    this.rays = [];
    this.flash = { a: 0, color: '#ffffff' };
    this.palette = { fire: '#ff6a3d', ice: '#4fe6ff' };
    this.quality = quality;
    this.time = 0;
  }

  setQuality(q) {
    this.quality = q;
  }

  setPalette(p) {
    this.palette = p;
  }

  reset() {
    this.parts.length = 0;
    this.rings.length = 0;
    this.rays.length = 0;
    this.flash.a = 0;
  }

  get density() {
    if (this.quality === 'low') return 0.35;
    if (this.quality === 'medium') return 0.7;
    return 1;
  }

  addPart(p) {
    if (this.parts.length >= MAX_PARTS) this.parts.shift();
    this.parts.push(p);
  }

  spark(x, y, color, { speed = 300, life = 0.7, size = 2, angle = null, spread = 0.5, drag = 2.2, gravity = 0, stretch = 1 } = {}) {
    const a = angle ?? randRange(0, TAU);
    const s = speed * randRange(0.55, 1.25);
    this.addPart({
      kind: 'spark',
      x,
      y,
      vx: Math.cos(a) * s,
      vy: Math.sin(a) * s,
      life,
      max: life,
      size,
      color,
      drag,
      gravity,
      stretch,
    });
  }

  dot(x, y, color, { size = 3, life = 0.7, vx = 0, vy = 0, gravity = 0, drag = 1.4 } = {}) {
    this.addPart({ kind: 'dot', x, y, vx, vy, life, max: life, size, color, drag, gravity });
  }

  shard(x, y, color, { speed = 260, life = 0.9, size = 6 } = {}) {
    const a = randRange(0, TAU);
    const s = speed * randRange(0.3, 1);
    this.addPart({
      kind: 'shard',
      x,
      y,
      vx: Math.cos(a) * s,
      vy: Math.sin(a) * s,
      life,
      max: life,
      size,
      color,
      drag: 1.2,
      gravity: 420,
      rot: randRange(0, TAU),
      vr: randRange(-8, 8),
    });
  }

  ring(x, y, color, { r0 = 6, r1 = 90, life = 0.55, width = 3 } = {}) {
    this.rings.push({ x, y, color, r0, r1, life, max: life, width });
  }

  ray(x, y, color, { life = 0.5, len = 120, width = 2, angle = randRange(0, TAU) } = {}) {
    this.rays.push({ x, y, color, life, max: life, len, width, angle });
  }

  flashScreen(color, a = 0.35) {
    this.flash.color = color;
    this.flash.a = Math.max(this.flash.a, a);
  }

  // --- event hooks (wired into Game as `effects`) -------------------------
  onHit({ position, judgement, index = 0 }) {
    const d = this.density;
    const color = index % 2 === 0 ? this.palette.fire : this.palette.ice;
    const alt = index % 2 === 0 ? this.palette.ice : this.palette.fire;
    const perfect = judgement === 'perfect';
    const n = Math.round((perfect ? 26 : 12) * d);

    this.ring(position.x, position.y, alt, {
      r0: 8,
      r1: perfect ? 118 : 76,
      life: perfect ? 0.62 : 0.42,
      width: perfect ? 3.5 : 2,
    });
    if (perfect) {
      this.ring(position.x, position.y, color, { r0: 2, r1: 62, life: 0.34, width: 6 });
      for (let i = 0; i < Math.round(7 * d); i += 1) {
        this.ray(position.x, position.y, color, {
          len: randRange(70, 150),
          life: randRange(0.28, 0.5),
          width: randRange(1, 2.6),
        });
      }
    }
    for (let i = 0; i < n; i += 1) {
      this.spark(position.x, position.y, i % 3 === 0 ? alt : color, {
        speed: perfect ? 430 : 280,
        life: randRange(0.35, 0.95),
        size: randRange(1.2, 3.1),
        drag: 2.4,
        stretch: 1.4,
      });
    }
    for (let i = 0; i < Math.round(6 * d); i += 1) {
      this.dot(position.x, position.y, color, {
        size: randRange(1.5, 3.5),
        life: randRange(0.6, 1.6),
        vx: randRange(-30, 30),
        vy: randRange(-70, -10),
        gravity: -20,
        drag: 0.6,
      });
    }
  }

  onMiss({ position }) {
    const c = '#ff3b5c';
    this.flashScreen('#ff2d55', 0.34);
    this.ring(position.x, position.y, c, { r0: 10, r1: 240, life: 0.8, width: 5 });
    for (let i = 0; i < Math.round(26 * this.density); i += 1) {
      this.shard(position.x, position.y, i % 4 ? c : '#ffb3c0', {
        speed: 520,
        life: randRange(0.6, 1.3),
        size: randRange(4, 11),
      });
    }
    for (let i = 0; i < Math.round(14 * this.density); i += 1) {
      this.spark(position.x, position.y, c, { speed: 620, life: 0.5, size: 2 });
    }
  }

  onStart({ level }) {
    const p = level?.tiles?.[0] || { x: 0, y: 0 };
    this.ring(p.x, p.y, this.palette.ice, { r0: 4, r1: 200, life: 0.9, width: 2 });
    for (let i = 0; i < 18; i += 1) {
      this.spark(p.x, p.y, i % 2 ? this.palette.fire : this.palette.ice, {
        speed: 260,
        life: randRange(0.5, 1.1),
      });
    }
  }

  onRestart() {
    this.reset();
  }

  onComplete() {
    this.flashScreen('#ffffff', 0.18);
  }

  ember(x, y, color, { size = 2, life = 1.1 } = {}) {
    this.dot(x, y, color, {
      size,
      life,
      vx: randRange(-18, 18),
      vy: randRange(-46, -12),
      drag: 0.5,
      gravity: -12,
    });
  }

  // --- sim / draw --------------------------------------------------------
  update(dt) {
    const d = clamp(dt, 0, 0.05);
    this.time += d;

    const parts = this.parts;
    let w = 0;
    for (let i = 0; i < parts.length; i += 1) {
      const p = parts[i];
      p.life -= d;
      if (p.life <= 0) continue;
      const dragF = Math.max(0, 1 - p.drag * d);
      p.vx *= dragF;
      p.vy = p.vy * dragF + (p.gravity || 0) * d;
      p.x += p.vx * d;
      p.y += p.vy * d;
      if (p.vr) p.rot += p.vr * d;
      parts[w++] = p;
    }
    parts.length = w;

    for (let i = this.rings.length - 1; i >= 0; i -= 1) {
      this.rings[i].life -= d;
      if (this.rings[i].life <= 0) this.rings.splice(i, 1);
    }
    for (let i = this.rays.length - 1; i >= 0; i -= 1) {
      this.rays[i].life -= d;
      if (this.rays[i].life <= 0) this.rays.splice(i, 1);
    }
    this.flash.a = Math.max(0, this.flash.a - d * 2.4);
  }

  /** World-space pass; call inside the camera transform. */
  draw(ctx) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    for (const r of this.rays) {
      const t = 1 - r.life / r.max;
      const a = (1 - t) * 0.55;
      ctx.globalAlpha = a;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = r.width;
      const l = r.len * easeOutCubic(t * 1.6);
      const cx = r.x + Math.cos(r.angle) * l * 0.5;
      const cy = r.y + Math.sin(r.angle) * l * 0.5;
      ctx.beginPath();
      ctx.moveTo(cx - Math.cos(r.angle) * l * 0.5, cy - Math.sin(r.angle) * l * 0.5);
      ctx.lineTo(cx + Math.cos(r.angle) * l * 0.5, cy + Math.sin(r.angle) * l * 0.5);
      ctx.stroke();
    }

    for (const r of this.rings) {
      const t = 1 - r.life / r.max;
      const rad = r.r0 + (r.r1 - r.r0) * easeOutCubic(t);
      ctx.globalAlpha = (1 - t) * 0.9;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = r.width * (1 - t * 0.7);
      ctx.beginPath();
      ctx.arc(r.x, r.y, Math.max(0.1, rad), 0, TAU);
      ctx.stroke();
    }

    for (const p of this.parts) {
      const t = p.life / p.max;
      ctx.globalAlpha = Math.min(1, t * 1.4);
      if (p.kind === 'spark') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.size;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.022 * p.stretch, p.y - p.vy * 0.022 * p.stretch);
        ctx.stroke();
      } else if (p.kind === 'shard') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size * 0.5, -p.size * 0.18, p.size, p.size * 0.36);
        ctx.restore();
      } else {
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size * 3);
        g.addColorStop(0, rgba('#ffffff', 0.9));
        g.addColorStop(0.35, p.color);
        g.addColorStop(1, rgba(p.color, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 3, 0, TAU);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  /** Screen-space flash / vignette. Call after the world transform is reset. */
  drawScreen(ctx, w, h) {
    if (this.flash.a > 0.002) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = this.flash.a * 0.5;
      ctx.fillStyle = this.flash.color;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
  }
}
