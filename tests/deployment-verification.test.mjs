import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import ts from 'typescript';
import { hasRetiredGenerationReference } from '../scripts/generation-bundle-checks.mjs';
import { assertGenerationRuntime } from '../scripts/generation-runtime-checks.mjs';
import { POSTER_PROMPT_VERSION } from '../lib/poster-prompt.ts';

const generationVars = {
  IMAGE_PROVIDER: 'runware',
  RUNWARE_IMAGE_MODEL: 'openai:gpt-image@2.5-sunburst',
  RUNWARE_IMAGE_EDIT_MODEL: 'openai:gpt-image@2.5-sunburst',
  POSTER_PROMPT_MODEL: 'gpt-6-astra',
  POSTER_PROMPT_SERVICE_TIER: 'fast',
  OPENAI_SERVICE_TIER: 'fast',
  STUDIO_AGENT_SERVICE_TIER: 'fast',
  POSTER_TASTE_RELEASE: 'event-posters-20260923',
  POSTER_TASTE_DIRECTION_MODEL: 'gpt-6-astra',
};

test('root-relative Vinext preload dependencies reach the generation bundle before the crawl limit', () => {
  const origin = 'https://irsal.ai';
  const chunkRoot = '/_next/static/chunks/';
  const dependencies = Array.from(
    { length: 110 },
    (_, i) => `dependency-${i}.js`,
  );
  const bundles = [
    [
      chunkRoot + 'home-LIVE.js',
      JSON.stringify(
        dependencies.map((name) => '_next/static/chunks/' + name),
      ) + ';import("./main-LIVE.js");',
    ],
    ...dependencies.map((name) => [chunkRoot + name, 'export {};']),
    [
      chunkRoot + 'main-LIVE.js',
      'const composer="image-chat-send";' +
        JSON.stringify(dependencies.map((name) => './' + name)) +
        ';import("./design-pipeline-LIVE.js");',
    ],
    [
      chunkRoot + 'design-pipeline-LIVE.js',
      'const progress="checking your saved poster request";fetch("/api/generate/job");',
    ],
  ];
  const verifier = new URL(
    '../scripts/verify-production-deployment.mjs',
    import.meta.url,
  ).href;
  for (const missingPipeline of [false, true]) {
    const script = `
      const origin = ${JSON.stringify(origin)};
      const bundles = new Map(${JSON.stringify(bundles)});
      if (${missingPipeline}) bundles.delete(${JSON.stringify(chunkRoot + 'design-pipeline-LIVE.js')});
      const requested = [];
      globalThis.fetch = async (input) => {
        const url = new URL(input);
        requested.push(url.href);
        if (url.href === origin + '/') return new Response('<script src="${chunkRoot}home-LIVE.js"></script>');
        const code = url.origin === origin ? bundles.get(url.pathname) : undefined;
        return new Response(code ?? 'Missing bundle', { status: code === undefined ? 404 : 200 });
      };
      try { await import(${JSON.stringify(verifier)}); }
      finally { console.log(JSON.stringify({ requested })); }
    `;
    const result = spawnSync(
      process.execPath,
      ['--input-type=module', '--eval', script],
      {
        encoding: 'utf8',
        timeout: 10000,
      },
    );
    const output = result.stdout
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    const { requested } = output.at(-1);
    assert.ok(
      requested.length < 200,
      'Duplicate preload paths must not exhaust the crawl limit',
    );
    assert.equal(
      new Set(requested).size,
      requested.length,
      'Each canonical script URL is fetched once',
    );
    assert.ok(
      requested.every(
        (url) => !url.includes(chunkRoot + '_next/static/chunks/'),
      ),
    );
    assert.ok(
      requested.includes(origin + chunkRoot + 'design-pipeline-LIVE.js'),
    );
    if (missingPipeline) {
      assert.equal(result.status, 1);
      assert.match(
        result.stderr,
        /The served generation bundle could not be found/,
      );
    } else {
      assert.equal(result.status, 0, result.stderr);
      assert.equal(output[0].pipeline, chunkRoot + 'design-pipeline-LIVE.js');
      assert.equal(output[0].durableGeneration, true);
      assert.equal(output[0].runtimeVerified, false);
    }
  }
});

