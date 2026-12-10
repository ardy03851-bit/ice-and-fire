// App shell: wires DOM, renderer, audio, input and the game state machine.

import { AudioEngine } from './audio/audio.js';
import { bindInput, createStore } from './core/input.js';
import { createLevel } from './core/level.js';
import { rankFor } from './core/timing.js';
import { LEVEL_DEFS } from './levels/levels.js';
import { Game, STATE } from './game/game.js';
import { Renderer } from './render/renderer.js';

const $ = (id) => document.getElementById(id);

const els = {
  canvas: $('stage'),
  hud: $('hud'),
  score: $('score'),
  acc: $('acc'),
  combo: $('combo'),
  comboLabel: $('comboLabel'),
  progress: $('progress'),
  judge: $('judge'),
  menu: $('menu'),
  levels: $('levels'),
  play: $('btnPlay'),
  playMeta: $('playMeta'),
  quality: $('btnQuality'),
  pause: $('pause'),
  fail: $('fail'),
  results: $('results'),
  rank: $('rank'),
  rScore: $('rScore'),
  rAcc: $('rAcc'),
  rCombo: $('rCombo'),
  rPerfect: $('rPerfect'),
  resultsTitle: $('resultsTitle'),
  resultsEyebrow: $('resultsEyebrow'),
  failInfo: $('failInfo'),
  toast: $('toast'),
  btnPause: $('btnPause'),
  btnMute: $('btnMute'),
};

const store = createStore();
const levels = LEVEL_DEFS.map(createLevel);
const audio = new AudioEngine();
const clock = { now: () => audio.now() };

const isSmallTouch =
  navigator.maxTouchPoints > 1 && Math.min(screen.width, screen.height) < 820;
const initialQuality = store.get('quality') || (isSmallTouch ? 'medium' : 'high');

const renderer = new Renderer(els.canvas, { level: levels[0], quality: initialQuality });
const vfx = renderer.vfx;

let mode = 'menu';
let selected = store.get('level', 0) % levels.length;
let game = null;
let lastFrame = performance.now();
let lastState = null;
let lastScore = -1;
let lastCombo = -1;
let toastTimer = 0;
let fpsSamples = [];
let downgraded = 0;

// --- UI helpers ----------------------------------------------------------
function show(el) {
  el?.classList.remove('hidden');
}
function hide(el) {
  el?.classList.add('hidden');
}

function toast(text, ms = 1500) {
  els.toast.textContent = text;
  els.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), ms);
}

const QUALITY_ORDER = ['low', 'medium', 'high'];
function applyQuality(q, { announce = false } = {}) {
  renderer.setQuality(q);
  renderer.makeStars();
  els.quality.textContent = `FX: ${q[0].toUpperCase()}${q.slice(1)}`;
  store.set('quality', q);
  if (announce) toast(`Visual FX: ${q}`);
}

function buildLevelCards() {
  els.levels.innerHTML = '';
  levels.forEach((level, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'level-card' + (i === selected ? ' active' : '');
    btn.dataset.ui = '';
    btn.dataset.index = String(i);
    const pips = Array.from({ length: 3 }, (_, k) => `<span class="pip${k < level.def ? '' : ''}"></span>`);
    // difficulty pips
    const diff = LEVEL_DEFS[i].difficulty || 1;
    btn.innerHTML = `
      <span class="level-num">Route 0${i + 1}</span>
      <span class="level-name">${level.name}</span>
      <span class="level-sub">${LEVEL_DEFS[i].subtitle || ''}</span>
      <span class="level-meta">
        <span class="pips">${pips.map((_, k) => `<span class="pip${k < diff ? ' on' : ''}"></span>`).join('')}</span>
        ${Math.round(level.bpm)} BPM
      </span>`;
    btn.addEventListener('click', () => {
      selected = i;
      store.set('level', i);
      buildLevelCards();
      updatePlayLabel();
      renderer.setLevel(levels[i]);
      renderer.setGame(null);
      mode = 'menu';
    });
    els.levels.appendChild(btn);
  });
}

