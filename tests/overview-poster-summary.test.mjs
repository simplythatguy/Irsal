import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { blankCampaign } from '../lib/document.ts';
import {
  addCanvas,
  eventPosterCanvas,
  eventPosterThumbnail,
  selectCanvas,
  syncCanvases,
} from '../lib/canvases.ts';
import { withSubmittedDesign } from '../lib/workspace.ts';
import { campaignSchema } from '../lib/validation.ts';
import { migrate } from '../scripts/migrate-postgres.mjs';

const migrationName = '0021_overview_poster_summary.sql';
const migrationDirectory = new URL('../db/postgres/', import.meta.url);
const migration = await readFile(
  new URL(migrationName, migrationDirectory),
  'utf8',
);
const completionMigration = await readFile(
  new URL('0022_overview_poster_completion.sql', migrationDirectory),
  'utf8',
);

function poster(src, format = 'portrait', background = '#ffffff') {
  const layer = {
    id: 'poster',
    name: 'Poster',
    type: 'image',
    role: 'artwork',
    x: 0,
    y: 0,
    width: 1,
    height: 1,
    color: '#ffffff',
    src,
  };
  return {
    version: 1,
    renderMode: 'image',
    background,
    layers: [layer],
    overrides: { [format]: [layer] },
  };
}

function event(overrides = {}) {
  return {
    ...blankCampaign('Event', 'organization'),
    id: 'event',
    revision: 7,
    updatedAt: '2026-10-13T12:00:00.000Z',
    brief: 'Event announcement',
    ...overrides,
  };
}

const oldDocument = poster('/api/assets/old.png', 'portrait', '#111111');
const newestDocument = poster('/api/assets/latest.png', 'story', '#222222');
const emptyDocument = blankCampaign().document;
const scenarios = [
  {
    name: 'implicit legacy canvas with current complete-image layers',
    campaign: event({ document: oldDocument }),
    thumbnail: '/api/assets/old.png',
    background: '#111111',
  },
  {
    name: 'empty canvas array retains the implicit main poster',
    campaign: event({ document: oldDocument, canvases: [] }),
    thumbnail: '/api/assets/old.png',
    background: '#111111',
  },
  {
    name: 'older active selection and empty trailing canvas retain latest saved poster',
    campaign: event({
      document: oldDocument,
      activeCanvasId: 'old',
      canvases: [
        { id: 'old', name: 'Old', format: 'portrait', document: oldDocument },
        { id: 'new', name: 'New', format: 'story', document: newestDocument },
        {
          id: 'empty',
          name: 'Empty',
          format: 'square',
          document: emptyDocument,
        },
      ],
    }),
    thumbnail: '/api/assets/latest.png',
    background: '#222222',
  },
  {
    name: 'the current active document supersedes its stale saved canvas',
    campaign: event({
      document: newestDocument,
      activeCanvasId: 'new',
      canvasFormat: 'story',
      canvases: [
        { id: 'old', name: 'Old', format: 'portrait', document: oldDocument },
        { id: 'new', name: 'New', format: 'square', document: oldDocument },
      ],
    }),
    thumbnail: '/api/assets/latest.png',
    background: '#222222',
  },
  {
    name: 'missing active ID overlays the first canvas without hiding a newer poster',
    campaign: event({
      document: oldDocument,
      canvases: [
        { id: 'old', name: 'Old', format: 'portrait', document: emptyDocument },
        { id: 'new', name: 'New', format: 'story', document: newestDocument },
      ],
    }),
    thumbnail: '/api/assets/latest.png',
    background: '#222222',
  },
  {
    name: 'the displayed format override supplies the complete image',
    campaign: event({
      canvasFormat: 'landscape',
      document: {
        ...oldDocument,
        overrides: {
          landscape: [
            { id: 'poster', type: 'image', src: '/api/assets/wide.png' },
          ],
        },
      },
    }),
    thumbnail: '/api/assets/wide.png',
    background: '#111111',
  },
  {
    name: 'current image layer takes precedence over retired artwork metadata',
    campaign: event({
      document: {
        ...oldDocument,
        artDirection: { artworkUrl: '/api/assets/retired.png' },
      },
    }),
    thumbnail: '/api/assets/old.png',
    background: '#111111',
  },
  {
    name: 'legacy layered poster retains its artwork thumbnail',
    campaign: event({
      document: {
        ...emptyDocument,
        layers: [{ id: 'title', type: 'text', text: 'Legacy' }],
        artDirection: { artworkUrl: '/api/assets/legacy.png' },
      },
    }),
    thumbnail: '/api/assets/legacy.png',
    background: emptyDocument.background,
  },
  {
    name: 'empty event clears obsolete thumbnails',
    campaign: event(),
    thumbnail: null,
    background: emptyDocument.background,
  },
  {
    name: 'completion time outranks a later canvas and an unfinished timestamp',
    campaign: event({
      document: oldDocument,
      activeCanvasId: 'old',
      generation: {
        pipeline: 'image-chat',
        timings: {},
        completedAt: '2026-10-13T12:00:02.000Z',
      },
      canvases: [
        { id: 'old', name: 'Old', format: 'portrait', document: oldDocument },
        {
          id: 'new',
          name: 'New',
          format: 'story',
          document: newestDocument,
          generation: {
            pipeline: 'image-chat',
            timings: {},
            completedAt: '2026-10-13T12:00:01.000Z',
          },
        },
        {
          id: 'empty',
          name: 'Empty',
          format: 'square',
          document: emptyDocument,
          generation: {
            pipeline: 'image-chat',
            timings: {},
            completedAt: '2026-10-13T12:00:03.000Z',
          },
        },
      ],
    }),
    thumbnail: '/api/assets/old.png',
    background: '#111111',
  },
];

