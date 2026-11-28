import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { resolve, relative } from 'node:path';

const root = resolve(process.argv[2] ?? 'dist/client');
// Markers from lib/dev-offline/, which only development builds include.
const OFFLINE_RUNTIME =
  /IRSAL_DEV_OFFLINE|irsal-local-session|Offline development blocked|handleOfflineRoute|installDevOffline/;
const ignores = await readFile(resolve(root, '.assetsignore'), 'utf8');
for (const required of [
  '.vite',
  'quality-lab.html',
  'vinext-client-entry-manifest.json',
  '*.map',
]) {
  if (
    !ignores
      .split(/\r?\n/)
      .map((line) => line.trim())
      .includes(required)
  )
    throw new Error(`Missing deployment exclusion: ${required}`);
}
const patterns = [
  ['private key', /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/],
  [
    'provider credential',
    /\b(?:sk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{24,}|sk_(?:live|test)_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{35}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{50,})\b/,
  ],
  [
    'database credential',
    /(?:postgres(?:ql)?|mysql):\/\/[^\s/:]+:[^\s/@]{8,}@/,
  ],
  [
    'server configuration',
    /WORKOS_API_KEY|WORKOS_COOKIE_PASSWORD|DATABASE_URL|SOCIAL_MEDIA_SIGNING_KEY|ZERNIO_API_KEY|ZERNIO_WEBHOOK_SECRET|RUNWARE_API_KEY|STRIPE_SECRET_KEY|STRIPE_WEBHOOK_SECRET|RESEND_API_KEY|EMAIL_CAPABILITY_KEY/,
  ],
  ['source map', /(?:sourceMappingURL=|"sourcesContent"\s*:)/],
  ['offline development runtime', OFFLINE_RUNTIME],
  [
    'server prompt',
    /The source shows the BEFORE state|The refined visual brief is the commissioned design|POSTER CRAFT DEFAULTS|RESOLVED CRAFT PLAN|A prior text judgment found an important uncertainty|Select the minimum reliable TEXT evidence needed/,
  ],
];
let checked = 0;
async function visit(path) {
  for (const item of await readdir(path, { withFileTypes: true })) {
    const full = resolve(path, item.name);
    if (
      item.name === '.vite' ||
      item.name === 'vinext-client-entry-manifest.json' ||
      item.name === 'quality-lab.html'
    )
      continue;
    if (item.isDirectory()) {
      await visit(full);
      continue;
    }
    if (item.name.endsWith('.map'))
      throw new Error(`Browser source map found: ${relative(root, full)}`);
    if (!/\.(?:js|mjs|css|html|json)$/.test(item.name)) continue;
    const source = await readFile(full, 'utf8');
    for (const [label, pattern] of patterns) {
      if (pattern.test(source))
        // Report location/category only. Never print a potential secret.
        throw new Error(
          `${label} found in browser asset: ${relative(root, full)}`,
        );
    }
    checked++;
  }
}
await visit(root);

let server = 0;
async function visitServer(path) {
  for (const item of await readdir(path, { withFileTypes: true })) {
    const full = resolve(path, item.name);
    if (item.isDirectory()) await visitServer(full);
    else if (/\.m?js$/.test(item.name)) {
      if (OFFLINE_RUNTIME.test(await readFile(full, 'utf8')))
        throw new Error(
          `Offline development runtime found in server bundle: ${relative(root, full)}`,
        );
      server++;
    }
  }
}
const serverRoot = resolve(root, '../server');
if (existsSync(serverRoot)) await visitServer(serverRoot);
if (!server)
  throw new Error(
    `No server bundle found at ${relative(process.cwd(), serverRoot)}; build first.`,
  );
console.log(
  `Checked ${checked} browser text assets: no matched secrets, private configuration, server prompts or source maps. Deployment exclusions present. Checked ${server} server modules: no offline development runtime.`,
);
