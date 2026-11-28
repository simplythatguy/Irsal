import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const check = new URL('../scripts/check-publish-safety.mjs', import.meta.url)
  .pathname;
const workflow = `name: Checks
on:
  pull_request:
permissions:
  contents: read
jobs:
  checks:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
`;
const safeTree = {
  'CONTRIBUTING.md': '# Contributing\n',
  'SECURITY.md': 'Email team@irsal.ai or owner@example.com.\n',
  '.github/pull_request_template.md': '## Problem\n',
  '.github/ISSUE_TEMPLATE/config.yml': 'blank_issues_enabled: false\n',
  '.github/workflows/checks.yml': workflow,
  'docs/PROVENANCE.md':
    '| Path | Source |\n| --- | --- |\n| `public/{logo,mark}.svg` | Owner |\n',
  'public/logo.svg': '<svg/>',
  'public/mark.svg': '<svg/>',
};

function run(changes = {}, flags = []) {
  const root = mkdtempSync(join(tmpdir(), 'publish-safety-'));
  try {
    copyFileSync(new URL('../LICENSE', import.meta.url), join(root, 'LICENSE'));
    for (const [path, content] of Object.entries({ ...safeTree, ...changes })) {
      const file = join(root, path);
      if (content === null) rmSync(file, { force: true });
      else {
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, content);
      }
    }
    const result = spawnSync(process.execPath, [check, root, ...flags], {
      encoding: 'utf8',
    });
    return { ok: result.status === 0, output: result.stderr };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('a tree with the licence, community files, safe workflows and full provenance passes', () => {
  assert.deepEqual(run(), { ok: true, output: '' });
  assert.equal(
    run({
      '.github/workflows/checks.yml': workflow.replace(
        /uses: (\S+)/,
        "uses: '$1'",
      ),
      'docs/notes.md': 'Fetch https://user:key@api.example.com/v1\n',
    }).ok,
    true,
  );
  assert.equal(run({}, ['--public']).ok, true);
});

test('each publishing risk fails the check', () => {
  const cases = [
    [{ LICENSE: 'MIT License\n' }, /LICENSE is not the verbatim AGPL-3.0/],
    [{ 'SECURITY.md': null }, /Missing SECURITY\.md/],
    [
      { '.github/ISSUE_TEMPLATE/config.yml': 'blank_issues_enabled: true\n' },
      /Blank issues must be disabled/,
    ],
    [
      {
        '.github/workflows/checks.yml': workflow.replace(
          'pull_request:',
          'pull_request_target:',
        ),
      },
      /pull_request_target can run fork code/,
    ],
    [
      {
        '.github/workflows/checks.yml':
          workflow + '        env:\n          KEY: ${{ secrets.KEY }}\n',
      },
      /must not read secrets/,
    ],
    [
      {
        '.github/workflows/checks.yml': workflow.replace(
          /@[0-9a-f]{40}/,
          '@v7',
        ),
      },
      /pin actions\/checkout@v7/,
    ],
    [
      {
        '.github/workflows/checks.yml': workflow.replace(
          /permissions:\n.*\n/,
          '',
        ),
      },
      /set top-level permissions/,
    ],
    [
      // Built at run time so this file passes the check itself.
      {
        'docs/notes.md': `Evidence lives in ${'/Users'}/someone/Downloads/x.\n`,
      },
      /docs\/notes\.md: contains a local home-directory path/,
    ],
    [
      { 'docs/notes.md': `Ask jane.doe${'@'}gmail.com.\n` },
      /email address at gmail\.com/,
    ],
    [
      { 'docs/notes.md': `[Email](mailto:jane${'@'}gmail.com)\n` },
      /email address at gmail\.com/,
    ],
    [
      {
        '.github/workflows/checks.yml':
          workflow + "        env:\n          KEY: ${{ secrets['KEY'] }}\n",
      },
      /must not read secrets/,
    ],
    [{ 'public/poster.webp': 'x' }, /public\/poster\.webp: not listed/],
  ];
  for (const [changes, message] of cases) {
    const result = run(changes);
    assert.equal(result.ok, false, `expected failure for ${message.source}`);
    assert.match(result.output, message);
  }
});

test('the public export rejects private paths and links to them', () => {
  assert.match(
    run({ '.agents/skills/a/SKILL.md': '# a\n' }, ['--public']).output,
    /\.agents\/skills\/a\/SKILL\.md: private path in the public tree/,
  );
  assert.match(
    run({ 'AGENTS.md': 'See [design](linear.app/DESIGN.md).\n' }, ['--public'])
      .output,
    /AGENTS\.md: links to a path left out of the public tree/,
  );
  assert.match(
    run({ 'docs/OPEN-SOURCE.md': '## Publish-time decisions\n' }, ['--public'])
      .output,
    /settle and remove the publish-time decisions/,
  );
  assert.equal(
    run({ '.agents/skills/a/SKILL.md': '# a\n' }).ok,
    true,
    'private paths stay allowed in the private repository',
  );
});