test('stored summaries and immediate workspace updates select the same latest poster', async () => {
  const pg = new PGlite({ extensions: { pg_trgm } });
  try {
    await pg.exec(
      await readFile(new URL('0000_initial.sql', migrationDirectory), 'utf8'),
    );
    await pg.exec(migration);
    await pg.exec(completionMigration);
    await pg.exec(
      "INSERT INTO studio_users(id,email,workos_id) VALUES('owner','owner@example.test','workos_owner')",
    );
    for (const { name, campaign, thumbnail, background } of scenarios) {
      const before = structuredClone(campaign);
      const local = withSubmittedDesign(
        {
          campaigns: [],
          designs: [
            {
              id: campaign.id,
              thumbnail: '/api/assets/stale.png',
              background: '#badbad',
            },
          ],
        },
        campaign,
      ).designs[0];
      await pg.query(
        "INSERT INTO campaigns(id,owner_id,name,payload,revision,updated_at) VALUES('event','owner','Event',$1,7,'2026-10-13') ON CONFLICT(id) DO UPDATE SET payload=EXCLUDED.payload",
        [JSON.stringify(campaign)],
      );
      const sql = (
        await pg.query("SELECT summary FROM campaigns WHERE owner_id='owner'")
      ).rows[0].summary;
      assert.equal(eventPosterThumbnail(campaign), thumbnail, name);
      assert.equal(local.thumbnail, thumbnail, name);
      assert.equal(sql.thumbnail, thumbnail, name);
      assert.equal(local.background, background, name);
      assert.equal(sql.background, background, name);
      assert.equal(sql.draft, local.draft, name);
      assert.deepEqual(
        campaign,
        before,
        `${name}: preview cannot change active selection or source`,
      );
    }
    const selectedOlder = scenarios[2].campaign;
    assert.equal(eventPosterCanvas(selectedOlder).id, 'new');
    assert.equal(selectedOlder.activeCanvasId, 'old');
  } finally {
    await pg.close();
  }
});

