import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { hasRetiredGenerationReference } from './generation-bundle-checks.mjs';
import { assertGenerationRuntime } from './generation-runtime-checks.mjs';

// Check what the deployed domain serves, including lazy-loaded studio code.
// A successful build or a secret update alone does not verify deployed code.
const environment = 'Production';
const origin = 'https://irsal.ai';
const runtimeFlag = process.argv.indexOf('--runtime-status');
const runtime =
  runtimeFlag < 0
    ? null
    : assertGenerationRuntime(
        JSON.parse(await readFile(process.argv[runtimeFlag + 1], 'utf8')),
        origin,
      );
const signal = AbortSignal.timeout(45000);
const home = await fetch(origin, { cache: 'no-store', signal });
assert.equal(home.status, 200, `${environment} homepage must load.`);
const html = await home.text();
const pending = [...html.matchAll(/(?:src|href)="([^" ]+\.js)"/g)].map(
  (match) => new URL(match[1], origin).href,
);
const visited = new Set();
const scripts = new Map();
while (pending.length && visited.size < 200) {
  const batch = [...new Set(pending.splice(0, 8))].filter(
    (url) => !visited.has(url),
  );
  await Promise.all(
    batch.map(async (url) => {
      visited.add(url);
      const response = await fetch(url, { signal });
      if (!response.ok) return;
      const code = await response.text();
      scripts.set(new URL(url).pathname, code);
      for (const match of code.matchAll(/["'`]([^"'`\s<>]+\.js)["'`]/g)) {
        const path = /^(?:assets\/|_next\/static\/chunks\/)/.test(match[1])
          ? '/' + match[1]
          : match[1];
        const next = new URL(path, url);
        if (
          next.origin === origin &&
          /^\/(?:assets\/|_next\/static\/chunks\/)/.test(next.pathname) &&
          !visited.has(next.href)
        )
          pending.push(next.href);
      }
    }),
  );
}
const studio = [...scripts].find(([path]) => /\/main-[^/]+\.js$/.test(path));
const pipeline = [...scripts].find(([path]) =>
  /\/design-pipeline-[^/]+\.js$/.test(path),
);
const application = [...scripts.values()].join('\n');
assert.ok(studio, 'The served studio bundle could not be found.');
assert.ok(pipeline, 'The served generation bundle could not be found.');
assert.ok(
  studio[1].includes('image-chat-send'),
  `${environment} is serving an older studio without the image-chat composer.`,
);
assert.doesNotMatch(
  studio[1],
  /prepared for editable text/i,
  `${environment} still serves the editable-text progress UI.`,
);
for (const [path, code] of scripts)
  assert.ok(
    !hasRetiredGenerationReference(code),
    `${environment} bundle ${path} still references the retired reconstruction pipeline.`,
  );
assert.match(
  application,
  /checking your saved poster request/,
  `${environment} is serving an older generation recovery flow.`,
);
assert.match(
  application,
  /\/api\/generate\//,
  `${environment} does not include durable generation status polling.`,
);
console.log(
  JSON.stringify({
    site: origin,
    studio: studio[0],
    pipeline: pipeline[0],
    imageChat: true,
    durableGeneration: true,
    reconstructionCalls: false,
    runtimeVerified: !!runtime,
    ...(runtime ? { generation: runtime } : {}),
    checkedAt: new Date().toISOString(),
  }),
);
