import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileFunction } from 'node:vm';
import ts from 'typescript';
import { blankCampaign } from '../lib/document.ts';
import { canPersistDesign } from '../lib/workspace.ts';
import { eventTeamId } from '../lib/event-workspace.ts';

// Exercise the native event-start callbacks without mounting unrelated providers.
const source = ts.createSourceFile(
  'main.tsx',
  readFileSync(
    new URL('../components/studio/main.tsx', import.meta.url),
    'utf8',
  ),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);
const studio = source.statements.find(
  (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'Studio',
);
const callbacks = studio.body.statements.filter(
  (node) =>
    ts.isFunctionDeclaration(node) &&
    ['newDesign', 'createCampaign'].includes(node.name?.text),
);
const compiled = ts.transpileModule(
  callbacks.map((node) => node.getText(source)).join('\n'),
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } },
).outputText;

function fixture({ selected = null, loading = false, error = '' } = {}) {
  const calls = [],
    opened = [];
  const scope = {
    blankCampaign,
    eventTeamId,
    selectedCampaignId: selected,
    selectedTeamId: 'team-a',
    workspace: {
      loading,
      error,
      index: { teams: [{ id: 'team-a', organizationId: 'organization-a' }] },
    },
    api: () => assert.fail('Starting an event must not create an organization'),
    openCampaign: async (event) => {
      opened.push(event);
    },
    setBrief: (text) => calls.push(['brief', text]),
    setCreateCampaignForDraft: (keep) => calls.push(['keep-draft', keep]),
    setCampaignDialog: (value) => calls.push(['organization-dialog', value]),
  };
  const start = compileFunction(
    compiled + '\nreturn newDesign;',
    Object.keys(scope),
  )(...Object.values(scope));
  return { start, calls, opened };
}

test('New event without an organization opens named setup with no implicit write or draft', async () => {
  const f = fixture();
  await f.start();
  assert.deepEqual(f.calls, [
    ['keep-draft', false],
    ['organization-dialog', 'new'],
  ]);
  assert.deepEqual(f.opened, []);
});

test('repeated New event before setup remains non-mutating', async () => {
  const f = fixture();
  await Promise.all([f.start(), f.start()]);
  assert.equal(
    f.calls.filter(([kind]) => kind === 'organization-dialog').length,
    2,
  );
  assert.deepEqual(f.opened, []);
  assert.ok(!f.calls.some(([kind]) => kind === 'brief'));
});

for (const state of [{ loading: true }, { error: 'Workspace unavailable' }]) {
  test(`unknown organization availability does not open setup: ${state.loading ? 'loading' : 'failed read'}`, async () => {
    const f = fixture(state);
    await assert.rejects(f.start(), /organizations.*(loading|loaded)/);
    assert.deepEqual(f.calls, []);
    assert.deepEqual(f.opened, []);
  });
}

test('restored active organization opens one empty Chat event without setup or persistence', async () => {
  const f = fixture({ selected: 'organization-a' });
  await f.start(null);
  assert.deepEqual(f.calls, [['brief', '']]);
  assert.equal(f.opened.length, 1);
  assert.equal(f.opened[0].name, 'Untitled event');
  assert.equal(f.opened[0].campaignId, 'organization-a');
  assert.equal(f.opened[0].teamId, 'team-a');
  assert.equal(canPersistDesign(f.opened[0]), false);
});

test('native setup completion uses its returned organization before index refresh and clears foreign team', async () => {
  const f = fixture();
  await f.start('new-organization');
  assert.deepEqual(f.calls, [['brief', '']]);
  assert.equal(f.opened.length, 1);
  assert.equal(f.opened[0].campaignId, 'new-organization');
  assert.equal(f.opened[0].teamId, null);
  assert.equal(canPersistDesign(f.opened[0]), false);
});