test('a reserved empty canvas completed after a later poster becomes the preview through save and selection', async () => {
  const pg = new PGlite({ extensions: { pg_trgm } });
  try {
    await pg.exec(
      await readFile(new URL('0000_initial.sql', migrationDirectory), 'utf8'),
    );
    await pg.exec(migration);
    await pg.exec(
      "INSERT INTO studio_users(id,email,workos_id) VALUES('owner','owner@example.test','workos_owner')",
    );
    let campaign = addCanvas(
      event({ campaignId: null }),
      'main',
      'story',
      false,
      'later',
    );
    campaign = syncCanvases({
      ...campaign,
      document: newestDocument,
      generation: {
        pipeline: 'image-chat',
        timings: {},
        completedAt: '2026-10-13T12:00:01.000Z',
      },
    });
    assert.equal(eventPosterCanvas(campaign).id, 'later');
    campaign = selectCanvas(campaign, 'main');
    campaign = syncCanvases({
      ...campaign,
      document: oldDocument,
      generation: {
        pipeline: 'image-chat',
        timings: {},
        completedAt: '2026-10-13T12:00:02.000Z',
      },
    });
    assert.deepEqual(
      campaign.canvases.map((canvas) => canvas.id),
      ['main', 'later'],
    );
    assert.equal(eventPosterCanvas(campaign).id, 'main');
    const restored = selectCanvas(
      campaignSchema.parse(JSON.parse(JSON.stringify(campaign))),
      'later',
    );
    assert.equal(restored.activeCanvasId, 'later');
    assert.equal(eventPosterCanvas(restored).id, 'main');
    assert.equal(
      withSubmittedDesign({ campaigns: [], designs: [] }, restored).designs[0]
        .thumbnail,
      '/api/assets/old.png',
    );
    await pg.query(
      "INSERT INTO campaigns(id,owner_id,name,payload,updated_at) VALUES('event','owner','Event',$1,'2026-10-13')",
      [JSON.stringify(restored)],
    );
    assert.equal(
      (
        await pg.query(
          "SELECT summary->>'thumbnail' AS thumbnail FROM campaigns WHERE id='event'",
        )
      ).rows[0].thumbnail,
      '/api/assets/latest.png',
    );
    const beforeMigration = (
      await pg.query("SELECT payload,revision FROM campaigns WHERE id='event'")
    ).rows;
    await pg.exec(completionMigration);
    assert.deepEqual(
      (
        await pg.query(
          "SELECT payload,revision FROM campaigns WHERE id='event'",
        )
      ).rows,
      beforeMigration,
    );
    assert.equal(
      (
        await pg.query(
          "SELECT summary->>'thumbnail' AS thumbnail FROM campaigns WHERE id='event'",
        )
      ).rows[0].thumbnail,
      '/api/assets/old.png',
    );

    const tied = syncCanvases({
      ...restored,
      generation: {
        ...restored.generation,
        completedAt: '2026-10-13T12:00:02.000Z',
      },
    });
    assert.equal(eventPosterCanvas(tied).id, 'later');
    await pg.query("UPDATE campaigns SET payload=$1 WHERE id='event'", [
      JSON.stringify(tied),
    ]);
    assert.equal(
      (
        await pg.query(
          "SELECT summary->>'thumbnail' AS thumbnail FROM campaigns WHERE id='event'",
        )
      ).rows[0].thumbnail,
      '/api/assets/latest.png',
    );
  } finally {
    await pg.close();
  }
});

test('completion metadata accepts only canonical UTC millisecond timestamps and survives normalization', () => {
  const valid = {
    ...blankCampaign(),
    generation: {
      pipeline: 'image-chat',
      timings: {},
      completedAt: '2026-10-13T12:00:02.000Z',
    },
  };
  assert.equal(
    campaignSchema.parse(valid).generation.completedAt,
    valid.generation.completedAt,
  );
  for (const completedAt of [
    '2026-10-13',
    '2026-10-13T12:00:02Z',
    '2026-10-13T12:00:02.000+01:00',
    '2026-02-30T12:00:02.000Z',
    'not a date',
  ]) {
    assert.equal(
      campaignSchema.safeParse({
        ...valid,
        generation: { ...valid.generation, completedAt },
      }).success,
      false,
      completedAt,
    );
  }
});

