// Song clock. Wraps a pluggable time source so the whole simulation can run
// against a fake clock in tests, or the WebAudio clock in the browser.

export class Conductor {
  constructor({ bpm, clock, offset = 0 }) {
    if (!clock || typeof clock.now !== 'function') throw new Error('Conductor needs a clock');
    this.bpm = bpm;
    this.clock = clock;
    this.offset = offset; // seconds of silence before song time 0
    this._anchorClock = 0;
    this._anchorSong = 0;
    this.running = false;
    this.paused = false;
    this._pausedAt = 0;
  }

  get beatDur() {
    return 60 / this.bpm;
  }

  start(songTime = 0) {
    this._anchorClock = this.clock.now();
    this._anchorSong = songTime;
    this.running = true;
    this.paused = false;
    return this;
  }

  stop() {
    this.running = false;
    this.paused = false;
    return this;
  }

  pause() {
    if (!this.running || this.paused) return;
    this._pausedAt = this.time;
    this.paused = true;
    return this;
  }

  resume() {
    if (!this.running || !this.paused) return;
    this._anchorClock = this.clock.now();
    this._anchorSong = this._pausedAt;
    this.paused = false;
    return this;
  }

  /** Song time in seconds (negative during the lead-in countdown if offset > 0). */
  get time() {
    if (!this.running) return this._anchorSong;
    if (this.paused) return this._pausedAt;
    return this._anchorSong + (this.clock.now() - this._anchorClock);
  }

  get beat() {
    return this.time / this.beatDur;
  }

  /** Musical time for a song-second timestamp. */
  beatAt(seconds) {
    return (seconds - this.offset) / this.beatDur;
  }

  timeAtBeat(beat) {
    return this.offset + beat * this.beatDur;
  }

  /** Distance in seconds from `window` seconds to the next whole beat. */
  timeToNextBeat(from = this.time, subdivision = 1) {
    const span = this.beatDur / subdivision;
    const phase = ((from - this.offset) % span + span) % span;
    return span - phase;
  }
}

/** Fake clock for tests / deterministic replays. */
export class ManualClock {
  constructor(t = 0) {
    this.t = t;
  }
  now() {
    return this.t;
  }
  advance(dt) {
    this.t += dt;
    return this;
  }
}

/** Browser clock backed by performance.now(). */
export const performanceClock = {
  now: () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000,
};
