import test from 'node:test';
import assert from 'node:assert/strict';
import { testDatabase } from './fixtures/postgres.mjs';
import { parameters } from '../lib/postgres.ts';
import {
  queueAccountDeletion,
  processAccountDeletions,
} from '../lib/account-deletion.ts';
import { accountDeletionSchema } from '../lib/account-deletion-policy.ts';
import { deleteCampaignGroup } from '../lib/campaign-group-deletion.ts';

test('PostgreSQL parameters preserve quotes and reject missing bindings', () => {
  assert.equal(
    parameters(`SELECT '?' AS "?",?,'it''s ?'`, 1),
    `SELECT '?' AS "?",$1,'it''s ?'`,
  );
  assert.throws(() => parameters('SELECT ?', 0));
});

test('PostgreSQL stores editable JSON, isolates owners, and rolls back failed batches', async () => {
  const { pg, db } = await testDatabase();
  try {
    await pg.exec(
      "INSERT INTO campaign_groups(id,owner_id,name,updated_at) VALUES('g','team','Team','2026-09-12')",
    );
    const payload = JSON.stringify({
      pinned: true,
      composerDraft: 'A private draft',
      document: { layers: [] },
      canvases: [{ document: { layers: [{ text: 'Editable' }] } }],
    });
    const insert = (id, owner, group = null) =>
      db
        .prepare(
          'INSERT INTO campaigns(id,owner_id,name,payload,group_id,updated_at) VALUES(?,?,?,?,?,?)',
        )
        .bind(id, owner, 'Design', payload, group, '2026-09-12');
    await assert.rejects(insert('wrong', 'owner', 'g').run());
    await insert('design', 'owner').run();
    const summary = await db
      .prepare(
        "SELECT (summary->>'draft')::integer AS draft,summary->>'preview' AS preview,payload::text FROM campaigns WHERE owner_id=?",
      )
      .bind('owner')
      .first();
    assert.equal(summary.draft, 0);
    assert.equal(summary.preview, 'A private draft');
    assert.equal(
      JSON.parse(summary.payload).canvases[0].document.layers[0].text,
      'Editable',
    );
    assert.equal(
      (
        await db
          .prepare('SELECT id FROM campaigns WHERE owner_id=?')
          .bind('team')
          .all()
      ).results.length,
      0,
    );
    await assert.rejects(
      db.batch([insert('rollback', 'owner'), insert('design', 'owner')]),
    );
    assert.equal(
      await db
        .prepare('SELECT id FROM campaigns WHERE id=?')
        .bind('rollback')
        .first(),
      null,
    );
  } finally {
    await pg.close();
  }
});

