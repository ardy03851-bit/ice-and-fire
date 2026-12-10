// Smooth follow camera. Exponential smoothing only: no shake, no rotation,
// no zoom spring — motion stays calm and continuous.

import { clamp, damp } from '../core/mathx.js';

export class Camera {
  constructor() {
    this.x = 0;
    this.y = 0;
    this.zoom = 1;
    this.targetX = 0;
    this.targetY = 0;
    this.targetZoom = 1;
    this.w = 1;
    this.h = 1;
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

  follow(p, { zoom = this.zoom } = {}) {
    this.targetX = p.x;
    this.targetY = p.y;
    this.targetZoom = zoom;
  }

  update(dt) {
    this.x = damp(this.x, this.targetX, 9, dt);
    this.y = damp(this.y, this.targetY, 9, dt);
    this.zoom = damp(this.zoom, this.targetZoom, 6, dt);
  }

  apply(ctx, w = this.w, h = this.h) {
    ctx.translate(w / 2, h / 2);
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-this.x, -this.y);
  }

  worldToScreen(p) {
    return {
      x: this.w / 2 + (p.x - this.x) * this.zoom,
      y: this.h / 2 + (p.y - this.y) * this.zoom,
    };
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
  if (h > w * 1.15) return clamp(w / 360, 1, 1.5);
  return clamp(Math.min(w, h) / 560, 0.95, 1.5);
};
