import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleCampaign, blankCampaign } from '../lib/document.ts';
import { readFile } from 'node:fs/promises';
import { testCookie } from './fixtures/api-session.mjs';
const origin = process.env.IRSAL_TEST_ORIGIN ?? 'http://localhost:3000';
async function call(path, method = 'GET', body) {
  return fetch(origin + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Origin: origin,
      Cookie: testCookie,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}
let creationGroup;
test.before(async () => {
  const response = await call('/api/campaign-groups', 'POST', {
    name: 'API verification campaign',
  });
  assert.equal(response.status, 201);
  creationGroup = await response.json();
});
test.after(async () => {
  if (creationGroup)
    await call('/api/campaign-groups/' + creationGroup.id, 'DELETE', {
      revision: creationGroup.revision,
      deleteDesigns: true,
    });
});
test('campaign persistence, revision history, and stale-write rejection', async () => {
  const draft = {
    ...sampleCampaign(),
    name: 'Verification fixture',
    campaignId: creationGroup.id,
    archived: true,
  };
  const created = await call('/api/campaigns', 'POST', draft);
  assert.equal(created.status, 201);
  const c = await created.json();
  assert.equal(c.revision, 1);
  const next = {
    ...c,
    name: 'Verified save',
    event: { ...c.event, title: 'Updated event' },
  };
  const saved = await call('/api/campaigns/' + c.id, 'PUT', next);
  assert.equal(saved.status, 200);
  const latest = await saved.json();
  assert.equal(latest.revision, 2);
  const stale = await call('/api/campaigns/' + c.id, 'PUT', next);
  assert.equal(stale.status, 409);
  const read = await (await call('/api/campaigns/' + c.id)).json();
  assert.equal(read.name, 'Verified save');
  const revs = await (
    await call('/api/campaigns/' + c.id + '/revisions')
  ).json();
  assert.deepEqual(
    revs.map((r) => r.revision),
    [2, 1],
  );
});
test('generation and publishing fail explicitly when unavailable', async () => {
  const status = await (await call('/api/status')).json();
  if (!status.ai) {
    const r = await call('/api/generate', 'POST', {
      brief: 'A verified test event for our community',
      campaignId: creationGroup.id,
    });
    assert.equal(r.status, 503);
    assert.match((await r.json()).error, /not connected/);
  }
  const publish = await call('/api/publish', 'POST', {});
  assert.equal(publish.status, 503);
});
test('cross-origin changes and invalid asset documents are blocked', async () => {
  const bad = await fetch(origin + '/api/campaigns', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://attacker.example',
    },
    body: JSON.stringify(sampleCampaign()),
  });
  assert.equal(bad.status, 403);
  const c = sampleCampaign();
  c.document.layers[4].src = 'javascript:alert(1)';
  const response = await call('/api/campaigns', 'POST', c);
  assert.ok(response.status >= 400);
});
test('invalid uploads are rejected', async () => {
  const form = new FormData();
  form.set(
    'file',
    new Blob(['<svg onload="alert(1)"/>'], { type: 'image/svg+xml' }),
    'bad.svg',
  );
  const response = await fetch(origin + '/api/assets', {
    method: 'POST',
    headers: { Origin: origin, Cookie: testCookie },
    body: form,
  });
  assert.equal(response.status, 400);
});

test('a valid photograph larger than the framework default reaches image storage', async () => {
  const bytes = await readFile(
    new URL('../public/assets/long-table.jpg', import.meta.url),
  );
  assert.ok(bytes.length > 1024 * 1024 && bytes.length < 10000000);
  const form = new FormData();
  form.set(
    'file',
    new Blob([bytes], { type: 'image/jpeg' }),
    'Upload verification.jpg',
  );
  const response = await fetch(origin + '/api/assets', {
    method: 'POST',
    headers: { Origin: origin, Cookie: testCookie },
    body: form,
  });
  assert.equal(response.status, 201);
  const asset = await response.json();
  const stored = await fetch(origin + asset.url, {
    headers: { Cookie: testCookie },
  });
  assert.equal(stored.status, 200);
  assert.equal(stored.headers.get('content-type'), 'image/jpeg');
  assert.equal((await stored.arrayBuffer()).byteLength, bytes.length);
});

