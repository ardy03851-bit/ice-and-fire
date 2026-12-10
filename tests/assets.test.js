// Static integrity checks: the site must work from a plain file server with no
// network access and no build step.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFile(join(root, p), 'utf8');
const exists = async (p) => {
  try {
    await access(join(root, p));
    return true;
  } catch {
    return false;
  }
};

test('index.html loads only local assets', async () => {
  const html = await read('index.html');
  const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(refs.length >= 3);
  for (const ref of refs) {
    assert.ok(!/^https?:\/\//.test(ref), `remote asset found: ${ref}`);
    if (ref.startsWith('#')) continue;
    assert.ok(await exists(ref.replace(/^\.\//, '')), `missing asset: ${ref}`);
  }
});

test('entry module and its imports all exist', async () => {
  const main = await read('src/main.js');
  const imports = [...main.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]);
  assert.ok(imports.length > 5);
  for (const spec of imports) {
    assert.ok(spec.startsWith('.'), `unexpected bare import: ${spec}`);
    assert.ok(await exists(join('src', spec)), `missing module: ${spec}`);
  }
});

test('the site ships no third-party runtime dependencies', async () => {
  const pkg = JSON.parse(await read('package.json'));
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.devDependencies, undefined);
  assert.equal(pkg.type, 'module');
});

test('page is configured for iOS / iPad full-screen play', async () => {
  const html = await read('index.html');
  assert.match(html, /viewport-fit=cover/);
  assert.match(html, /apple-mobile-web-app-capable/);
  assert.match(html, /user-scalable=no/);
  const css = await read('styles.css');
  assert.match(css, /safe-area-inset-top/);
  assert.match(css, /touch-action:\s*none/);
});
