import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { sampleCampaign } from '../lib/document.ts';
import { testCookie, teamCookie, ownerEmail } from './fixtures/api-session.mjs';

const origin = process.env.IRSAL_TEST_ORIGIN ?? 'http://localhost:3000';
test('Google OAuth uses PKCE and a protected state cookie; unsolicited callbacks cannot create a session', async () => {
  const start = await fetch(origin + '/api/auth/google', {
    redirect: 'manual',
  });
  assert.equal(start.status, 302);
  const authorization = new URL(start.headers.get('location'));
  assert.equal(authorization.origin, 'https://api.workos.com');
  assert.equal(authorization.searchParams.get('provider'), 'GoogleOAuth');
  assert.equal(authorization.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(authorization.searchParams.get('state'));
  assert.match(
    start.headers.get('set-cookie'),
    /HttpOnly; SameSite=Lax; Max-Age=600/,
  );
  const callback = await fetch(
    origin + '/api/auth/callback?code=fake&state=fake',
    { redirect: 'manual' },
  );
  assert.equal(callback.status, 303);
  assert.equal(
    new URL(callback.headers.get('location')).searchParams.get('auth_error'),
    'sign_in_failed',
  );
  assert.doesNotMatch(callback.headers.get('set-cookie'), /irsal-session=.+/);
});
async function call(path, cookie = '', method = 'GET', body) {
  return fetch(origin + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Origin: origin,
      Cookie: cookie,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

test('every studio API rejects unauthenticated requests before processing data or invoking services', async () => {
  for (const path of [
    '/api/status',
    '/api/workspace',
    '/api/designs',
    '/api/campaigns',
    '/api/accounts',
    '/api/auth/profile',
    '/api/designs/unknown',
    '/api/campaign-groups/unknown',
    '/api/campaigns/unknown/revisions',
    '/api/assets/aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
  ]) {
    assert.equal((await call(path)).status, 401, path);
    assert.equal(
      (await call(path, 'irsal-session=tampered')).status,
      401,
      path + ' tampered cookie',
    );
  }
  for (const path of [
    '/api/assets',
    '/api/designs',
    '/api/campaign-groups',
    '/api/captions',
    '/api/generate',
    '/api/generate/formats',
    '/api/generate/select',
    '/api/generate/review',
    '/api/publish',
    '/api/accounts',
    '/api/auth/profile/verify',
    '/api/auth/profile/mfa',
    '/api/auth/profile/email',
  ])
    assert.equal((await call(path, '', 'POST', {})).status, 401, path);
});

test('unapproved emails receive only the access-denied error and no session', async () => {
  for (const path of ['sign-in', 'verify']) {
    const response = await call('/api/auth/' + path, '', 'POST', {
      email: 'unapproved@example.com',
      code: '123456',
    });
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), {
      error: 'You do not have access.',
    });
    assert.equal(response.headers.get('set-cookie'), null);
  }
  const anonymous = await call('/api/auth/session');
  assert.deepEqual(await anonymous.json(), { user: null });
});

test('both approved WorkOS sessions work and designs, folders, revisions, and images stay private', async () => {
  assert.ok(
    testCookie && teamCookie && ownerEmail,
    'Supply owner and team WorkOS session cookie files and IRSAL_TEST_OWNER_EMAIL for this isolated server.',
  );
  for (const [cookie, email] of [
    [testCookie, ownerEmail],
    [teamCookie, 'team@irsal.ai'],
  ]) {
    const response = await call('/api/auth/session', cookie);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).user.email, email);
  }
  const groupResponse = await call('/api/campaign-groups', testCookie, 'POST', {
    name: '[QA auth] Private folder',
  });
  assert.equal(groupResponse.status, 201);
  const group = await groupResponse.json();
  const designResponse = await call('/api/designs', testCookie, 'POST', {
    ...sampleCampaign(),
    name: '[QA auth] Private design',
    campaignId: group.id,
  });
  assert.equal(designResponse.status, 201);
  const design = await designResponse.json();
  let teamGroup;
  try {
    assert.equal(
      (await call('/api/designs/' + design.id, testCookie)).status,
      200,
    );
    assert.equal(
      (await call('/api/designs/' + design.id, teamCookie)).status,
      404,
    );
    assert.equal(
      (await call('/api/campaigns/' + design.id, teamCookie)).status,
      404,
    );
    assert.equal(
      (await call('/api/campaign-groups/' + group.id, teamCookie)).status,
      404,
    );
    assert.equal(
      (
        await call('/api/designs/' + design.id, teamCookie, 'PUT', {
          ...design,
          name: 'Stolen',
        })
      ).status,
      404,
    );
    assert.ok(
      (await call('/api/campaign-groups/' + group.id, teamCookie, 'PUT', group))
        .status >= 400,
    );
    assert.ok(
      (
        await call('/api/campaign-groups/' + group.id, teamCookie, 'DELETE', {
          revision: group.revision,
          deleteDesigns: true,
        })
      ).status >= 400,
    );
    assert.ok(
      (
        await call('/api/designs/' + design.id, teamCookie, 'DELETE', {
          revision: design.revision,
        })
      ).status >= 400,
    );
    assert.deepEqual(
      await (
        await call('/api/campaigns/' + design.id + '/revisions', teamCookie)
      ).json(),
      [],
    );
    const workspace = await (await call('/api/workspace', teamCookie)).json();
    assert.equal(JSON.stringify(workspace).includes(design.id), false);
    assert.equal(JSON.stringify(workspace).includes(group.id), false);
    assert.ok(
      (
        await call('/api/designs', teamCookie, 'POST', {
          ...sampleCampaign(),
          campaignId: group.id,
        })
      ).status >= 400,
    );

    const bytes = await readFile(
      new URL('../public/assets/long-table.jpg', import.meta.url),
    );
    const form = new FormData();
    form.set('file', new Blob([bytes], { type: 'image/jpeg' }), 'private.jpg');
    const uploaded = await fetch(origin + '/api/assets', {
      method: 'POST',
      headers: { Origin: origin, Cookie: testCookie },
      body: form,
    });
    assert.equal(uploaded.status, 201);
    const asset = await uploaded.json();
    const ownImage = await call(asset.url, testCookie);
    assert.equal(ownImage.status, 200);
    assert.match(ownImage.headers.get('cache-control'), /no-store/);
    assert.equal((await call(asset.url, teamCookie)).status, 404);
    const stolen = {
      ...sampleCampaign(),
      attachments: [{ url: asset.url, name: 'Stolen image' }],
    };
    assert.equal(
      (await call('/api/designs', teamCookie, 'POST', stolen)).status,
      404,
    );
    for (const path of [
      '/api/generate',
      '/api/generate/formats',
      '/api/generate/review',
      '/api/generate/select',
      '/api/captions',
    ])
      assert.equal(
        (await call(path, teamCookie, 'POST', { nested: { src: asset.url } }))
          .status,
        404,
        path + ' asset privacy',
      );
    const stillOwned = await (
      await call('/api/designs/' + design.id, testCookie)
    ).json();
    assert.equal(stillOwned.name, design.name);
    assert.equal(stillOwned.revision, design.revision);
    const teamGroupResponse = await call(
      '/api/campaign-groups',
      teamCookie,
      'POST',
      {
        name: '[QA auth] Team campaign',
      },
    );
    assert.equal(teamGroupResponse.status, 201);
    teamGroup = await teamGroupResponse.json();
    const teamDesign = await call('/api/designs', teamCookie, 'POST', {
      ...sampleCampaign(),
      name: '[QA auth] Team design',
      campaignId: teamGroup.id,
    });
    assert.equal(teamDesign.status, 201);
    const independent = await teamDesign.json();
    assert.equal(
      (await call('/api/designs/' + independent.id, testCookie)).status,
      404,
    );
    assert.equal(
      (
        await call('/api/designs/' + independent.id, teamCookie, 'DELETE', {
          revision: independent.revision,
        })
      ).status,
      200,
    );
  } finally {
    if (teamGroup)
      await call('/api/campaign-groups/' + teamGroup.id, teamCookie, 'DELETE', {
        revision: teamGroup.revision,
        deleteDesigns: true,
      });
    await call('/api/campaign-groups/' + group.id, testCookie, 'DELETE', {
      revision: group.revision,
      deleteDesigns: true,
    });
  }
});
