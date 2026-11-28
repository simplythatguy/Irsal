import test from 'node:test';
import assert from 'node:assert/strict';
import { readExport, verifyImport } from '../scripts/import-d1-postgres.mjs';

const snapshot = `
CREATE TABLE studio_users(id text,email text,workos_id text,enabled integer);
INSERT INTO studio_users VALUES('owner','owner@example.test','workos_owner',1);
CREATE TABLE campaigns(id text,owner_id text,name text,group_id text REFERENCES campaign_groups(id),payload text,revision integer,updated_at text);
INSERT INTO campaigns VALUES('design','owner','Editable','group','{"document":{"layers":[{"text":"It’s editable"}]}}',3,'2026-09-13');
CREATE TABLE campaign_groups(id text PRIMARY KEY,owner_id text,name text,brand_brief text,pinned integer,archived integer,revision integer,updated_at text);
INSERT INTO campaign_groups VALUES('group','owner','Folder','',0,0,1,'2026-09-13');
CREATE TABLE revisions(id text,campaign_id text,revision integer,payload text,created_at text);
INSERT INTO revisions VALUES('revision','design',3,'{"document":{"layers":[{"text":"It’s editable"}]}}','2026-09-13');
CREATE TABLE auth_rate_limits(key text,"window" integer,count integer,expires_at integer);
`;
test('D1 import handles export ordering and pre-photo accounts without changing ownership or history', () => {
  const source = readExport(snapshot);
  assert.equal(source.studio_users[0].avatar_key, null);
  assert.equal(source.campaigns[0].owner_id, 'owner');
  assert.equal(source.campaigns[0].revision, 3);
  assert.deepEqual(
    JSON.parse(source.revisions[0].payload),
    JSON.parse(source.campaigns[0].payload),
  );
  assert.throws(
    () =>
      readExport(
        snapshot.replace(
          "'design','owner','Editable','group'",
          "'design','owner','Editable','missing'",
        ),
      ),
    /invalid foreign keys/,
  );
});
test('import verification compares JSON semantically and never emits private row diffs', async () => {
  const source = readExport(snapshot);
  const client = {
    async query(sql) {
      const table = sql.split(' FROM ')[1];
      return {
        rows: source[table].map((row) => ({
          ...row,
          ...(row.payload ? { payload: JSON.parse(row.payload) } : {}),
        })),
      };
    },
  };
  assert.equal((await verifyImport(client, source)).campaigns, 1);
  await assert.rejects(
    verifyImport(
      {
        async query() {
          return { rows: [] };
        },
      },
      source,
    ),
    (error) => {
      assert.match(error.message, /does not match/);
      assert.doesNotMatch(error.message, /owner@example|workos_owner|editable/);
      return true;
    },
  );
});