test('new campaign identities, typography, pins and archives survive independent saves', async () => {
  const draft = {
    ...blankCampaign('Editor API QA', creationGroup.id),
    brief: 'An event for save verification',
    archived: true,
  };
  const first = await (await call('/api/campaigns', 'POST', draft)).json();
  const second = await (await call('/api/campaigns', 'POST', draft)).json();
  assert.notEqual(first.id, second.id);
  assert.notEqual(first.id, 'draft');
  const update = {
    ...first,
    pinned: true,
    archived: true,
    document: {
      ...first.document,
      layers: [
        {
          id: 'headline',
          name: 'Headline',
          role: 'title',
          type: 'text',
          text: 'Independent campaign',
          font: 'pixel-line',
          x: 0.1,
          y: 0.2,
          width: 0.8,
          height: 0.3,
          color: '#111111',
        },
      ],
    },
  };
  const savedResponse = await call('/api/campaigns/' + first.id, 'PUT', update);
  assert.equal(savedResponse.status, 200);
  const untouched = await (await call('/api/campaigns/' + second.id)).json();
  assert.deepEqual(untouched.document.layers, []);
  const saved = await (await call('/api/campaigns/' + first.id)).json();
  assert.equal(saved.document.layers[0].font, 'pixel-line');
  assert.equal(saved.pinned, true);
  const list = await (await call('/api/campaigns')).json();
  assert.equal(list.find((row) => row.id === first.id).pinned, 1);
  assert.equal(list.find((row) => row.id === first.id).archived, 1);
});

test('campaign folders retain independent designs and reject stale campaign edits', async () => {
  const response = await call('/api/campaign-groups', 'POST', {
    name: 'Workspace API verification',
    brandBrief: 'Clear editorial typography.',
  });
  assert.equal(response.status, 201);
  const group = await response.json();
  const firstResponse = await call('/api/designs', 'POST', {
    ...blankCampaign('Workspace first', group.id),
    archived: true,
    messages: [
      { id: 'first-message', role: 'user', text: 'First design conversation' },
    ],
    composerDraft: 'Unsent first prompt',
  });
  assert.equal(firstResponse.status, 201);
  const first = await firstResponse.json();
  const second = await (
    await call('/api/designs', 'POST', {
      ...blankCampaign('Workspace second', group.id),
      brief: 'An independent second event',
      archived: true,
    })
  ).json();
  assert.notEqual(first.id, second.id);
  assert.equal(first.campaignId, group.id);
  const updateResponse = await call('/api/designs/' + first.id, 'PUT', {
    ...first,
    composerDraft: 'Changed first draft',
    settled: true,
    attachments: [{ url: '/api/assets/verified-upload', name: 'Reference' }],
  });
  assert.equal(updateResponse.status, 200);
  const untouched = await (await call('/api/designs/' + second.id)).json();
  assert.deepEqual(untouched.messages, []);
  assert.equal(untouched.composerDraft, undefined);
  const refreshed = await (await call('/api/designs/' + first.id)).json();
  assert.equal(refreshed.composerDraft, 'Changed first draft');
  assert.equal(refreshed.settled, true);
  assert.equal(refreshed.attachments[0].name, 'Reference');
  assert.equal(refreshed.messages[0].text, 'First design conversation');
  const archived = { ...group, archived: true };
  assert.equal(
    (await call('/api/campaign-groups/' + group.id, 'PUT', archived)).status,
    409,
  );
  const renamed = { ...group, name: 'Renamed organization' };
  assert.equal(
    (await call('/api/campaign-groups/' + group.id, 'PUT', renamed)).status,
    200,
  );
  assert.equal(
    (await call('/api/campaign-groups/' + group.id, 'PUT', renamed)).status,
    409,
  );
  assert.equal(
    (
      await call(
        '/api/designs',
        'POST',
        blankCampaign('Invalid new design', group.id),
      )
    ).status,
    400,
  );
  const index = await (await call('/api/workspace')).json();
  assert.equal(index.campaigns.find((g) => g.id === group.id).archived, false);
  assert.equal(index.designs.find((d) => d.id === first.id).settled, 1);
  assert.deepEqual(
    index.designs
      .filter((d) => d.campaignId === group.id)
      .map((d) => d.id)
      .sort((a, b) => a.localeCompare(b)),
    [first.id, second.id].sort((a, b) => a.localeCompare(b)),
  );
});
