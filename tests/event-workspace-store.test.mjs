import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { testDatabase } from './fixtures/postgres.mjs';
import { migrate } from '../scripts/migrate-postgres.mjs';

test('ordered checksummed migration retains every legacy payload, revision, group and receipt', async () => {
  const pg = new PGlite({ extensions: { pg_trgm } });
  try {
    const directory = new URL('../db/postgres/', import.meta.url);
    const names = (await readdir(directory))
      .filter((name) => name.endsWith('.sql'))
      .sort();
    assert.ok(names.includes('0008_event_workspace.sql'));
    await pg.exec(
      'CREATE TABLE schema_migrations(name text PRIMARY KEY, sha256 text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())',
    );
    for (const name of names.filter(
      (name) => name < '0008_event_workspace.sql',
    )) {
      const sql = (await readFile(new URL(name, directory), 'utf8')).replace(
        /\r\n/g,
        '\n',
      );
      await pg.exec(sql);
      await pg.query(
        'INSERT INTO schema_migrations(name,sha256) VALUES($1,$2)',
        [name, createHash('sha256').update(sql).digest('hex')],
      );
    }
    await pg.exec(`INSERT INTO studio_users(id,email,workos_id) VALUES('legacy','legacy@example.test','workos_legacy');
      INSERT INTO campaign_groups(id,owner_id,name,brand_brief,brand_kit,updated_at)
      VALUES('organization','legacy','Original organization','Original branding','{"secondaryColors":[],"sponsorLogos":[]}','2026-09-01');
      INSERT INTO campaigns(id,owner_id,name,group_id,payload,revision,updated_at)
      VALUES('event','legacy','Original event','organization','{"id":"event","event":{"title":"Original facts"},"messages":[{"id":"old","role":"user","text":"Original words"}],"document":{"layers":[]}}',2,'2026-09-02'),
      ('unassigned','legacy','Unassigned',NULL,'{"id":"unassigned","document":{"layers":[]}}',1,'2026-09-01');
      INSERT INTO revisions(id,campaign_id,revision,payload,created_at)
      VALUES('rev1','event',1,'{"original":"First original snapshot"}','2026-09-01'),('rev2','event',2,'{"original":"Second original snapshot"}','2026-09-02');
      INSERT INTO generation_jobs(id,request_id,owner_id,design_id,origin,request_payload,source_payload)
      VALUES('job','receipt','legacy','event','https://studio.example','{"original":"request"}','{"original":"source"}')`);
    const snapshots = async () => ({
      campaigns: (
        await pg.query(
          'SELECT id,owner_id,group_id,payload::text,summary::text,revision,updated_at FROM campaigns ORDER BY id',
        )
      ).rows,
      revisions: (await pg.query('SELECT * FROM revisions ORDER BY id')).rows,
      organizations: (
        await pg.query('SELECT * FROM campaign_groups ORDER BY id')
      ).rows,
      jobs: (await pg.query('SELECT * FROM generation_jobs ORDER BY id')).rows,
    });
    const before = await snapshots();
    const client = {
      query: (text, values) =>
        values
          ? pg.query(text, values)
          : pg.exec(text).then((results) => results.at(-1)),
    };
    await migrate(client);
    assert.deepEqual(await snapshots(), before);
    await migrate(client);
    assert.deepEqual(await snapshots(), before);
    const source = (
      await readFile(new URL('0008_event_workspace.sql', directory), 'utf8')
    ).replace(/\r\n/g, '\n');
    const receipt = (
      await pg.query(
        "SELECT sha256 FROM schema_migrations WHERE name='0008_event_workspace.sql'",
      )
    ).rows[0];
    assert.equal(
      receipt.sha256,
      createHash('sha256').update(source).digest('hex'),
    );
    assert.equal(
      (await pg.query('SELECT count(*)::integer AS n FROM event_teams')).rows[0]
        .n,
      0,
    );
    assert.equal(
      (
        await pg.query(
          'SELECT count(*)::integer AS n FROM organization_defaults',
        )
      ).rows[0].n,
      0,
    );
    await pg.exec(
      "UPDATE schema_migrations SET sha256='incorrect' WHERE name='0008_event_workspace.sql'",
    );
    await assert.rejects(
      migrate(client),
      /Applied migration changed: 0008_event_workspace.sql/,
    );
  } finally {
    await pg.close();
  }
});