test('campaign deletion removes every owned design and revision without touching other campaigns', async () => {
  const { pg, db } = await testDatabase();
  try {
    await pg.exec(`INSERT INTO campaign_groups(id,owner_id,name,revision,updated_at) VALUES
      ('target','owner','Target',3,'2026-09-12'),
      ('other','owner','Other',1,'2026-09-12');
      INSERT INTO campaigns(id,owner_id,name,group_id,payload,revision,updated_at) VALUES
      ('first','owner','First','target','{"document":{"layers":[]}}',2,'2026-09-12'),
      ('second','owner','Second','target','{"document":{"layers":[]}}',1,'2026-09-12'),
      ('unrelated','owner','Unrelated','other','{"document":{"layers":[]}}',1,'2026-09-12');
      INSERT INTO revisions(id,campaign_id,revision,payload,created_at) VALUES
      ('first-r1','first',1,'{}','2026-09-12'),
      ('second-r1','second',1,'{}','2026-09-12'),
      ('unrelated-r1','unrelated',1,'{}','2026-09-12');
      INSERT INTO generation_jobs(id,request_id,owner_id,design_id,origin,request_payload,source_payload,consumed_at)
      VALUES('consumed','consumed-request','owner','first','http://localhost','{}','{}',now())`);

    assert.deepEqual(
      await deleteCampaignGroup(db, {
        id: 'target',
        ownerId: 'team',
        revision: 3,
      }),
      { status: 'conflict' },
    );
    assert.ok(
      await db
        .prepare(
          'SELECT id FROM campaign_groups WHERE id=? AND owner_id=? AND revision=?',
        )
        .bind('target', 'owner', 3)
        .first(),
    );
    assert.equal(
      (
        await db
          .prepare(
            "SELECT count(*)::integer AS count FROM campaigns WHERE group_id='target'",
          )
          .first()
      ).count,
      2,
    );
    assert.equal(
      (
        await db
          .prepare(
            "SELECT count(*)::integer AS count FROM revisions WHERE campaign_id IN ('first','second')",
          )
          .first()
      ).count,
      2,
    );
    assert.ok(
      await db
        .prepare(
          'SELECT id FROM generation_jobs WHERE id=? AND owner_id=? AND consumed_at IS NOT NULL',
        )
        .bind('consumed', 'owner')
        .first(),
    );

    assert.deepEqual(
      await deleteCampaignGroup(db, {
        id: 'target',
        ownerId: 'owner',
        revision: 2,
      }),
      { status: 'conflict' },
    );
    assert.equal(
      (
        await db
          .prepare(
            "SELECT count(*)::integer AS count FROM campaigns WHERE group_id='target'",
          )
          .first()
      ).count,
      2,
    );
    assert.ok(
      await db
        .prepare(
          'SELECT id FROM generation_jobs WHERE id=? AND owner_id=? AND consumed_at IS NOT NULL',
        )
        .bind('consumed', 'owner')
        .first(),
    );

    assert.deepEqual(
      await deleteCampaignGroup(db, {
        id: 'target',
        ownerId: 'owner',
        revision: 3,
      }),
      { status: 'deleted', designs: 2 },
    );
    assert.equal(
      (
        await db
          .prepare(
            "SELECT count(*)::integer AS count FROM campaigns WHERE id IN ('first','second')",
          )
          .first()
      ).count,
      0,
    );
    assert.equal(
      await db
        .prepare('SELECT id FROM generation_jobs WHERE id=?')
        .bind('consumed')
        .first(),
      null,
    );
    assert.equal(
      (
        await db
          .prepare(
            "SELECT count(*)::integer AS count FROM revisions WHERE campaign_id IN ('first','second')",
          )
          .first()
      ).count,
      0,
    );
    assert.ok(
      await db
        .prepare(
          'SELECT id FROM campaigns WHERE id=? AND group_id=? AND owner_id=?',
        )
        .bind('unrelated', 'other', 'owner')
        .first(),
    );
    assert.ok(
      await db
        .prepare('SELECT id FROM revisions WHERE campaign_id=?')
        .bind('unrelated')
        .first(),
    );
  } finally {
    await pg.close();
  }
});

test('campaign deletion waits for accepted generation and succeeds after consumption', async () => {
  const { pg, db } = await testDatabase();
  try {
    await pg.exec(`INSERT INTO campaign_groups(id,owner_id,name,updated_at)
      VALUES('target','owner','Target','2026-09-12');
      INSERT INTO campaigns(id,owner_id,name,group_id,payload,updated_at)
      VALUES('design','owner','Design','target','{"document":{"layers":[]}}','2026-09-12');
      INSERT INTO generation_jobs(id,request_id,owner_id,design_id,origin,request_payload,source_payload)
      VALUES('job','request','owner','design','http://localhost','{}','{}')`);

    assert.deepEqual(
      await deleteCampaignGroup(db, {
        id: 'target',
        ownerId: 'owner',
        revision: 1,
      }),
      { status: 'active-generation' },
    );
    assert.ok(
      await db
        .prepare("SELECT id FROM campaign_groups WHERE id='target'")
        .first(),
    );
    assert.ok(
      await db.prepare("SELECT id FROM campaigns WHERE id='design'").first(),
    );

    await db
      .prepare('UPDATE generation_jobs SET consumed_at=now() WHERE id=?')
      .bind('job')
      .run();
    assert.deepEqual(
      await deleteCampaignGroup(db, {
        id: 'target',
        ownerId: 'owner',
        revision: 1,
      }),
      { status: 'deleted', designs: 1 },
    );
    assert.equal(
      await db.prepare("SELECT id FROM generation_jobs WHERE id='job'").first(),
      null,
    );
  } finally {
    await pg.close();
  }
});

