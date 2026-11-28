import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const cli = fileURLToPath(
  new URL('../node_modules/@vinext/cloudflare/dist/cli.js', import.meta.url),
);
const passthroughArgs = process.argv.slice(2);

if (passthroughArgs[0] === '--') passthroughArgs.shift();
if (
  passthroughArgs.some(
    (arg) => arg === '--staging' || arg === '--env' || arg.startsWith('--env='),
  )
)
  throw new Error(
    'Only production is deployed. Use npm run dev for local testing.',
  );

const result = spawnSync(
  process.execPath,
  [cli, 'deploy', '--config', 'dist/server/wrangler.json', ...passthroughArgs],
  {
    cwd: root,
    stdio: 'inherit',
    env: {
      ...process.env,
      IRSAL_DEPLOY_TARGET: 'cloudflare',
      // Never inherit a retired or unrelated environment from the shell.
      CLOUDFLARE_ENV: '',
      WRANGLER_WRITE_LOGS: process.env.WRANGLER_WRITE_LOGS ?? 'false',
    },
  },
);

if (result.error) throw result.error;
process.exit(result.status ?? 1);
