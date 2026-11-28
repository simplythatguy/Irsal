// Initialize checked-in schema versions without resetting existing data.
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const root = process.cwd();
const statePath = process.env.IRSAL_STATE_PATH || '.wrangler/state';
function execute(args) {
  const result = spawnSync(
    process.execPath,
    [
      path.join(root, 'node_modules/wrangler/bin/wrangler.js'),
      'd1',
      'execute',
      'DB',
      '--local',
      '--config',
      'wrangler.d1-legacy.jsonc',
      '--persist-to',
      statePath,
      '--json',
      ...args,
    ],
    {
      cwd: root,
      encoding: 'utf8',
      env: {
        ...process.env,
        WRANGLER_WRITE_LOGS: 'false',
        WRANGLER_SEND_METRICS: 'false',
      },
    },
  );
  if (result.error || result.status !== 0)
    throw new Error(result.error?.message || result.stderr || result.stdout);
  return JSON.parse(result.stdout).flatMap(
    (statement) => statement.results ?? [],
  );
}

const tables = new Set(
  execute([
    '--command',
    "SELECT name FROM sqlite_master WHERE type='table'",
  ]).map((row) => row.name),
);
const baseTables = ['campaigns', 'revisions'];
if (
  baseTables.some((name) => tables.has(name)) &&
  !baseTables.every((name) => tables.has(name))
)
  throw new Error(
    'The local schema is incomplete. Inspect it before applying migrations; no tables were reset.',
  );
if (!tables.has('campaigns')) {
  if (tables.has('campaign_groups'))
    throw new Error(
      'Unexpected local schema. Inspect it before applying migrations.',
    );
  execute(['--file', 'drizzle/0000_silly_phantom_reporter.sql']);
}
const hasGroupColumn = execute([
  '--command',
  'PRAGMA table_info(campaigns)',
]).some((column) => column.name === 'group_id');
if (tables.has('campaign_groups') !== hasGroupColumn)
  throw new Error(
    'The campaign-group migration is incomplete. Inspect it before applying further changes.',
  );
if (!hasGroupColumn) execute(['--file', 'drizzle/0001_violet_piledriver.sql']);
const hasOwnerColumn = execute([
  '--command',
  'PRAGMA table_info(campaigns)',
]).some((column) => column.name === 'owner_id');
const groupHasOwner = execute([
  '--command',
  'PRAGMA table_info(campaign_groups)',
]).some((column) => column.name === 'owner_id');
if (
  hasOwnerColumn !== groupHasOwner ||
  tables.has('studio_users') !== hasOwnerColumn ||
  tables.has('auth_rate_limits') !== hasOwnerColumn
)
  throw new Error(
    'The authentication migration is incomplete. Inspect it before applying further changes.',
  );
if (!hasOwnerColumn)
  execute(['--file', 'drizzle/0002_lowly_brother_voodoo.sql']);
const hasAvatarColumn = execute([
  '--command',
  'PRAGMA table_info(studio_users)',
]).some((column) => column.name === 'avatar_key');
if (!hasAvatarColumn)
  execute(['--file', 'drizzle/0003_nebulous_scarecrow.sql']);
console.log(
  `Local DB is ready in ${statePath}. Existing designs were preserved.`,
);
