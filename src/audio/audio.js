// Fully synthesised audio: no asset files, no network. A tiny generative band
// (kick/snare/hats/bass/arp/pad) keeps time with the level BPM, plus SFX for
// hits and misses. The AudioContext clock is the master clock for the game.

const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);

const PENTA = [0, 2, 4, 7, 9];

export class AudioEngine {
  constructor({ volume = 0.9 } = {}) {
    const AC = typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : null;
    this.supported = Boolean(AC);
    this.ctx = null;
    this.volume = volume;
    this.muted = false;
    this.started = false;
    this.paused = false;
    this.song = null;
    this._step = 0;
    this._nextStepTime = 0;
    this._timer = null;
    this._zero = 0;
    this._noise = null;
    this._musicOn = true;
  }

  // --- graph -------------------------------------------------------------
  _build() {
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = new AC({ latencyHint: 'interactive' });
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = this.volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 18;
    comp.ratio.value = 3.4;
    comp.attack.value = 0.004;
    comp.release.value = 0.22;
    master.connect(comp).connect(ctx.destination);

    // Reverb from a generated impulse response.
    const conv = ctx.createConvolver();
    conv.buffer = this._impulse(2.4, 3.2);
    const reverb = ctx.createGain();
    reverb.gain.value = 0.42;
    conv.connect(reverb).connect(master);

    const music = ctx.createGain();
    music.gain.value = 0.0001;
    music.connect(master);
    music.connect(conv);

    const drums = ctx.createGain();
    drums.gain.value = 0.9;
    drums.connect(master);
    drums.connect(conv);

    const sfx = ctx.createGain();
    sfx.gain.value = 0.85;
    sfx.connect(master);
    sfx.connect(conv);

    // Ping-pong-ish delay for arps.
    const delay = ctx.createDelay(1.0);
    delay.delayTime.value = 0.24;
    const fb = ctx.createGain();
    fb.gain.value = 0.32;
    const wet = ctx.createGain();
    wet.gain.value = 0.35;
    delay.connect(fb).connect(delay);
    delay.connect(wet).connect(master);

    this.master = master;
    this.music = music;
    this.drums = drums;
    this.sfx = sfx;
    this.delay = delay;
    this.reverb = conv;

    this._noise = this._noiseBuffer(2);
  }

  async unlock() {
    if (!this.supported) return false;
    if (!this.ctx) this._build();
    if (this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch (_) {
        /* ignore */
      }
    }
    return this.ctx.state === 'running';
  }

