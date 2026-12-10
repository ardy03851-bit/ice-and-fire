// Zero-dependency static build: copies the runtime files into dist/.
import { cp, mkdir, rm, stat } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist');
const FILES = ['index.html', 'styles.css', 'favicon.svg', 'src'];

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

for (const f of FILES) {
  const from = join(root, f);
  await stat(from);
  await cp(from, join(out, f), { recursive: true });
}

console.log(`Built ${FILES.length} entries into dist/`);
