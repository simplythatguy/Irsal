import test from 'node:test';
import assert from 'node:assert/strict';
import { blankCampaign, sampleCampaign } from '../lib/document.ts';
import { addCanvas } from '../lib/canvases.ts';
import { testCookie } from './fixtures/api-session.mjs';
const origin = process.env.IRSAL_TEST_ORIGIN ?? 'http://localhost:3000';
async function call(path, method = 'GET', body, requestOrigin = origin) {
  return fetch(origin + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Origin: requestOrigin,
      Cookie: testCookie,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}
async function createDesign(campaignId, draft = sampleCampaign()) {
  const response = await call('/api/designs', 'POST', {
    ...draft,
    campaignId,
    name: '[QA refinement] ' + crypto.randomUUID(),
  });
  assert.equal(response.status, 201, await response.clone().text());
  return response.json();
}
async function createGroup() {
  const response = await call('/api/campaign-groups', 'POST', {
    name: '[QA refinement] ' + crypto.randomUUID(),
  });
  assert.equal(response.status, 201);
  return response.json();
}
async function cleanupDesign(id) {
  const response = await call('/api/designs/' + id);
  if (response.ok) {
    const design = await response.json();
    assert.ok(design.name.startsWith('[QA refinement]'));
    await call('/api/designs/' + id, 'DELETE', { revision: design.revision });
  }
}
async function cleanupGroup(id) {
  const response = await call('/api/campaign-groups/' + id);
  if (response.ok) {
    const group = await response.json();
    assert.ok(group.name.startsWith('[QA refinement]'));
    await call('/api/campaign-groups/' + id, 'DELETE', {
      revision: group.revision,
      deleteDesigns: true,
    });
  }
}

test('canvas edits persist, invalid secondary assets are rejected, and design deletion rejects stale or cross-origin requests', async () => {
  const source = addCanvas(sampleCampaign(), 'main', 'story', true, 'second');
  const group = await createGroup();
  const design = await createDesign(group.id, source);
  try {
    const saved = await (await call('/api/designs/' + design.id)).json();
    assert.equal(saved.canvases.length, 2);
    assert.equal(saved.canvasFormat, 'story');
    const invalid = structuredClone(saved);
    invalid.canvases[0].document.layers[0].src = 'javascript:alert(1)';
    assert.ok(
      (await call('/api/designs/' + design.id, 'PUT', invalid)).status >= 400,
    );
    assert.equal(
      (
        await call('/api/designs/' + design.id, 'DELETE', {
          revision: saved.revision + 1,
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await call(
          '/api/designs/' + design.id,
          'DELETE',
          { revision: saved.revision },
          'https://another.example',
        )
      ).status,
      403,
    );
    assert.equal((await call('/api/designs/' + design.id)).status, 200);
    assert.equal(
      (
        await call('/api/designs/' + design.id, 'DELETE', {
          revision: saved.revision,
        })
      ).status,
      200,
    );
    assert.equal((await call('/api/designs/' + design.id)).status, 404);
  } finally {
    await cleanupDesign(design.id);
    await cleanupGroup(group.id);
  }
});

test('campaign deletion always removes its designs, and stale requests leave both untouched', async () => {
  const group = await createGroup();
  const design = await createDesign(group.id, {
    ...blankCampaign(),
    composerDraft: 'A draft for deletion verification',
  });
  try {
    assert.equal(
      (
        await call('/api/campaign-groups/' + group.id, 'DELETE', {
          revision: group.revision + 1,
          deleteDesigns: true,
        })
      ).status,
      409,
    );
    assert.equal(
      (await (await call('/api/designs/' + design.id)).json()).campaignId,
      group.id,
    );
    assert.equal(
      (
        await call('/api/campaign-groups/' + group.id, 'DELETE', {
          revision: group.revision,
          deleteDesigns: false,
        })
      ).status,
      200,
    );
    assert.equal((await call('/api/designs/' + design.id)).status, 404);
    assert.deepEqual(
      await (await call('/api/campaigns/' + design.id + '/revisions')).json(),
      [],
    );
    assert.equal((await call('/api/campaign-groups/' + group.id)).status, 404);
    const index = await (await call('/api/workspace')).json();
    assert.equal(
      index.designs.some((row) => row.id === design.id),
      false,
    );
  } finally {
    await cleanupDesign(design.id);
    await cleanupGroup(group.id);
  }
});

test('explicit campaign deletion removes all of its designs and revision history', async () => {
  const group = await createGroup();
  const first = await createDesign(group.id);
  const second = await createDesign(group.id);
  try {
    const response = await call('/api/campaign-groups/' + group.id, 'DELETE', {
      revision: group.revision,
    });
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal((await response.json()).designs, 2);
    for (const design of [first, second]) {
      assert.equal((await call('/api/designs/' + design.id)).status, 404);
      assert.deepEqual(
        await (await call('/api/campaigns/' + design.id + '/revisions')).json(),
        [],
      );
    }
  } finally {
    await cleanupDesign(first.id);
    await cleanupDesign(second.id);
    await cleanupGroup(group.id);
  }
});