  _noiseBuffer(seconds) {
    const ctx = this.ctx;
    const buf = ctx.createBuffer(2, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    for (let c = 0; c < 2; c += 1) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < d.length; i += 1) d[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  _impulse(seconds, decay) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c += 1) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i += 1) {
        const t = i / len;
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay) * (i < 400 ? i / 400 : 1);
      }
    }
    return buf;
  }

  // --- clock -------------------------------------------------------------
  now() {
    if (this.ctx && this.started) return this.ctx.currentTime - this._zero;
    if (typeof performance !== 'undefined') return performance.now() / 1000;
    return Date.now() / 1000;
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master) {
      this.master.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.05);
    }
  }

  setPaused(paused) {
    if (!this.ctx) return;
    this.paused = paused;
    if (paused) this.ctx.suspend?.();
    else this.ctx.resume?.();
  }

  // --- transport ---------------------------------------------------------
  setSong(song) {
    this.song = {
      bpm: 120,
      root: 50,
      scale: [0, 2, 3, 5, 7, 8, 10],
      progression: [0, 5, 3, 4],
      ...song,
    };
  }

  async start() {
    if (!this.supported) return;
    const ok = await this.unlock();
    if (!ok) return;
    const ctx = this.ctx;
    this.stopScheduler();
    this.started = true;
    this._zero = ctx.currentTime + 0.08;
    this._step = 0;
    this._nextStepTime = this._zero;
    this.music.gain.cancelScheduledValues(ctx.currentTime);
    this.music.gain.setValueAtTime(Math.max(0.0001, this.music.gain.value), ctx.currentTime);
    this.music.gain.exponentialRampToValueAtTime(0.62, ctx.currentTime + 2.5);
    this._timer = setInterval(() => this._schedule(), 25);
    this._schedule();
  }

  stop() {
    this.stopScheduler();
    if (this.ctx && this.music) {
      this.music.gain.cancelScheduledValues(this.ctx.currentTime);
      this.music.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.12);
    }
    this.started = false;
  }

  stopScheduler() {
    if (this._timer) clearInterval(this._timer);
    this._timer = null;
  }

  // --- sequencer ---------------------------------------------------------
  _schedule() {
    if (!this.ctx || !this.started || this.paused || !this.song) return;
    const ctx = this.ctx;
    const stepDur = 60 / this.song.bpm / 4; // 16th notes
    const horizon = ctx.currentTime + 0.18;
    let guard = 0;
    while (this._nextStepTime < horizon && guard < 64) {
      this._playStep(this._step, this._nextStepTime);
      this._step += 1;
      this._nextStepTime += stepDur;
      guard += 1;
    }
  }

  _chordForBar(bar) {
    const s = this.song;
    const deg = s.progression[bar % s.progression.length] ?? 0;
    const root = s.root + s.scale[deg % s.scale.length] + 12;
    return { root, notes: [root, root + 3, root + 7, root + 10] };
  }

  _playStep(step, t) {
    const s = this.song;
    const bar = Math.floor(step / 16);
    const inBar = step % 16;
    const chord = this._chordForBar(bar);
    const groove = s.groove ?? 1;

    // Drums
    if (inBar === 0 || inBar === 8 || (inBar === 11 && bar % 2 === 1)) this._kick(t, inBar === 0 ? 1 : 0.75);
    if (inBar === 4 || inBar === 12) this._snare(t);
    if (inBar % 4 === 2) this._hat(t, false, 0.5);
    if (inBar % 2 === 1 && groove > 0) this._hat(t, false, 0.18);
    if (inBar === 14) this._hat(t, true, 0.3);

    // Bass
    if (inBar % 4 === 0) this._bass(t, chord.root - 12 + (inBar === 8 ? 0 : 0), 60 / s.bpm * 0.9);
    if (inBar === 14) this._bass(t, chord.root - 12 + 7, 60 / s.bpm * 0.45);

    // Arp (eighth notes, delayed)
    if (inBar % 2 === 0) {
      const idx = (step / 2) % 4;
      const note = chord.notes[idx] + 12;
      this._pluck(t, note, 0.22, 0.13);
    }

    // Pad every two bars
    if (inBar === 0 && bar % 2 === 0) {
      this._pad(t, chord.notes.map((n) => n - 12), (60 / s.bpm) * 8);
    }
  }

  _env(gain, t, a, d, peak = 1, peakHold = 0) {
    const g = gain.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(0.0001, t);
    g.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + a);
    if (peakHold) g.setValueAtTime(Math.max(peak, 0.0002), t + a + peakHold);
    g.exponentialRampToValueAtTime(0.0001, t + a + d);
  }

  _kick(t, vel = 1) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(44, t + 0.14);
    this._env(g, t, 0.003, 0.3, 0.9 * vel);
    o.connect(g).connect(this.drums);
    o.start(t);
    o.stop(t + 0.4);

    const click = ctx.createBufferSource();
    click.buffer = this._noise;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2500;
    const cg = ctx.createGain();
    this._env(cg, t, 0.001, 0.02, 0.12 * vel);
    click.connect(hp).connect(cg).connect(this.drums);
    click.start(t, Math.random());
    click.stop(t + 0.05);
  }

  _snare(t) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this._noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1800;
    bp.Q.value = 0.9;
    const g = ctx.createGain();
    this._env(g, t, 0.002, 0.18, 0.35);
    src.connect(bp).connect(g).connect(this.drums);
    src.start(t, Math.random());
    src.stop(t + 0.24);

    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(220, t);
    o.frequency.exponentialRampToValueAtTime(160, t + 0.08);
    const og = ctx.createGain();
    this._env(og, t, 0.002, 0.12, 0.18);
    o.connect(og).connect(this.drums);
    o.start(t);
    o.stop(t + 0.16);
  }

  _hat(t, open, vel) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this._noise;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 7800;
    const g = ctx.createGain();
    this._env(g, t, 0.001, open ? 0.22 : 0.035, 0.16 * vel);
    src.connect(hp).connect(g).connect(this.drums);
    src.start(t, Math.random());
    src.stop(t + (open ? 0.3 : 0.08));
  }

  _bass(t, midi, dur) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    o.type = 'triangle';
    o2.type = 'sine';
    o.frequency.value = midiToFreq(midi);
    o2.frequency.value = midiToFreq(midi - 12);
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(700, t);
    lp.frequency.exponentialRampToValueAtTime(220, t + dur);
    lp.Q.value = 6;
    this._env(g, t, 0.012, dur, 0.5, dur * 0.4);
    o.connect(lp);
    o2.connect(lp);
    lp.connect(g).connect(this.music);
    o.start(t);
    o2.start(t);
    o.stop(t + dur + 0.1);
    o2.stop(t + dur + 0.1);
  }

  _pluck(t, midi, dur, vel = 0.15) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    o.type = 'triangle';
    o2.type = 'sine';
    o.frequency.value = midiToFreq(midi);
    o2.frequency.value = midiToFreq(midi) * 2.005;
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(5200, t);
    lp.frequency.exponentialRampToValueAtTime(900, t + dur);
    this._env(g, t, 0.004, dur, vel);
    o.connect(lp);
    o2.connect(lp);
    lp.connect(g);
    g.connect(this.music);
    g.connect(this.delay);
    o.start(t);
    o2.start(t);
    o.stop(t + dur + 0.05);
    o2.stop(t + dur + 0.05);
  }

  _pad(t, midis, dur) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(500, t);
    lp.frequency.linearRampToValueAtTime(1600, t + dur * 0.5);
    lp.frequency.linearRampToValueAtTime(600, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.16, t + dur * 0.35);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    lp.connect(g).connect(this.music);

    for (const m of midis) {
      for (const det of [-6, 5]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = midiToFreq(m);
        o.detune.value = det;
        o.connect(lp);
        o.start(t);
        o.stop(t + dur + 0.1);
      }
    }
  }

  // --- sfx ---------------------------------------------------------------
  _blip(t, freq, dur, vel, type = 'triangle') {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(freq * 0.98, t + dur);
    this._env(g, t, 0.002, dur, vel);
    o.connect(g).connect(this.sfx);
    o.start(t);
    o.stop(t + dur + 0.02);
    return g;
  }

  playHit({ combo = 0, judgement = 'perfect' } = {}) {
    if (!this.ctx || !this.started) return;
    const t = this.ctx.currentTime + 0.001;
    const step = PENTA[combo % PENTA.length] + 12 * Math.floor((combo % 10) / 5);
    const root = (this.song?.root ?? 50) + 24 + step;
    const gain = judgement === 'perfect' ? 0.3 : 0.22;
    this._blip(t, midiToFreq(root), 0.16, gain, 'triangle');
    this._blip(t, midiToFreq(root + 12), 0.09, gain * 0.4, 'sine');

    // Transient tick.
    const src = this.ctx.createBufferSource();
    src.buffer = this._noise;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 5000;
    const g = this.ctx.createGain();
    this._env(g, t, 0.001, 0.03, 0.14);
    src.connect(hp).connect(g).connect(this.sfx);
    src.start(t, Math.random());
    src.stop(t + 0.06);
  }

  playMiss() {
    if (!this.ctx || !this.started) return;
    const t = this.ctx.currentTime + 0.001;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    const lp = this.ctx.createBiquadFilter();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(180, t);
    o.frequency.exponentialRampToValueAtTime(46, t + 0.5);
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    this._env(g, t, 0.004, 0.55, 0.35);
    o.connect(lp).connect(g).connect(this.sfx);
    o.start(t);
    o.stop(t + 0.6);

    const src = this.ctx.createBufferSource();
    src.buffer = this._noise;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 500;
    const ng = this.ctx.createGain();
    this._env(ng, t, 0.002, 0.3, 0.25);
    src.connect(bp).connect(ng).connect(this.sfx);
    src.start(t, Math.random());
    src.stop(t + 0.35);
  }

  playComplete() {
    if (!this.ctx || !this.started) return;
    const t0 = this.ctx.currentTime + 0.02;
    const root = (this.song?.root ?? 50) + 24;
    [0, 4, 7, 12, 16, 19].forEach((n, i) => {
      this._blip(t0 + i * 0.075, midiToFreq(root + n), 0.5, 0.16, 'triangle');
    });
  }
}
