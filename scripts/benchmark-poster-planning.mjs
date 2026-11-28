/** Paid copy/concept probe of the real route. Studies stop before any image call. */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const [evidenceDirectory, manifestFile, copyThinking] = process.argv.slice(2);
if (
  !evidenceDirectory ||
  !manifestFile ||
  (copyThinking && !['low', 'medium'].includes(copyThinking))
)
  throw new Error(
    'Use <fresh-evidence-directory> <manifest.json> [low|medium copy thinking]. This invokes paid text providers, not image generation.',
  );
const root = resolve(evidenceDirectory);
if (existsSync(root))
  throw new Error('Use a fresh evidence directory; preserve prior attempts.');
const { cases } = JSON.parse(await readFile(manifestFile, 'utf8'));
const ids = cases.map((item) => item.id);
if (
  !cases.length ||
  new Set(ids).size !== ids.length ||
  ids.some((id) => !/^[a-z0-9-]{1,80}$/.test(id))
)
  throw new Error('Use unique short lowercase case IDs.');
if (
  cases.some(
    (item) =>
      typeof item.brief !== 'string' ||
      item.brief.length < 8 ||
      item.brief.length > 10000,
  )
)
  throw new Error('Each case needs a brief of 8–10000 characters.');
if (existsSync('.env')) process.loadEnvFile();

globalThis.__irsalPlanningProbeEnv = {
  ...process.env,
  ...(copyThinking ? { GEMINI_COPY_THINKING_LEVEL: copyThinking } : {}),
  DB: {
    prepare(sql) {
      if (!/^\s*SELECT\b/i.test(sql))
        throw new Error('Planning probe refuses database mutations.');
      return {
        bind() {
          return this;
        },
        async all() {
          return { results: [] };
        },
        async first() {
          return null;
        },
      };
    },
  },
  FILES: {
    async get() {
      throw new Error('Planning probe has no uploaded assets.');
    },
    async put() {
      throw new Error('Planning probe refuses asset writes.');
    },
  },
};
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'cloudflare:workers')
      return {
        url: 'data:text/javascript,export const env=globalThis.__irsalPlanningProbeEnv;',
        shortCircuit: true,
      };
    if (specifier === '@/lib/design-studies')
      return {
        url: 'data:text/javascript,export async function createDesignStudies(plan){globalThis.__irsalPlanningProbeResult=plan;throw new Error("Planning probe stopped before image generation.");}',
        shortCircuit: true,
      };
    if (specifier.startsWith('@/'))
      return {
        url: new URL('../' + specifier.slice(2) + '.ts', import.meta.url).href,
        shortCircuit: true,
      };
    if (
      specifier.startsWith('.') &&
      context.parentURL?.startsWith('file:') &&
      !extname(specifier)
    ) {
      const url = new URL(specifier + '.ts', context.parentURL);
      if (existsSync(fileURLToPath(url)))
        return { url: url.href, shortCircuit: true };
    }
    return next(specifier, context);
  },
});
const { POST } = await import('../app/api/generate/route.ts');
await mkdir(root, { recursive: true });
await writeFile(
  resolve(root, 'manifest.json'),
  JSON.stringify(
    {
      cases,
      context:
        'Empty isolated campaign history; no user database/assets and no image calls.',
      copyThinkingOverride: copyThinking ?? null,
    },
    null,
    2,
  ),
);
const summary = [];
for (const item of cases) {
  globalThis.__irsalPlanningProbeResult = undefined;
  const started = performance.now();
  const response = await POST(
    new Request('http://planning-probe.local/api/generate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ brief: item.brief }),
    }),
  );
  const body = await response.json();
  const plan = globalThis.__irsalPlanningProbeResult;
  const result = {
    id: item.id,
    elapsedMs: Math.round(performance.now() - started),
    planningCompleted: Boolean(plan),
    timings: body.timings,
    plannedStudies: plan?.explorations.length,
    visualQualityAccepted: null,
    ...(plan ? { plan } : { error: body.error, failedStage: body.failedStage }),
    note: plan
      ? 'Expected route interruption after planning; no completed poster or image-generation latency is claimed.'
      : 'Planning failed; preserve this attempt.',
  };
  await writeFile(
    resolve(root, item.id + '.json'),
    JSON.stringify(result, null, 2),
  );
  const { plan: _plan, ...measurement } = result;
  summary.push(measurement);
  console.log(JSON.stringify(measurement));
}
await writeFile(
  resolve(root, 'summary.json'),
  JSON.stringify(summary, null, 2),
);
delete globalThis.__irsalPlanningProbeEnv;
delete globalThis.__irsalPlanningProbeResult;
