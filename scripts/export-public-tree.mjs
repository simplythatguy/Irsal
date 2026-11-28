// Writes the committed tree, minus private paths, into an empty directory
// for the public repository's first commit. Publishes nothing.
// Usage: node scripts/export-public-tree.mjs <empty-directory> [ref]
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { PRIVATE_PATHS } from './public-tree.mjs';

const [target, ref = 'HEAD'] = process.argv.slice(2);
if (!target)
  throw new Error('Usage: export-public-tree.mjs <empty-directory> [ref]');
const dest = resolve(target);
if (existsSync(dest) && readdirSync(dest).length)
  throw new Error(`${dest} must be empty`);
mkdirSync(dest, { recursive: true });
const repo = join(import.meta.dirname, '..');
execFileSync(
  'sh',
  ['-c', 'git -C "$1" archive "$2" | tar -x -C "$3"', 'sh', repo, ref, dest],
  {
    stdio: 'inherit',
  },
);
for (const path of PRIVATE_PATHS)
  rmSync(join(dest, path), { recursive: true, force: true });

// Links to removed paths become plain text in the exported copy only.
const link = new RegExp(
  String.raw`\[([^\]]*)\]\((?:\.\.?/)*(?:${PRIVATE_PATHS.map((p) => p.replace(/[.]/g, '\\.')).join('|')})[^)]*\)`,
  'g',
);
const markdown = execFileSync(
  'git',
  ['-C', repo, 'ls-tree', '-r', '--name-only', ref],
  {
    encoding: 'utf8',
  },
)
  .split('\n')
  .filter((path) => path.endsWith('.md') && existsSync(join(dest, path)));
for (const path of markdown) {
  const text = readFileSync(join(dest, path), 'utf8');
  const unlinked = text.replace(link, '$1');
  if (unlinked !== text) writeFileSync(join(dest, path), unlinked);
}

execFileSync(
  process.execPath,
  [join(import.meta.dirname, 'check-publish-safety.mjs'), dest, '--public'],
  {
    stdio: 'inherit',
  },
);
