// Checks that a tree is safe to publish as the open-source repository.
// Usage: node scripts/check-publish-safety.mjs [root] [--public]
// --public also checks an exported tree (scripts/export-public-tree.mjs).
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PRIVATE_PATHS } from './public-tree.mjs';

const AGPL_SHA256 =
  '0d96a4ff68ad6d4b6f1f30f713b18d5184912ba8dd389f86aa7710db079abcb0';
const MEDIA =
  /\.(png|jpe?g|webp|gif|svg|avif|ico|bmp|mp4|webm|mp3|wav|woff2?|ttf|otf)$/i;
const SKIP_TEXT = /(^|\/)bun\.lock$|^lib\/font-catalog\.json$/;
const ALLOWED_EMAIL_DOMAIN =
  /(^|\.)(irsal\.ai|example|example\.(com|org|net)|test|invalid|localhost)$/i;

const args = process.argv.slice(2);
const publicTree = args.includes('--public');
const root = resolve(args.find((arg) => !arg.startsWith('--')) ?? '.');

function listFiles() {
  if (existsSync(join(root, '.git')))
    return execFileSync('git', ['-C', root, 'ls-files', '-z'], {
      encoding: 'utf8',
    })
      .split('\0')
      .filter(Boolean);
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
      const path = dir ? `${dir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(path);
      else files.push(path);
    }
  };
  walk('');
  return files;
}

const files = listFiles();
const read = (path) => readFileSync(join(root, path), 'utf8');
const isPrivate = (path) =>
  PRIVATE_PATHS.some((prefix) => path === prefix || path.startsWith(prefix));
const failures = [];
const fail = (message) => failures.push(message);

const licence = existsSync(join(root, 'LICENSE'))
  ? createHash('sha256')
      .update(readFileSync(join(root, 'LICENSE')))
      .digest('hex')
  : '';
if (licence !== AGPL_SHA256) fail('LICENSE is not the verbatim AGPL-3.0 text');

for (const path of [
  'CONTRIBUTING.md',
  'SECURITY.md',
  '.github/pull_request_template.md',
  '.github/ISSUE_TEMPLATE/config.yml',
])
  if (!files.includes(path)) fail(`Missing ${path}`);
if (
  files.includes('.github/ISSUE_TEMPLATE/config.yml') &&
  !/^blank_issues_enabled:\s*false\s*$/m.test(
    read('.github/ISSUE_TEMPLATE/config.yml'),
  )
)
  fail('Blank issues must be disabled');

for (const path of files.filter((file) =>
  /^\.github\/workflows\/.+\.ya?ml$/.test(file),
)) {
  const workflow = read(path);
  if (/\bpull_request_target\b/.test(workflow))
    fail(`${path}: pull_request_target can run fork code with secrets`);
  if (/\bpull_request\b/.test(workflow) && /\bsecrets\b\s*[.[)]/.test(workflow))
    fail(`${path}: a pull-request workflow must not read secrets`);
  if (!/^permissions:/m.test(workflow))
    fail(`${path}: set top-level permissions`);
  for (const [, action] of workflow.matchAll(
    /^\s*-?\s*uses:\s*['"]?([^\s'"]+)/gm,
  ))
    if (!action.startsWith('./') && !/@[0-9a-f]{40}$/.test(action))
      fail(`${path}: pin ${action} to a full commit SHA`);
}

const homePath = /(?:\/Users|\/home)\/(?!runner\/)[A-Za-z][\w.-]*\//;
// Skips the user part of URLs such as https://user:key@host, which is not
// an email address.
const email =
  /(?<![\w.%+-])(?<!:\/\/[^\s/@]*)[A-Za-z0-9._%+-]+@((?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,})\b/g;
for (const path of files) {
  if (isPrivate(path) || MEDIA.test(path) || SKIP_TEXT.test(path)) continue;
  const buffer = readFileSync(join(root, path));
  if (buffer.includes(0)) continue;
  const text = buffer.toString('utf8');
  if (homePath.test(text))
    fail(`${path}: contains a local home-directory path`);
  for (const [, domain] of text.matchAll(email))
    if (!ALLOWED_EMAIL_DOMAIN.test(domain))
      fail(`${path}: contains an email address at ${domain}`);
}

// Every tracked media file needs a row in docs/PROVENANCE.md.
function expand(pattern) {
  const match = pattern.match(/\{([^{}]*)\}/);
  if (!match) return [pattern];
  return match[1]
    .split(',')
    .flatMap((part) => expand(pattern.replace(match[0], part)));
}
const provenance = files.includes('docs/PROVENANCE.md')
  ? [...read('docs/PROVENANCE.md').matchAll(/^\|([^|]*)\|/gm)]
      .flatMap(([, cell]) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]))
      .flatMap(expand)
      .map(
        (glob) =>
          new RegExp(
            '^' +
              glob.replace(/[.+?^$()[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*') +
              '$',
          ),
      )
  : [];
if (!provenance.length) fail('Missing docs/PROVENANCE.md');
for (const path of files.filter((file) => MEDIA.test(file) && !isPrivate(file)))
  if (!provenance.some((pattern) => pattern.test(path)))
    fail(`${path}: not listed in docs/PROVENANCE.md`);

if (publicTree) {
  for (const path of files)
    if (isPrivate(path)) fail(`${path}: private path in the public tree`);
  const privateLink = new RegExp(
    String.raw`\]\((?:\.\.?/)*(?:${PRIVATE_PATHS.map((p) => p.replace(/[.]/g, '\\.')).join('|')})`,
  );
  if (
    files.includes('docs/OPEN-SOURCE.md') &&
    /^## Publish-time decisions/m.test(read('docs/OPEN-SOURCE.md'))
  )
    fail('docs/OPEN-SOURCE.md: settle and remove the publish-time decisions');
  for (const path of files.filter((file) => file.endsWith('.md')))
    if (privateLink.test(read(path)))
      fail(`${path}: links to a path left out of the public tree`);
}

if (failures.length) {
  console.error(failures.map((failure) => `- ${failure}`).join('\n'));
  console.error(`${failures.length} publish-safety problem(s) in ${root}`);
  process.exit(1);
}
console.log(
  `Publish safety: ${files.length} files checked in ${root}${publicTree ? ' (public export)' : ''}`,
);