test('database constraints reject cross-owner/cross-organization teams and out-of-range pins even without API validation', async () => {
  const { pg } = await testDatabase();
  try {
    await pg.exec(`INSERT INTO campaign_groups(id,owner_id,name,updated_at) VALUES('a','owner','A','now'),('b','owner','B','now'),('foreign','team','Foreign','now');
      INSERT INTO event_teams(id,owner_id,organization_id,name,updated_at) VALUES('team-a','owner','a','A team','now');`);
    await assert.rejects(
      pg.exec(
        "INSERT INTO event_teams(id,owner_id,organization_id,name,updated_at) VALUES('bad','owner','foreign','Wrong owner','now')",
      ),
      (error) => error.code === '23503',
    );
    for (const [group, owner] of [
      ['b', 'owner'],
      ['foreign', 'team'],
      [null, 'owner'],
    ])
      await assert.rejects(
        pg.query(
          'INSERT INTO campaigns(id,owner_id,name,group_id,payload,updated_at) VALUES($1,$2,$3,$4,$5,$6)',
          [
            'bad',
            owner,
            'Bad',
            group,
            '{"teamId":"team-a","document":{"layers":[]}}',
            'now',
          ],
        ),
        (error) => ['23503', '23514'].includes(error.code),
      );
    const insertPin = (organizationId, ownerId, teamId, address, lat, lng) =>
      pg.query(
        'INSERT INTO saved_pins(id,owner_id,organization_id,team_id,label,address,lat,lng,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [
          crypto.randomUUID(),
          ownerId,
          organizationId,
          teamId,
          'Pin',
          JSON.stringify(address),
          lat,
          lng,
          'now',
        ],
      );
    const address = { label: 'Campus', lat: 53.5232, lng: -113.5263 };
    await assert.rejects(
      insertPin('b', 'owner', 'team-a', address, address.lat, address.lng),
      (error) => error.code === '23503',
    );
    await assert.rejects(
      insertPin('foreign', 'owner', null, address, address.lat, address.lng),
      (error) => error.code === '23503',
    );
    await assert.rejects(
      insertPin('a', 'owner', 'team-a', address, 30, 31),
      (error) => error.code === '23514',
    );
    await assert.rejects(
      insertPin('a', 'owner', null, {}, 0, 0),
      (error) => error.code === '23514',
    );
    await assert.rejects(
      insertPin('a', 'owner', null, { ...address, lat: 91 }, 0, 0),
      (error) => error.code === '23514',
    );
    await insertPin('a', 'owner', 'team-a', address, address.lat, address.lng);
    await assert.rejects(
      pg.exec("DELETE FROM event_teams WHERE id='team-a'"),
      (error) => error.code === '23503',
    );
    await assert.rejects(
      pg.exec(
        "INSERT INTO organization_defaults(organization_id,owner_id,updated_at) VALUES('foreign','owner','now')",
      ),
      (error) => error.code === '23503',
    );
  } finally {
    await pg.close();
  }
});

test('account closure blocks new team/default/pin writes and deleting the owner purges the new private records', async () => {
  const { pg } = await testDatabase();
  try {
    await pg.exec(`INSERT INTO campaign_groups(id,owner_id,name,updated_at) VALUES('a','owner','A','now');
      INSERT INTO event_teams(id,owner_id,organization_id,name,updated_at) VALUES('team-a','owner','a','A team','now');
      INSERT INTO organization_defaults(organization_id,owner_id,updated_at) VALUES('a','owner','now');
      INSERT INTO saved_pins(id,owner_id,organization_id,team_id,label,address,lat,lng,updated_at)
      VALUES('pin','owner','a','team-a','Pin','{"label":"Anchor","lat":0,"lng":0}',0,0,'now');
      UPDATE studio_users SET enabled=0 WHERE id='owner';`);
    for (const sql of [
      "UPDATE event_teams SET name='Blocked' WHERE id='team-a'",
      "UPDATE organization_defaults SET connected_account_ids='[]' WHERE organization_id='a'",
      "UPDATE saved_pins SET label='Blocked' WHERE id='pin'",
      "INSERT INTO event_teams(id,owner_id,organization_id,name,updated_at) VALUES('new','owner','a','Blocked','now')",
    ])
      await assert.rejects(pg.exec(sql), (error) => error.code === '42501');
    await pg.exec("DELETE FROM studio_users WHERE id='owner'");
    for (const table of ['event_teams', 'saved_pins', 'organization_defaults'])
      assert.equal(
        (await pg.query(`SELECT count(*)::integer AS n FROM ${table}`)).rows[0]
          .n,
        0,
      );
    assert.equal(
      (await pg.query("SELECT id FROM studio_users WHERE id='team'")).rows
        .length,
      1,
    );
  } finally {
    await pg.close();
  }
});
