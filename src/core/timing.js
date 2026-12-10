// Judgement + scoring rules. Deliberately free of DOM/audio so it can be
// unit tested and reused by any future front-end.

export const JUDGEMENT = Object.freeze({
  PERFECT: 'perfect',
  EARLY: 'early',
  LATE: 'late',
  MISS: 'miss',
});

/**
 * Timing windows in seconds (absolute, centred on the beat).
 * `early` / `late` are the outer edges of a "good" hit.
 */
export const DEFAULT_WINDOWS = Object.freeze({
  perfect: 0.046,
  early: 0.135,
  late: 0.135,
});

/** Windows shrink a little on faster songs, never below these floors. */
export function windowsForBpm(bpm, base = DEFAULT_WINDOWS) {
  const beat = 60 / bpm;
  const scale = Math.min(1, Math.max(0.72, beat / 0.5)); // 120bpm -> 1, 200bpm -> 0.72
  return {
    perfect: Math.max(0.03, base.perfect * scale),
    early: Math.max(0.085, base.early * scale),
    late: Math.max(0.085, base.late * scale),
  };
}

/**
 * @param {number} delta seconds between input and the target beat.
 *                     Negative = pressed early, positive = pressed late.
 * @returns {{judgement:string, delta:number, abs:number, accuracy:number, reason?:string}}
 */
export function judgeTiming(delta, windows = DEFAULT_WINDOWS) {
  const abs = Math.abs(delta);
  const p = windows.perfect;
  const edge = delta < 0 ? windows.early : windows.late;

  if (abs <= p) {
    return { judgement: JUDGEMENT.PERFECT, delta, abs, accuracy: 1 };
  }
  if (abs <= edge) {
    // 0.95 just outside perfect, decaying to 0.35 at the window edge.
    const t = (abs - p) / Math.max(1e-6, edge - p);
    const accuracy = 0.95 - 0.6 * t;
    return {
      judgement: delta < 0 ? JUDGEMENT.EARLY : JUDGEMENT.LATE,
      delta,
      abs,
      accuracy,
    };
  }
  return {
    judgement: JUDGEMENT.MISS,
    delta,
    abs,
    accuracy: 0,
    reason: delta < 0 ? 'tooEarly' : 'late',
  };
}

/** @returns {number} points for a single tile at the given combo. */
export function pointsFor(accuracy, combo) {
  if (accuracy <= 0) return 0;
  const comboMult = 1 + Math.min(combo, 100) * 0.01;
  return Math.round(1000 * accuracy * comboMult);
}

export function rankFor(accuracy) {
  if (accuracy >= 0.99) return 'S+';
  if (accuracy >= 0.95) return 'S';
  if (accuracy >= 0.9) return 'A';
  if (accuracy >= 0.8) return 'B';
  if (accuracy >= 0.7) return 'C';
  return 'D';
}

/** Running tally of a run. Kept immutable-ish so tests are simple. */
export class ScoreKeeper {
  constructor() {
    this.reset();
  }

  reset() {
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.hits = 0;
    this.perfects = 0;
    this.earlies = 0;
    this.lates = 0;
    this.misses = 0;
    this.accuracySum = 0;
  }

  register(judgement, accuracy) {
    if (judgement === JUDGEMENT.MISS) {
      this.misses += 1;
      this.combo = 0;
      return { points: 0, combo: 0 };
    }
    this.hits += 1;
    this.combo += 1;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.accuracySum += accuracy;
    if (judgement === JUDGEMENT.PERFECT) this.perfects += 1;
    if (judgement === JUDGEMENT.EARLY) this.earlies += 1;
    if (judgement === JUDGEMENT.LATE) this.lates += 1;
    const points = pointsFor(accuracy, this.combo);
    this.score += points;
    return { points, combo: this.combo };
  }

  /** Mean accuracy over attempted tiles (misses count as zero). */
  get accuracy() {
    const total = this.hits + this.misses;
    return total === 0 ? 1 : this.accuracySum / total;
  }

  get judged() {
    return this.hits + this.misses;
  }
}