test('account closure immediately blocks writes and retries private object deletion without touching other users', async () => {
  const { pg, db } = await testDatabase();
  const user = {
    id: 'owner',
    email: 'owner@example.test',
    workosId: 'workos_owner',
  };
  try {
    await pg.exec(`INSERT INTO stored_assets(key,owner_id,state) VALUES ('image','owner','ready'),('team-image','team','ready');
      INSERT INTO campaigns(id,owner_id,name,payload,updated_at) VALUES('design','owner','D','{"document":{"layers":[]}}','2026-09-12');
      INSERT INTO revisions(id,campaign_id,revision,payload,created_at) VALUES('r','design',1,'{}','2026-09-12')`);
    assert.equal(
      await queueAccountDeletion(
        db,
        { ...user, workosId: 'wrong' },
        { reasons: [], other: '' },
      ),
      false,
    );
    assert.equal(
      await queueAccountDeletion(db, user, {
        reasons: ['other'],
        other: 'My feedback',
      }),
      true,
    );
    assert.equal(
      await queueAccountDeletion(db, user, { reasons: [], other: '' }),
      false,
    );
    await assert.rejects(
      db
        .prepare(
          "INSERT INTO stored_assets(key,owner_id,state) VALUES(?,?,'ready')",
        )
        .bind('late', 'owner')
        .run(),
    );
    await assert.rejects(
      db
        .prepare('UPDATE campaigns SET name=? WHERE id=?')
        .bind('Late edit', 'design')
        .run(),
    );
    let fail = true;
    const removed = [];
    const identities = [];
    const services = {
      db,
      files: {
        async delete(keys) {
          if (fail) throw new Error('Transient R2 failure');
          removed.push(...keys);
        },
      },
      deleteIdentity: async (id) => identities.push(id),
    };
    await processAccountDeletions(services);
    assert.equal(
      (
        await pg.query('SELECT enabled FROM studio_users WHERE id=$1', [
          'owner',
        ])
      ).rows[0].enabled,
      0,
    );
    assert.equal(
      (await pg.query('SELECT attempts FROM account_deletion_jobs')).rows[0]
        .attempts,
      1,
    );
    fail = false;
    await pg.exec('UPDATE account_deletion_jobs SET next_attempt_at=now()');
    await processAccountDeletions(services);
    assert.deepEqual(removed, ['image']);
    assert.deepEqual(identities, ['workos_owner']);
    assert.equal((await pg.query('SELECT * FROM revisions')).rows.length, 0);
    assert.deepEqual((await pg.query('SELECT id FROM studio_users')).rows, [
      { id: 'team' },
    ]);
    assert.deepEqual((await pg.query('SELECT key FROM stored_assets')).rows, [
      { key: 'team-image' },
    ]);
    const feedback = (await pg.query('SELECT * FROM account_exit_feedback'))
      .rows;
    assert.equal(feedback.length, 1);
    assert.equal(feedback[0].other, 'My feedback');
    assert.equal('owner_id' in feedback[0], false);
  } finally {
    await pg.close();
  }
});

test('deletion waits for in-flight uploads, and provider failures remain retryable', async () => {
  const { pg, db } = await testDatabase();
  try {
    await pg.exec(
      "INSERT INTO stored_assets(key,owner_id,state,lease_until) VALUES('upload','owner','pending',now()+interval '1 hour')",
    );
    await queueAccountDeletion(
      db,
      { id: 'owner', email: 'owner@example.test', workosId: 'workos_owner' },
      { reasons: [], other: '' },
    );
    const removed = [];
    let providerCalls = 0;
    const services = {
      db,
      files: {
        async delete(keys) {
          removed.push(...keys);
        },
      },
      async deleteIdentity() {
        providerCalls++;
        throw new Error('WorkOS unavailable');
      },
    };
    await processAccountDeletions(services);
    assert.equal(removed.length, 0);
    assert.equal(providerCalls, 0);
    await pg.exec(
      "UPDATE stored_assets SET lease_until=now()-interval '1 second'; UPDATE account_deletion_jobs SET next_attempt_at=now()",
    );
    await processAccountDeletions(services);
    assert.deepEqual(removed, ['upload']);
    assert.equal(providerCalls, 1);
    assert.equal(
      (await pg.query('SELECT * FROM account_deletion_jobs')).rows.length,
      1,
    );
    assert.equal(
      (await pg.query("SELECT enabled FROM studio_users WHERE id='owner'"))
        .rows[0].enabled,
      0,
    );
  } finally {
    await pg.close();
  }
});

test('exit feedback is optional, bounded and validated server-side', () => {
  assert.deepEqual(
    accountDeletionSchema.parse({
      confirmation: 'DELETE',
      reasons: [],
      other: 'hidden',
    }).other,
    '',
  );
  assert.throws(() =>
    accountDeletionSchema.parse({ confirmation: 'delete', reasons: [] }),
  );
  assert.throws(() =>
    accountDeletionSchema.parse({
      confirmation: 'DELETE',
      reasons: ['invented'],
    }),
  );
  assert.throws(() =>
    accountDeletionSchema.parse({
      confirmation: 'DELETE',
      reasons: ['other'],
      other: 'x'.repeat(1001),
    }),
  );
});
