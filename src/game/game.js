// Core gameplay state machine. Renderer, audio and VFX are injected, so the
// whole loop can be driven by a fake clock in tests.

import { Conductor } from '../core/conductor.js';
import { clamp, mod } from '../core/mathx.js';
import { orbitPoint } from '../core/level.js';
import { judgeTiming, JUDGEMENT, ScoreKeeper } from '../core/timing.js';

export const STATE = Object.freeze({
  READY: 'ready',
  PLAYING: 'playing',
  PAUSED: 'paused',
  FAILED: 'failed',
  COMPLETE: 'complete',
});

const noop = () => {};
export const silentAudio = {
  start: noop,
  stop: noop,
  playHit: noop,
  playMiss: noop,
  playComplete: noop,
  setPaused: noop,
  now: null,
};
export const nullEffects = {
  onStart: noop,
  onHit: noop,
  onMiss: noop,
  onRestart: noop,
  onComplete: noop,
  update: noop,
};

export class Game {
  /**
   * @param {object} opts
   * @param {ReturnType<import('../core/level.js').createLevel>} opts.level
   * @param {{now:()=>number}} opts.clock seconds-based clock
   * @param {object} [opts.audio]
   * @param {object} [opts.effects]
   * @param {boolean} [opts.autoplay] attract mode: the demo plays itself
   */
  constructor({ level, clock, audio = silentAudio, effects = nullEffects, autoplay = false }) {
    this.level = level;
    this.audio = audio;
    this.effects = effects;
    this.autoplay = autoplay;
    this.score = new ScoreKeeper();
    this.conductor = new Conductor({ bpm: level.bpm, clock });
    this.retryDelay = 0.25;
    this.autoRetryDelay = 1.6;
    this.reset();
  }

  reset() {
    this.state = STATE.READY;
    this.index = 0; // anchor tile index
    this.score.reset();
    this.lastJudgement = null;
    this.lastHit = null;
    this.failedAtTile = -1;
    this.failedAt = 0;
    this.startedAt = 0;
    this.completedAt = 0;
    this.attempts = 0;
    this.ignoredPresses = 0;
    this.starting = false;
    this.conductor.stop();
  }

  get tiles() {
    return this.level.tiles;
  }

  get currentTile() {
    return this.tiles[Math.min(this.index, this.tiles.length - 1)];
  }

  get nextTile() {
    return this.tiles[Math.min(this.index + 1, this.tiles.length - 1)];
  }

  get isLastTile() {
    return this.index >= this.tiles.length - 1;
  }

  get time() {
    return this.conductor.time;
  }

  get progress() {
    return clamp(this.index / (this.tiles.length - 1), 0, 1);
  }

  async start() {
    if (this.starting) return;
    this.starting = true;
    // Enter PLAYING synchronously so input is never swallowed while the
    // AudioContext resumes; the song clock is anchored right after.
    this.state = STATE.PLAYING;
    this.attempts += 1;
    this.effects.onStart?.({ level: this.level });
    try {
      // AudioContext resume is async; the song clock starts on the audio clock
      // so judgement and music stay locked together.
      await this.audio.start?.();
    } catch (_) {
      /* audio is optional */
    }
    this.starting = false;
    this.conductor.start(0);
    this.startedAt = 0;
  }

  restart({ keepAttempts = true } = {}) {
    const attempts = this.attempts;
    const autoplay = this.autoplay;
    this.reset();
    this.attempts = keepAttempts ? attempts : 0;
    this.autoplay = autoplay;
    this.effects.onRestart?.({ level: this.level });
    this.start();
  }

  pause() {
    if (this.state !== STATE.PLAYING) return;
    this.conductor.pause();
    this.audio.setPaused?.(true);
    this.state = STATE.PAUSED;
  }

  resume() {
    if (this.state !== STATE.PAUSED) return;
    this.conductor.resume();
    this.audio.setPaused?.(false);
    this.state = STATE.PLAYING;
  }

  togglePause() {
    if (this.state === STATE.PAUSED) this.resume();
    else this.pause();
  }

  /** Any key / tap / click. */
  press(source = 'key') {
    switch (this.state) {
      case STATE.READY:
        this.start();
        return { type: 'start' };
      case STATE.PAUSED:
        this.resume();
        return { type: 'resume' };
      case STATE.FAILED: {
        if (this.time - this.failedAt < this.retryDelay) return { type: 'blocked' };
        this.restart();
        return { type: 'restart' };
      }
      case STATE.COMPLETE: {
        if (this.time - this.completedAt < 0.6) return { type: 'blocked' };
        this.restart();
        return { type: 'restart' };
      }
      case STATE.PLAYING:
        return this.attemptHit(source);
      default:
        return { type: 'ignored' };
    }
  }