function updatePlayLabel() {
  const l = levels[selected];
  els.playMeta.textContent = `${l.name} · ${Math.round(l.bpm)} BPM`;
}

// --- game lifecycle ------------------------------------------------------
const effects = {
  onStart: (e) => {
    vfx.onStart(e);
    lastState = null;
  },
  onHit: (e) => {
    vfx.onHit(e);
    showJudgement(e.judgement);
    if (e.combo > 0 && e.combo % 50 === 0) toast(`${e.combo} combo`);
  },
  onMiss: (e) => {
    vfx.onMiss(e);
    showJudgement('miss');
    const total = game ? game.level.tiles.length - 1 : 0;
    els.failInfo.textContent = `Reached tile ${Math.min(e.tile.index + 1, total)} of ${total} · tap or press any key to retry`;
  },
  onRestart: () => {
    vfx.reset();
    hide(els.results);
    hide(els.fail);
  },
  onComplete: (e) => {
    vfx.onComplete(e);
    showResults(e);
  },
  onEarlyPress: () => {},
};

function startLevel(i, { autoplay = false } = {}) {
  selected = i;
  store.set('level', i);
  const level = levels[i];
  audio.setSong({ bpm: level.bpm, ...level.music });
  renderer.setLevel(level);
  game = new Game({ level, clock, audio, effects, autoplay });
  renderer.setGame(game);
  mode = 'play';
  lastState = null;
  lastScore = -1;
  lastCombo = -1;
  hide(els.menu);
  hide(els.results);
  hide(els.fail);
  hide(els.pause);
  els.hud.classList.add('live');
  updatePlayLabel();
  game.start();
}

function goMenu() {
  game = null;
  mode = 'menu';
  renderer.setGame(null);
  renderer.setLevel(levels[selected]);
  audio.setPaused(false);
  audio.stop();
  vfx.reset();
  els.hud.classList.remove('live');
  hide(els.results);
  hide(els.fail);
  hide(els.pause);
  show(els.menu);
  buildLevelCards();
  updatePlayLabel();
}

// --- feedback ------------------------------------------------------------
let judgeTimer = 0;
function showJudgement(j) {
  const el = els.judge;
  const labels = { perfect: 'Perfect', early: 'Early', late: 'Late', miss: 'Miss' };
  el.textContent = labels[j] || j;
  el.className = `judge ${j}`;
  void el.offsetWidth;
  el.classList.add('pop');
  clearTimeout(judgeTimer);
  judgeTimer = setTimeout(() => el.classList.remove('pop'), 640);
}

function showResults(e) {
  const acc = e.accuracy ?? 0;
  els.rank.textContent = rankFor(acc);
  els.rScore.textContent = Math.round(e.score ?? 0).toLocaleString();
  els.rAcc.textContent = `${(acc * 100).toFixed(1)}%`;
  els.rCombo.textContent = String(e.maxCombo ?? 0);
  els.rPerfect.textContent = String(game?.score.perfects ?? 0);
  els.resultsTitle.textContent =
    acc >= 0.99 ? 'Flawless orbit' : acc >= 0.9 ? 'Route complete' : 'Run finished';
  els.resultsEyebrow.textContent = levels[selected]?.name ?? 'route complete';
  show(els.results);
  els.hud.classList.remove('live');
}

