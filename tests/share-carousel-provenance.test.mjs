import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { state, carousel } from './fixtures/share-carousel-transport.mjs';
registerHooks({
  resolve(s, context, next) {
    const url = s.startsWith('@/')
      ? new URL('../' + s.slice(2), import.meta.url)
      : s.startsWith('.')
        ? new URL(s, context.parentURL)
        : null;
    if (url) {
      if (!extname(url.pathname)) url.pathname += '.ts';
      if (
        ['server', 'auth', 'social', 'openai-structured'].some((name) =>
          url.pathname.endsWith('/lib/' + name + '.ts'),
        )
      )
        return {
          url: new URL(
            './fixtures/share-carousel-transport.mjs',
            import.meta.url,
          ).href,
          shortCircuit: true,
        };
      if (existsSync(fileURLToPath(url)))
        return { url: url.href, shortCircuit: true };
    }
    return next(s, context);
  },
});
const { blankCampaign } = await import('../lib/document.ts');
const { PostgresDatabase } = await import('../lib/postgres.ts');
const { runAsUser } = await import('../lib/request-user.ts');
const {
  readSharePosterOrigins,
  shareCarouselMetadata,
  distinctSharePosterFamilies,
} = await import('../lib/share-carousel-provenance.ts');
const { POST } = await import('../app/api/social/carousel/route.ts');
const owner = {
  id: 'owner',
  email: 'owner@example.test',
  workosId: 'workos_owner',
};
function setup(t) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw Error('No provider calls are permitted');
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
    state.db = null;
  });
  const base = blankCampaign();
  const purposes = [
    'Announcement for the library workshop',
    'Program and workshop session timetable',
    'Reminder to attend the library workshop',
  ];
  const posters = purposes.map((purpose, i) => ({
    id: crypto.randomUUID(),
    name: 'Design ' + (i + 1),
    format: 'square',
    document: {
      ...base.document,
      layers: [
        {
          id: 'complete-image',
          type: 'image',
          name: 'Poster',
          role: 'artwork',
          x: 0,
          y: 0,
          width: 1,
          height: 1,
          color: '#FFFFFF',
          src: '/api/assets/private-poster',
        },
      ],
    },
    generation: {
      pipeline: 'image-chat-v1',
      timings: {},
      jobId: crypto.randomUUID(),
    },
  }));
  const event = {
    ...base,
    id: crypto.randomUUID(),
    revision: 3,
    campaignId: crypto.randomUUID(),
    canvases: posters,
    activeCanvasId: posters[0].id,
    canvasFormat: 'square',
    document: posters[0].document,
    generation: posters[0].generation,
  };
  const rows = posters.map((p, i) => ({
    id: p.generation.jobId,
    design_id: event.id,
    owner_id: owner.id,
    kind: 'design',
    input_id: p.id,
    target_id: p.id,
    result_id: null,
    brief: purposes[i],
    user_text: 'Please make: ' + purposes[i],
    comments: '',
  }));
  const queries = [];
  state.env = {};
  state.limits = [];
  state.db = new PostgresDatabase({
    query: async ({ text, values }) => {
      queries.push({ text, values });
      let data;
      if (text.includes('FROM campaigns')) {
        assert.match(text, /id=\$1 AND owner_id=\$2 AND revision=\$3/);
        data =
          values[0] === event.id &&
          values[1] === owner.id &&
          values[2] === event.revision
            ? [{ payload: event }]
            : [];
      } else {
        assert.match(
          text,
          /FROM generation_jobs j WHERE j.owner_id=\$1 AND j.design_id=\$2 AND j.status='succeeded'/,
        );
        assert.match(text, /LIMIT 12/);
        assert.doesNotMatch(text, /result_payload|UPDATE|DELETE|INSERT/);
        assert.match(text, /left\(j.request_payload->>'brief',3001\)/);
        data = rows.filter(
          (r) =>
            r.owner_id === values[0] &&
            r.design_id === values[1] &&
            values.slice(2).includes(r.id),
        );
      }
      return { rows: data, rowCount: data.length };
    },
    transaction: async () => {
      throw Error('No database transactions are allowed');
    },
  });
  carousel.accounts = [
    {
      id: 'account',
      platform: 'instagram',
      provider: 'zernio',
      status: 'active',
    },
  ];
  carousel.calls = [];
  carousel.select = () => [];
  const post = async (body = {}, asOwner = owner) => {
    const request = new Request('https://irsal.test/api/social/carousel', {
      method: 'POST',
      headers: {
        Origin: 'https://irsal.test',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        eventId: event.id,
        revision: event.revision,
        accountId: 'account',
        ...body,
      }),
    });
    const response = asOwner
      ? await runAsUser(asOwner, () => POST(request))
      : await POST(request);
    return { status: response.status, body: await response.json() };
  };
  return { event, rows, queries, post, purposes };
}
test('generic posters supply exact saved originating purpose for narrative inference without pixels/completion prose', async (t) => {
  const f = setup(t);
  carousel.select = ({ posters }) =>
    ['Announcement', 'Program', 'Reminder'].map(
      (purpose) =>
        posters.find((p) => p.origin.generationRequest.startsWith(purpose)).id,
    );
  const result = await f.post();
  assert.equal(result.status, 200);
  assert.deepEqual(
    result.body.canvasIds,
    f.event.canvases.map((c) => c.id),
  );
  const metadata = carousel.calls[0];
  assert.equal(
    metadata.input.posters[1].origin.originalUserMessage,
    'Please make: ' + f.purposes[1],
  );
  assert.equal(metadata.input.posters[1].evidence, 'requested_purpose_only');
  assert.match(metadata.guide, /NOT verified poster pixels/);
  assert.doesNotMatch(
    JSON.stringify(metadata.input),
    /private-poster|document|layers|Your design is ready/,
  );
  assert.equal(f.queries.length, 2);
});
test('manual groups retain exact saved order before querying provenance or invoking inference; multiple groups require choice', async (t) => {
  const f = setup(t);
  const group = {
    id: crypto.randomUUID(),
    name: 'Exact narrative',
    canvasIds: f.event.canvases.map((c) => c.id).reverse(),
  };
  f.event.carouselGroups = [group];
  assert.deepEqual((await f.post()).body, {
    canvasIds: group.canvasIds,
    groupId: group.id,
  });
  assert.equal(f.queries.length, 1);
  assert.equal(carousel.calls.length, 0);
  f.event.carouselGroups.push({
    ...group,
    id: crypto.randomUUID(),
    name: 'Other group',
  });
  assert.deepEqual((await f.post()).body, {
    canvasIds: [],
    needsGroupChoice: true,
  });
  assert.equal(carousel.calls.length, 0);
});
test('formats are identified separately from independent edits; inferred duplicate format families are rejected', async (t) => {
  const f = setup(t);
  const source = f.event.canvases[0],
    format = f.event.canvases[1],
    independent = f.event.canvases[2];
  format.sourceCanvasId = source.id;
  f.rows[1] = {
    ...f.rows[1],
    kind: 'format',
    input_id: source.id,
    brief: 'Adapt the saved source to this size',
  };
  f.rows[2] = {
    ...f.rows[2],
    input_id: source.id,
    target_id: source.id,
    result_id: independent.id,
  };
  const origins = await readSharePosterOrigins(state.db, owner.id, f.event);
  assert.equal(origins.get(format.id).kind, 'format_variant');
  assert.equal(origins.get(independent.id).kind, 'independent_poster');
  assert.equal(origins.get(independent.id).sourceCanvasId, source.id);
  assert.equal(
    distinctSharePosterFamilies([source.id, independent.id], origins),
    true,
  );
  assert.equal(
    distinctSharePosterFamilies([source.id, format.id], origins),
    false,
  );
  carousel.select = () => [source.id, format.id];
  assert.equal((await f.post()).status, 502);
  carousel.select = () => [source.id, independent.id];
  assert.equal((await f.post()).status, 200);
});
test('unretained, foreign or mismatched job associations fall back manually for generic legacy posters', async (t) => {
  const f = setup(t);
  f.rows[0].owner_id = 'foreign-owner';
  f.rows[1].target_id = 'another-poster';
  f.rows[2].design_id = crypto.randomUUID();
  const result = await f.post();
  assert.deepEqual(result.body, { canvasIds: [] });
  assert.equal(carousel.calls.length, 0);
  assert.deepEqual(
    shareCarouselMetadata(f.event.canvases, new Map()).map((p) => p.origin),
    [null, null, null],
  );
  f.rows.splice(0);
  assert.deepEqual((await f.post()).body, { canvasIds: [] });
});
test('provenance excludes unknown result associations and bounds each text field without rewriting the Event', async (t) => {
  const f = setup(t);
  const before = structuredClone(f.event);
  f.rows[0].brief = 'A'.repeat(5000);
  f.rows[0].user_text = 'B'.repeat(6000);
  f.rows[0].comments = 'C'.repeat(4000);
  const origins = await readSharePosterOrigins(state.db, owner.id, f.event);
  const first = origins.get(f.event.canvases[0].id);
  assert.equal(first.generationRequest.length, 3000);
  assert.equal(first.originalUserMessage.length, 3000);
  assert.equal(first.requestedComments.length, 3000);
  assert.equal(first.textTruncated, true);
  assert.deepEqual(f.event, before);
  const count = f.queries.length;
  const without = {
    ...f.event,
    generation: undefined,
    canvases: f.event.canvases.map((c) => ({ ...c, generation: undefined })),
  };
  assert.equal(
    (await readSharePosterOrigins(state.db, owner.id, without)).size,
    0,
  );
  assert.equal(f.queries.length, count);
});
test('endpoint requires owned Event revision/account and rejects duplicate, foreign and singleton model selections', async (t) => {
  const f = setup(t);
  assert.equal((await f.post({}, null)).status, 401);
  assert.equal(
    (await f.post({}, { ...owner, id: 'another-owner' })).status,
    409,
  );
  assert.equal((await f.post({ revision: 2 })).status, 409);
  assert.equal((await f.post({ accountId: 'foreign-account' })).status, 404);
  assert.equal(carousel.calls.length, 0);
  for (const ids of [
    [f.event.canvases[0].id],
    [f.event.canvases[0].id, f.event.canvases[0].id],
    ['foreign', f.event.canvases[0].id],
  ]) {
    carousel.select = () => ids;
    assert.equal((await f.post()).status, 502);
  }
});