test('production and local explicitly select the complete generation recipe', () => {
  const { config, error } = ts.parseConfigFileTextToJson(
    'wrangler.jsonc',
    readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'),
  );
  assert.equal(error, undefined);
  const local = ts.parseConfigFileTextToJson(
    'wrangler.local.jsonc',
    readFileSync(new URL('../wrangler.local.jsonc', import.meta.url), 'utf8'),
  );
  assert.equal(local.error, undefined);
  for (const vars of [config.vars, local.config.vars])
    for (const [name, value] of Object.entries(generationVars))
      assert.equal(
        vars[name],
        value,
        `Missing or changed generation setting: ${name}`,
      );
  assert.equal(
    config.env,
    undefined,
    'Only the production deployment is configured',
  );
});

test('runtime verification rejects the production configuration that bypassed refinement', () => {
  const origin = 'https://irsal.ai';
  const evidence = {
    origin,
    checkedAt: new Date().toISOString(),
    status: {
      ai: true,
      artwork: {
        provider: 'runware',
        model: generationVars.RUNWARE_IMAGE_MODEL,
      },
      openai: {
        ...Object.fromEntries(
          ['imageCleanup', 'imageRoutineEdit', 'imagePrecisionEdit'].map(
            (key) => [key, generationVars.RUNWARE_IMAGE_EDIT_MODEL],
          ),
        ),
        ...Object.fromEntries(
          ['general', 'design', 'review'].map((key) => [
            key,
            { serviceTier: 'fast' },
          ]),
        ),
      },
      generation: {
        promptModel: 'gpt-6-astra',
        promptServiceTier: 'fast',
        promptVersion: POSTER_PROMPT_VERSION,
        referenceRelease: 'event-posters-20260923',
        referenceDirectionModel: 'gpt-6-astra',
      },
      socialSandbox: false,
    },
  };
  assert.doesNotThrow(() => assertGenerationRuntime(evidence, origin));
  for (const patch of [
    { ai: false },
    {
      openai: {
        ...evidence.status.openai,
        general: { serviceTier: 'default' },
      },
    },
    {
      artwork: {
        provider: 'openai',
        model: 'gpt-image-2.5-sunburst-2026-09-08',
      },
    },
    { generation: { ...evidence.status.generation, promptModel: null } },
    {
      generation: {
        ...evidence.status.generation,
        promptModel: 'gpt-6.1-sol',
      },
    },
    {
      generation: {
        ...evidence.status.generation,
        promptVersion: 'poster-prompt-v8',
      },
    },
    {
      generation: {
        ...evidence.status.generation,
        promptVersion: 'poster-prompt-v9',
      },
    },
    {
      generation: {
        ...evidence.status.generation,
        promptVersion: 'poster-prompt-v11',
      },
    },
    {
      generation: {
        ...evidence.status.generation,
        promptServiceTier: 'default',
      },
    },
    { generation: { ...evidence.status.generation, referenceRelease: null } },
    { socialSandbox: true },
  ])
    assert.throws(() =>
      assertGenerationRuntime(
        { ...evidence, status: { ...evidence.status, ...patch } },
        origin,
      ),
    );
  assert.throws(() =>
    assertGenerationRuntime({ ...evidence, checkedAt: 'invalid' }, origin),
  );
  assert.throws(() =>
    assertGenerationRuntime(evidence, origin, Date.now() + 301000),
  );
  assert.throws(() =>
    assertGenerationRuntime(
      { ...evidence, origin: 'https://other.example.com' },
      origin,
    ),
  );
});

const manifest =
  'new Map([[`route:/api/generate/review`, {id:`route:/api/generate/review`,pattern:`/api/generate/review`,patternParts:[`api`,`generate`,`review`]}],[`route-handler:/api/generate/review`,{id:`route-handler:/api/generate/review`,routeId:`route:/api/generate/review`,pattern:`/api/generate/review`}]])';

test('deployment verification accepts disabled routes in Vinext metadata', () => {
  assert.equal(hasRetiredGenerationReference(manifest), false);
});

test('deployment verification rejects real legacy calls alongside route metadata', () => {
  for (const endpoint of ['select', 'review', 'formats']) {
    assert.equal(
      hasRetiredGenerationReference(
        `${manifest};fetch('/api/generate/${endpoint}')`,
      ),
      true,
    );
    assert.equal(
      hasRetiredGenerationReference(
        `fetch(\`/api/generate/${endpoint}?id=\${id}\`)`,
      ),
      true,
    );
  }
});

test('deployment verification does not exempt unrelated pattern properties', () => {
  assert.equal(
    hasRetiredGenerationReference(
      'const request = {pattern:"/api/generate/review"}',
    ),
    true,
  );
});

test('deployment verification accepts durable job submission and polling', () => {
  assert.equal(
    hasRetiredGenerationReference(
      'fetch("/api/generate", {method:"POST"});fetch(`/api/generate/${jobId}`)',
    ),
    false,
  );
});