// --- per-frame UI sync ---------------------------------------------------
function syncUI() {
  if (!game) return;
  if (game.state !== lastState) {
    lastState = game.state;
    els.fail.classList.toggle('hidden', game.state !== STATE.FAILED);
    els.pause.classList.toggle('hidden', game.state !== STATE.PAUSED);
    if (game.state === STATE.PLAYING) hide(els.results);
  }

  const s = game.score;
  if (s.score !== lastScore) {
    lastScore = s.score;
    els.score.textContent = Math.round(s.score).toLocaleString();
    els.acc.textContent = `${(s.accuracy * 100).toFixed(1)}%`;
  }
  if (s.combo !== lastCombo) {
    lastCombo = s.combo;
    const on = s.combo >= 2;
    els.combo.textContent = on ? String(s.combo) : '';
    els.combo.classList.toggle('on', on);
    els.comboLabel.textContent = on ? 'combo' : '';
    els.comboLabel.classList.toggle('on', on);
  }
  els.progress.style.transform = `scaleX(${game.progress.toFixed(4)})`;
}

// --- main loop -----------------------------------------------------------
function frame(now) {
  const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;

  if (game) game.update();
  vfx.update(dt);
  renderer.render(dt, game ? game.time : now / 1000);
  syncUI();
  monitorPerf(dt);
  requestAnimationFrame(frame);
}

function monitorPerf(dt) {
  fpsSamples.push(dt);
  if (fpsSamples.length < 180) return;
  const avg = fpsSamples.reduce((a, b) => a + b, 0) / fpsSamples.length;
  fpsSamples = [];
  if (avg > 1 / 38 && downgraded < 2 && renderer.quality !== 'low') {
    downgraded += 1;
    const next = QUALITY_ORDER[Math.max(0, QUALITY_ORDER.indexOf(renderer.quality) - 1)];
    applyQuality(next);
    toast('Performance mode: lower FX');
  }
}

// --- input ---------------------------------------------------------------
bindInput({
  onPress: () => {
    audio.unlock();
    if (!game) {
      startLevel(selected);
      return;
    }
    game.press('tap');
    syncUI();
  },
  onPause: () => {
    if (!game) return;
    game.togglePause();
    syncUI();
  },
  onMute: toggleMute,
  onVolume: (d) => {
    audio.setVolume?.(d);
    toast('Volume');
  },
});

function toggleMute() {
  const next = !audio.muted;
  audio.setMuted(next);
  els.btnMute.classList.toggle('off', next);
  els.btnMute.textContent = next ? '×' : '♪';
  store.set('muted', next);
  toast(next ? 'Sound off' : 'Sound on', 900);
}

// --- buttons -------------------------------------------------------------
els.play.addEventListener('click', () => {
  audio.unlock();
  startLevel(selected);
});
els.btnPause.addEventListener('click', () => {
  game?.togglePause();
  syncUI();
});
$('btnResume').addEventListener('click', () => {
  game?.resume();
  syncUI();
});
$('btnQuit').addEventListener('click', goMenu);
els.btnMute.addEventListener('click', toggleMute);
$('btnRetry').addEventListener('click', () => {
  if (game) game.restart();
});
$('btnNext').addEventListener('click', () => {
  const next = (selected + 1) % levels.length;
  startLevel(next);
});
$('btnMenu').addEventListener('click', goMenu);
els.quality.addEventListener('click', () => {
  const i = QUALITY_ORDER.indexOf(renderer.quality);
  applyQuality(QUALITY_ORDER[(i + 1) % QUALITY_ORDER.length], { announce: true });
  downgraded = 0;
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && game && game.state === STATE.PLAYING) {
    game.pause();
    syncUI();
  }
});

window.addEventListener('orientationchange', () => {
  setTimeout(() => renderer.resize(), 250);
});

// --- boot ----------------------------------------------------------------
applyQuality(initialQuality);
buildLevelCards();
updatePlayLabel();
if (store.get('muted')) toggleMute();
audio.setMuted(Boolean(store.get('muted')));

function reveal() {
  document.body.classList.add('ready');
}
requestAnimationFrame((t) => {
  lastFrame = t;
  requestAnimationFrame(frame);
  setTimeout(reveal, 60);
});

// Expose a tiny debug handle (handy for testing in the console).
window.__icefire = {
  get game() {
    return game;
  },
  levels,
  renderer,
  audio,
  startLevel,
  goMenu,
};