  attemptHit(source) {
    const active = this.currentTile;
    if (active.isLast) return { type: 'ignored' };

    const target = this.nextTile;
    const t = this.time;
    const delta = t - target.time;
    const w = this.level.windows;

    // Presses well before the window are dropped without penalty, like ADOFAI.
    if (delta < -w.early) {
      this.ignoredPresses += 1;
      this.effects.onEarlyPress?.({ tile: target, delta, position: { x: target.x, y: target.y } });
      return { type: 'tooEarly', delta };
    }

    const result = judgeTiming(delta, w);

    if (result.judgement === JUDGEMENT.MISS) {
      this.fail(target, 'late');
      return { type: 'miss', delta };
    }

    return this.registerHit(result, target, source);
  }

  registerHit(result, tile, source) {
    const { points, combo } = this.score.register(result.judgement, result.accuracy);
    this.lastJudgement = result.judgement;
    this.lastHit = { ...result, points, combo, tile: tile.index, source };
    this.index += 1;
    this.audio.playHit?.({
      combo,
      judgement: result.judgement,
      tile: tile.index,
      sweep: tile.sweep,
    });
    this.effects.onHit?.({
      tile,
      judgement: result.judgement,
      delta: result.delta,
      accuracy: result.accuracy,
      combo,
      points,
      position: { x: tile.x, y: tile.y },
      index: this.index,
    });

    if (this.isLastTile) this.complete();
    return { type: 'hit', judgement: result.judgement, delta: result.delta, combo };
  }

  fail(tile = this.nextTile, reason = 'late') {
    if (this.state !== STATE.PLAYING) return;
    this.state = STATE.FAILED;
    this.failedAtTile = tile.index;
    this.failedAt = this.time;
    this.score.register(JUDGEMENT.MISS, 0);
    this.lastJudgement = JUDGEMENT.MISS;
    this.audio.playMiss?.({ tile: tile.index });
    this.effects.onMiss?.({
      tile,
      reason,
      position: { x: tile.x, y: tile.y },
      index: this.index,
    });
  }

  complete() {
    if (this.state !== STATE.PLAYING) return;
    this.state = STATE.COMPLETE;
    this.completedAt = this.time;
    this.audio.playComplete?.();
    this.effects.onComplete?.({
      score: this.score.score,
      accuracy: this.score.accuracy,
      maxCombo: this.score.maxCombo,
    });
  }

  /** Seconds until the next beat lands; negative once it is overdue. */
  get timeToNextTarget() {
    if (this.isLastTile) return 0;
    return this.nextTile.time - this.time;
  }

  /**
   * Where the two planets are right now.
   * The anchor sits on the current tile; the orbiter sweeps the arc.
   */
  planetsAt(t = this.time) {
    const tile = this.currentTile;
    const anchor = { x: tile.x, y: tile.y };

    if (tile.duration <= 0 || this.state === STATE.COMPLETE) {
      const dir = tile.startDir;
      const p = orbitPoint(tile, this.level.radius, 1);
      return { anchor, orbiter: this.isLastTile ? { x: p.x, y: p.y } : p, progress: 1 };
    }

    let progress;
    if (t < tile.time) {
      // Lead-in: preview one clean loop of the opening sweep.
      progress = mod(t - (tile.time - tile.duration), tile.duration) / tile.duration;
    } else {
      progress = clamp((t - tile.time) / tile.duration, 0, 1);
    }
    const p = orbitPoint(tile, this.level.radius, progress);
    return {
      anchor,
      orbiter: { x: p.x, y: p.y, dir: p.dir },
      progress,
      progressRaw: tile.duration > 0 ? (t - tile.time) / tile.duration : 0,
    };
  }

  /** 0..1 phase within the current beat, for pulsing visuals. */
  get beatPhase() {
    const b = this.time / this.level.beatDur;
    return mod(b, 1);
  }

  update() {
    if (this.state === STATE.PAUSED) return;

    if (this.state === STATE.FAILED && this.autoplay) {
      if (this.time - this.failedAt > this.autoRetryDelay) this.restart();
      return;
    }

    if (this.state !== STATE.PLAYING) return;

    if (this.isLastTile) {
      this.complete();
      return;
    }

    const target = this.nextTile;
    if (this.autoplay && this.time >= target.time - 0.004) {
      this.attemptHit('auto');
      return;
    }

    if (this.time > target.time + this.level.windows.late) {
      this.fail(target, 'late');
    }
  }
}
