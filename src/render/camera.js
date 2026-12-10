// Smooth follow camera with look-ahead and decaying screen shake.

import { clamp, damp } from '../core/mathx.js';

export class Camera {
  constructor() {
    this.x = 0;
    this.y = 0;
    this.zoom = 1;
    this.targetX = 0;
    this.targetY = 0;
    this.targetZoom = 1;
    this.rot = 0;
    this.targetRot = 0;
    this.shake = 0;
    this.shakeX = 0;
    this.shakeY = 0;
    this.w = 1;
    this.h = 1;
    this.time = 0;
  }

  resize(w, h) {
    this.w = w;
    this.h = h;
  }

  snap(p, zoom = this.zoom) {
    this.x = p.x;
    this.y = p.y;
    this.targetX = p.x;
    this.targetY = p.y;
    this.zoom = zoom;
    this.targetZoom = zoom;
  }

  follow(p, { zoom = this.zoom, lead = { x: 0, y: 0 } } = {}) {
    this.targetX = p.x + lead.x;
    this.targetY = p.y + lead.y;
    this.targetZoom = zoom;
  }

  addShake(amount) {
    this.shake = Math.min(48, this.shake + amount);
  }

  update(dt, time) {
    this.time = time;
    this.x = damp(this.x, this.targetX, 5.2, dt);
    this.y = damp(this.y, this.targetY, 5.2, dt);
    this.zoom = damp(this.zoom, this.targetZoom, 3.4, dt);
    this.rot = damp(this.rot, this.targetRot, 2.2, dt);

    this.shake = Math.max(0, this.shake - this.shake * 7.5 * dt - 6 * dt);
    const s = this.shake;
    this.shakeX = Math.sin(time * 71.3) * s + Math.sin(time * 23.7) * s * 0.5;
    this.shakeY = Math.cos(time * 63.1) * s + Math.cos(time * 31.9) * s * 0.5;
  }

  apply(ctx, w = this.w, h = this.h) {
    ctx.translate(w / 2 + this.shakeX, h / 2 + this.shakeY);
    ctx.rotate(this.rot);
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-this.x, -this.y);
  }

  worldToScreen(p) {
    const dx = (p.x - this.x) * this.zoom;
    const dy = (p.y - this.y) * this.zoom;
    return { x: this.w / 2 + dx + this.shakeX, y: this.h / 2 + dy + this.shakeY };
  }

  /** Visible world rect, with margin. */
  view(bounds = { w: this.w, h: this.h }) {
    const halfW = this.w / 2 / this.zoom + 120;
    const halfH = this.h / 2 / this.zoom + 120;
    return {
      left: this.x - halfW,
      right: this.x + halfW,
      top: this.y - halfH,
      bottom: this.y + halfH,
    };
  }
}

export const zoomForViewport = (w, h) => {
  // Portrait phones get a tighter framing so the orbit stays legible.
  if (h > w * 1.15) return clamp(w / 430, 0.9, 1.2);
  return clamp(Math.min(w, h) / 620, 0.8, 1.62);
};
