import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.argv[2]
  ? pathToFileURL(resolve(process.argv[2]) + '/')
  : new URL('../dist/client/', import.meta.url);
const manifest = JSON.parse(
  await readFile(new URL('.vite/manifest.json', root), 'utf8'),
);
const results = [];
for (const [entry, limit] of [
  ['components/landing/home.tsx', 150000],
  ['components/auth/studio-access.tsx', 400000],
]) {
  const modules = new Set();
  function visit(key) {
    assert.ok(manifest[key], `Missing build entry ${key}`);
    if (modules.has(key)) return;
    modules.add(key);
    for (const dependency of manifest[key].imports ?? []) visit(dependency);
  }
  visit(entry);
  if (entry === 'components/auth/studio-access.tsx') {
    // Count the complete cold entry across both concurrent and nested loaders.
    for (const key of [
      'components/studio/main.tsx',
      'components/studio/studio-overview.tsx',
    ])
      if (manifest[key]) visit(key);
  }
  const sizes = await Promise.all(
    [...modules].map(
      async (key) =>
        gzipSync(await readFile(new URL(manifest[key].file, root))).length,
    ),
  );
  const bytes = sizes.reduce((sum, size) => sum + size, 0);
  assert.ok(
    bytes <= limit,
    `${entry} needs ${bytes} gzip bytes (budget ${limit}). Keep optional screens out of startup.`,
  );
  results.push({ entry, gzipBytes: bytes, budget: limit });
}

const directory = new URL('_next/static/css/', root);
const publicStyles = (await readdir(directory)).filter((name) =>
  /^index\..*\.css$/.test(name),
);
assert.equal(
  publicStyles.length,
  1,
  'Identify the public stylesheet before changing the CSS budget.',
);
const cssBytes = gzipSync(
  await readFile(new URL(publicStyles[0], directory)),
).length;
assert.ok(
  cssBytes <= 16000,
  `Public CSS is ${cssBytes} gzip bytes (budget 16000). Keep Studio utilities/styles lazy.`,
);
results.push({ entry: 'Public CSS', gzipBytes: cssBytes, budget: 16000 });
console.log(JSON.stringify(results, null, 2));
