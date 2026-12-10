// Browser smoke test: real DOM, real audio clock, real input events.
// Usage: node scripts/serve.mjs &  node scripts/smoke.mjs
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const base = process.env.BASE_URL || 'http://localhost:4173/';
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1024, height: 768 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

const state = () => page.evaluate(() => window.__icefire.game?.state ?? null);
const hidden = (sel) => page.evaluate((s) => document.querySelector(s).classList.contains('hidden'), sel);

await page.goto(base, { waitUntil: 'networkidle' });
await page.waitForTimeout(700);
assert.equal(await hidden('#menu'), false, 'menu is visible on load');

// Start
await page.click('#btnPlay');
await page.waitForTimeout(300);
assert.equal(await state(), 'playing', 'plays after Play');
assert.equal(
  await page.evaluate(() => document.getElementById('hud').classList.contains('live')),
  true,
  'hud becomes visible',
);
assert.equal(
  await page.evaluate(() => window.__icefire.audio.ctx?.state),
  'running',
  'AudioContext is running',
);

// Let the first beat pass without input -> fail
const wait = await page.evaluate(() => {
  const g = window.__icefire.game;
  return (g.level.tiles[1].time + g.level.windows.late - g.time + 0.8) * 1000;
});
await page.waitForTimeout(Math.max(400, wait));
assert.equal(await state(), 'failed', 'missing the beat fails the run');
assert.equal(await hidden('#fail'), false, 'fail overlay shows');

// Retry with space
await page.keyboard.press('Space');
await page.waitForTimeout(250);
assert.equal(await state(), 'playing', 'space restarts');
assert.equal(await page.evaluate(() => window.__icefire.game.index), 0, 'restart rewinds to tile 0');

// Pause / resume
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
assert.equal(await state(), 'paused', 'escape pauses');
assert.equal(await hidden('#pause'), false, 'pause overlay shows');
const frozen = await page.evaluate(() => window.__icefire.game.time);
await page.waitForTimeout(300);
assert.equal(await page.evaluate(() => window.__icefire.game.time), frozen, 'time is frozen while paused');
await page.keyboard.press('Escape');
await page.waitForTimeout(250);
assert.equal(await state(), 'playing', 'escape resumes');

// Hit a beat exactly on the audio clock
await page.evaluate(() => {
  const g = window.__icefire.game;
  window.__hitDone = null;
  const target = g.nextTile.time;
  const step = () => {
    if (g.time >= target) {
      const r = g.press('smoke');
      window.__hitDone = { delta: +(g.time - target).toFixed(4), result: r, judgement: g.lastJudgement };
    } else {
      requestAnimationFrame(step);
    }
  };
  requestAnimationFrame(step);
});
await page.waitForFunction(() => window.__hitDone !== null, null, { timeout: 10000 });
const hit = await page.evaluate(() => window.__hitDone);
assert.ok(['perfect', 'early', 'late'].includes(hit.judgement), `timed press judged: ${JSON.stringify(hit)}`);
assert.ok(
  await page.evaluate(() => window.__icefire.game.score.hits) >= 1,
  'a timed press registers a hit',
);

// Mute + quality controls
await page.keyboard.press('m');
assert.equal(await page.evaluate(() => window.__icefire.audio.muted), true, 'M mutes');
await page.keyboard.press('m');
assert.equal(await page.evaluate(() => window.__icefire.audio.muted), false, 'M unmutes');

// Back to the menu, switch level
await page.evaluate(() => window.__icefire.goMenu());
await page.waitForTimeout(300);
assert.equal(await hidden('#menu'), false, 'menu returns');
await page.click('.level-card[data-index="2"]');
await page.waitForTimeout(200);
assert.equal(
  await page.evaluate(() => document.querySelector('.level-card.active').dataset.index),
  '2',
  'level card selection updates',
);
await page.click('#btnPlay');
await page.waitForTimeout(400);
assert.equal(await page.evaluate(() => window.__icefire.game.level.id), 'solar-flare', 'third level loads');
assert.equal(await state(), 'playing');

assert.deepEqual(errors, [], `no console errors: ${errors.join(' | ')}`);
console.log('SMOKE OK');
await browser.close();
