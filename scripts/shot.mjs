import { chromium } from 'playwright';

const base = 'http://localhost:4173/';
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const errors = [];
const only = process.argv[2] || 'all';

async function run(name, viewport, fn) {
  if (only !== 'all' && only !== name) return;
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.on('console', (m) => m.type() === 'error' && errors.push(`${name}: ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`${name}: PAGEERROR ${e.message}`));
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  await fn(page);
  await ctx.close();
}

const play = async (page, ms) => {
  await page.click('#btnPlay');
  await page.evaluate(() => { window.__icefire.game.autoplay = true; });
  await page.waitForTimeout(ms);
  await page.evaluate(() => {
    const a = window.__icefire.audio;
    const t = window.__icefire.game.time;
    a.now = () => t; // freeze the song clock so the frame holds still
  });
  await page.waitForTimeout(200);
};

await run('menu', { width: 1440, height: 900 }, async (page) => {
  await page.screenshot({ path: '/tmp/s-menu.png' });
});

await run('play', { width: 1440, height: 900 }, async (page) => {
  await play(page, 4200);
  await page.screenshot({ path: '/tmp/s-play.png' });
});

await run('ipad', { width: 1024, height: 768 }, async (page) => {
  await page.screenshot({ path: '/tmp/s-ipad-menu.png' });
  await play(page, 5200);
  await page.screenshot({ path: '/tmp/s-ipad-play.png' });
});

await run('phone', { width: 390, height: 844 }, async (page) => {
  await page.screenshot({ path: '/tmp/s-phone-menu.png' });
  await play(page, 5200);
  await page.screenshot({ path: '/tmp/s-phone-play.png' });
});

await run('results', { width: 1024, height: 768 }, async (page) => {
  await page.click('#btnPlay');
  await page.evaluate(() => { window.__icefire.game.autoplay = true; });
  await page.waitForTimeout(1000);
  // fast-forward the simulation deterministically instead of stalling frames
  await page.evaluate(async () => {
    const g = window.__icefire.game;
    for (let i = 0; i < 4000 && g.state === 'playing'; i++) {
      g.update();
      await new Promise((r) => setTimeout(r, 4));
    }
  });
  await page.waitForTimeout(600);
  await page.screenshot({ path: '/tmp/s-results.png' });
  const s = await page.evaluate(() => ({ state: window.__icefire.game.state, idx: window.__icefire.game.index, n: window.__icefire.game.level.tiles.length }));
  console.log('end state', JSON.stringify(s));
});

console.log('ERRORS:', errors.length ? errors.join('\n') : 'none');
await browser.close();
