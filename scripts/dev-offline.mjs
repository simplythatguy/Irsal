// `npm run dev:offline`: the whole app on this machine with no accounts or
// API keys. PGlite stands in for Neon, a local sign-in for WorkOS, and
// lib/dev-offline/ for every external provider. State lives in
// .wrangler/offline/, separate from the regular .wrangler/state/.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { openLocalDatabase, serveLocalDatabase } from './local-database.mjs';
import { seedLocal } from './seed-local.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const stateDir = `${root}.wrangler/offline`;
const port = Number(process.env.PORT || 3100);
const origin = `http://localhost:${port}`;
const LOCAL_ORGANIZER = {
  id: 'local-organizer',
  email: 'organizer@example.com',
};

async function localSecrets() {
  const file = `${stateDir}/secrets.json`;
  if (existsSync(file)) return JSON.parse(await readFile(file, 'utf8'));
  const secret = () => randomBytes(32).toString('hex');
  const secrets = { session: secret(), cookie: secret(), media: secret() };
  await writeFile(file, JSON.stringify(secrets), { mode: 0o600 });
  return secrets;
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

// Wrangler still loads .dev.vars when .env loading is off, and its values
// would replace these offline settings with real ones.
const devVars = readdirSync(root).filter((name) =>
  name.startsWith('.dev.vars'),
);
if (devVars.length)
  fail(
    `Offline mode cannot start while ${devVars.join(', ')} exists. Move it aside and try again.`,
  );

await new Promise((resolve) => {
  const probe = createServer()
    .once('error', () =>
      fail(
        `Port ${port} is in use. Choose another with PORT=<port> npm run dev:offline.`,
      ),
    )
    .listen(port, () => probe.close(resolve));
});

await mkdir(stateDir, { recursive: true });
// PGlite allows one process per data directory.
const lock = `${stateDir}/launcher.pid`;
if (existsSync(lock)) {
  const pid = Number(await readFile(lock, 'utf8'));
  try {
    process.kill(pid, 0);
    fail(`Offline mode is already running for this checkout (process ${pid}).`);
  } catch (error) {
    if (error.code === 'EPERM')
      fail(
        `Offline mode is already running for this checkout (process ${pid}).`,
      );
  }
}
await writeFile(lock, String(process.pid));
process.on('exit', () => rmSync(lock, { force: true }));

const pg = await openLocalDatabase(`${stateDir}/postgres`);
await pg.query(
  'INSERT INTO studio_users(id,email) VALUES($1,$2) ON CONFLICT DO NOTHING',
  [LOCAL_ORGANIZER.id, LOCAL_ORGANIZER.email],
);
const db = await serveLocalDatabase(pg);
const secrets = await localSecrets();
const placeholder = 'offline-local-placeholder';

// Placeholder keys only open the existing availability checks; the offline
// runtime answers those providers locally and blocks all other egress.
const vars = {
  IRSAL_DEV_OFFLINE: '1',
  IRSAL_DEV_SESSION_SECRET: secrets.session,
  DATABASE_URL: db.url,
  WORKOS_COOKIE_PASSWORD: secrets.cookie,
  OPENAI_API_KEY: placeholder,
  TEXT_PROVIDER: 'auto',
  COPY_PROVIDER: 'auto',
  RUNWARE_API_KEY: placeholder,
  IMAGE_PROVIDER: 'runware',
  POSTER_TASTE_RELEASE: '',
  SOCIAL_PROVIDER: 'zernio',
  ZERNIO_API_KEY: placeholder,
  SOCIAL_MEDIA_SIGNING_KEY: secrets.media,
  TYPESAFE_MODE: 'off',
  STRIPE_TICKETS_ENABLED: 'false',
  EMAIL_SENDING_ENABLED: 'false',
};

// Maps load in the browser straight from Google, so a key given on the
// command line turns on the real 2D/3D picker; without one it stays hidden.
for (const name of [
  'GOOGLE_MAPS_BROWSER_KEY',
  'GOOGLE_MAPS_KEY_MODE',
  'GOOGLE_MAPS_MAP_ID',
]) {
  if (process.env[name]) vars[name] = process.env[name];
}

const vite = spawn(
  process.execPath,
  [`${root}node_modules/vinext/dist/cli.js`, 'dev', '--port', String(port)],
  {
    cwd: root,
    stdio: 'inherit',
    env: {
      ...process.env,
      IRSAL_DEV_OFFLINE_VARS: JSON.stringify(vars),
      IRSAL_STATE_PATH: `${stateDir}/miniflare`,
      CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false',
    },
  },
);

let stopping = false;
async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  vite.kill('SIGINT');
  await db.close();
  await pg.close();
  process.exit(code);
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
vite.on('exit', (code) => stop(code ?? 0));

async function ready() {
  for (let attempt = 0; attempt < 240; attempt++) {
    try {
      if ((await fetch(`${origin}/api/status`)).status < 500) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`The dev server did not start on ${origin}.`);
}

try {
  await ready();
  const signIn = await fetch(`${origin}/api/auth/local`, {
    redirect: 'manual',
  });
  if (signIn.status !== 303)
    throw new Error(`The server on ${origin} is not running in offline mode.`);
  // Seed once per local state so deleting the sample keeps it deleted.
  const marker = `${stateDir}/seeded`;
  const seeded = !existsSync(marker) && (await seedLocal(origin));
  if (seeded) await writeFile(marker, new Date().toISOString());
  console.log(
    `\nIrsal is running offline at ${origin}/#studio\n` +
      `Sign in with "Continue with Google", or ${LOCAL_ORGANIZER.email} and any 6-digit code.\n` +
      (seeded ? 'Added a sample organization and event.\n' : ''),
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  await stop(1);
}