test('ordered migration refreshes stored summaries while preserving payloads, ownership, history and guards', async () => {
  const pg = new PGlite({ extensions: { pg_trgm } });
  try {
    await pg.exec(
      'CREATE TABLE schema_migrations(name text PRIMARY KEY,sha256 text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now())',
    );
    for (const name of (await readdir(migrationDirectory))
      .filter((name) => name.endsWith('.sql') && name < migrationName)
      .sort()) {
      const sql = (
        await readFile(new URL(name, migrationDirectory), 'utf8')
      ).replace(/\r\n/g, '\n');
      await pg.exec(sql);
      await pg.query(
        'INSERT INTO schema_migrations(name,sha256) VALUES($1,$2)',
        [name, createHash('sha256').update(sql).digest('hex')],
      );
    }
    await pg.exec(
      "INSERT INTO studio_users(id,email,workos_id) VALUES('owner','owner@example.test','workos_owner'),('disabled','disabled@example.test','workos_disabled')",
    );
    for (const owner of ['owner', 'disabled']) {
      await pg.query(
        'INSERT INTO campaigns(id,owner_id,name,payload,revision,updated_at) VALUES($1,$2,$3,$4,7,$5)',
        [
          owner,
          owner,
          'Saved event',
          JSON.stringify(scenarios[2].campaign),
          '2026-10-13',
        ],
      );
      await pg.query(
        'INSERT INTO revisions(id,campaign_id,revision,payload,created_at) VALUES($1,$2,7,$3,$4)',
        [
          owner + '-r7',
          owner,
          JSON.stringify(scenarios[2].campaign),
          '2026-10-13',
        ],
      );
    }
    await pg.exec("UPDATE studio_users SET enabled=0 WHERE id='disabled'");
    const snapshot = async () => ({
      campaigns: (
        await pg.query(
          'SELECT id,owner_id,name,group_id,payload,revision,updated_at FROM campaigns ORDER BY id',
        )
      ).rows,
      revisions: (await pg.query('SELECT * FROM revisions ORDER BY id')).rows,
      owners: (await pg.query('SELECT * FROM studio_users ORDER BY id')).rows,
    });
    const before = await snapshot();
    assert.deepEqual(
      (
        await pg.query(
          "SELECT summary->>'thumbnail' AS thumbnail FROM campaigns",
        )
      ).rows,
      [{ thumbnail: null }, { thumbnail: null }],
    );
    const client = {
      query: (text, values) =>
        values
          ? pg.query(text, values)
          : pg.exec(text).then((results) => results.at(-1)),
    };
    await migrate(client);
    assert.deepEqual(await snapshot(), before);
    assert.deepEqual(
      (
        await pg.query(
          "SELECT owner_id,summary->>'thumbnail' AS thumbnail FROM campaigns ORDER BY owner_id",
        )
      ).rows,
      [
        { owner_id: 'disabled', thumbnail: '/api/assets/latest.png' },
        { owner_id: 'owner', thumbnail: '/api/assets/latest.png' },
      ],
    );
    assert.deepEqual(
      (
        await pg.query(
          "SELECT tgname,tgenabled FROM pg_trigger WHERE tgrelid='campaigns'::regclass AND NOT tgisinternal ORDER BY tgname",
        )
      ).rows,
      [
        { tgname: 'campaigns_enabled_owner', tgenabled: 'O' },
        { tgname: 'campaigns_payment_guard', tgenabled: 'O' },
      ],
    );
    await assert.rejects(
      pg.exec("UPDATE campaigns SET payload=payload WHERE owner_id='disabled'"),
      (error) => error.code === '42501',
    );
    const summaryBeforeReplay = (
      await pg.query('SELECT id,summary FROM campaigns ORDER BY id')
    ).rows;
    await migrate(client);
    assert.deepEqual(await snapshot(), before);
    assert.deepEqual(
      (await pg.query('SELECT id,summary FROM campaigns ORDER BY id')).rows,
      summaryBeforeReplay,
    );
  } finally {
    await pg.close();
  }
});

test('the stored summary shows the chosen poster, never an unchosen candidate, and a newer poster after the choice', async () => {
  const pg = new PGlite({ extensions: { pg_trgm } });
  try {
    const names = (await readdir(migrationDirectory)).filter((name) => name.endsWith('.sql')).sort();
    for (const name of names.filter((name) => name < '0023' || name.startsWith('0032')))
      await pg.exec(await readFile(new URL(name, migrationDirectory), 'utf8'));
    const canvas = (id, completedAt) => ({
      id,
      name: id,
      format: 'portrait',
      document: poster('/api/assets/' + id + '.png'),
      generation: { pipeline: 'image-chat-v1', timings: {}, completedAt },
    });
    const main = canvas('main', '2026-11-02T10:00:00.000Z');
    const pending = event({
      document: main.document,
      activeCanvasId: 'main',
      generation: main.generation,
      canvases: [main, canvas('c1', '2026-11-02T11:01:00.000Z'), canvas('c2', '2026-11-02T11:02:00.000Z')],
      posterChoice: { id: 'choice', canvasIds: ['c1', 'c2'], createdAt: '2026-11-02T11:00:00.000Z' },
      messages: [{ id: 'choice', role: 'assistant', text: '', posterChoice: true, canvasIds: ['c1', 'c2'] }],
    });
    const chosen = { ...pending, poster: { canvasId: 'c1', chosenAt: '2026-11-02T11:05:00.000Z' } };
    const edited = { ...chosen, canvases: [...chosen.canvases, canvas('edit', '2026-11-02T12:00:00.000Z')] };
    const summary = async (value) =>
      (await pg.query("SELECT irsal_design_summary($1::jsonb)->>'thumbnail' AS thumbnail", [JSON.stringify(value)])).rows[0]
        .thumbnail;
    for (const { value, id } of [
      { value: pending, id: 'main' },
      { value: chosen, id: 'c1' },
      { value: edited, id: 'edit' },
    ]) {
      assert.equal(await summary(value), `/api/assets/${id}.png`);
      assert.equal(eventPosterCanvas(value).id, id, 'the browser and the stored summary agree');
    }
  } finally {
    await pg.close();
  }
});
