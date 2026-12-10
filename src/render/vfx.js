// Minimal feedback layer: one thin ring on a hit, one on a miss, and a very
// faint red wash on failure. Nothing else — the path and planets carry the
// visuals.

import { clamp, rgba } from '../core/mathx.js';

export class VFX {
  constructor({ quality = 'high' } = {}) {
    this.rings = [];
    this.flash = 0;
    this.palette = { fire: '#ff5a3c', ice: '#3f8cff' };
    this.quality = quality;
  }

  setQuality(q) {
    this.quality = q;
  }

  setPalette(p) {
    this.palette = p;
  }

  reset() {
    this.rings.length = 0;
    this.flash = 0;
  }

  onStart() {
    this.reset();
  }

  ring(x, y, color, { r0 = 14, r1 = 30, life = 0.3 } = {}) {
    if (this.rings.length > 8) this.rings.shift();
    this.rings.push({ x, y, color, r0, r1, life, max: life });
  }

  onHit(e) {
    const p = e.position || { x: 0, y: 0 };
    const color = e.judgement === 'perfect' ? '#fff0bf' : this.palette.ice;
    this.ring(p.x, p.y, color, { life: 0.26 });
  }

  onMiss(e) {
    const p = e.position || { x: 0, y: 0 };
    this.ring(p.x, p.y, '#ff5468', { r0: 16, r1: 38, life: 0.4 });
    this.flash = 0.16;
  }

  onRestart() {
    this.reset();
  }

  onComplete() {
    this.flash = 0;
  }

  update(dt) {
    for (let i = this.rings.length - 1; i >= 0; i -= 1) {
      this.rings[i].life -= dt;
      if (this.rings[i].life <= 0) this.rings.splice(i, 1);
    }
    this.flash = Math.max(0, this.flash - dt * 1.4);
  }

  draw(ctx) {
    if (!this.rings.length) return;
    ctx.save();
    for (const r of this.rings) {
      const k = 1 - clamp(r.life / r.max, 0, 1);
      ctx.globalAlpha = (1 - k) * 0.6;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 2 * (1 - k) + 0.6;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r0 + (r.r1 - r.r0) * k, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawScreen(ctx, w, h) {
    if (this.flash <= 0) return;
    ctx.save();
    ctx.globalAlpha = this.flash * 0.22;
    ctx.fillStyle = rgba('#ff3a4e', 1);
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
}
