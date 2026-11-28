import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import { testDatabase } from './fixtures/postgres.mjs';
import { state } from './fixtures/semantic-api-transport.mjs';
registerHooks({
  resolve(specifier, context, next) {
    if (
      specifier.startsWith('.') &&
      !context.parentURL?.includes('/node_modules/')
    ) {
      const url = new URL(specifier, context.parentURL);
      if (!extname(url.pathname)) url.pathname += '.ts';
      if (url.pathname.endsWith('/lib/server.ts'))
        return {
          url: new URL('./fixtures/semantic-api-transport.mjs', import.meta.url)
            .href,
          shortCircuit: true,
        };
      return next(url.href, context);
    }
    return next(specifier, context);
  },
});
const { ownedCaptionBrandBrief } = await import('../lib/caption-brand.ts');
const { runAsUser } = await import('../lib/request-user.ts');
const owner = {
  id: 'owner',
  email: 'owner@example.test',
  workosId: 'workos_owner',
};

test('caption brand text uses the saved Event override including empty text, otherwise owned organization defaults', async () => {
  const { pg, db } = await testDatabase();
  state.db = db;
  const group = crypto.randomUUID(),
    event = crypto.randomUUID(),
    foreign = crypto.randomUUID();
  try {
    await pg.query(
      "INSERT INTO campaign_groups(id,owner_id,name,brand_brief,updated_at) VALUES($1,'owner','Library','Organization voice','2026-10-03'),($2,'team','Private','PRIVATE VOICE','2026-10-03')",
      [group, foreign],
    );
    await pg.query(
      "INSERT INTO campaigns(id,owner_id,name,group_id,payload,updated_at) VALUES($1,'owner','Event',$2,$3,'2026-10-03')",
      [
        event,
        group,
        JSON.stringify({
          organizationOverrides: { brandBrief: 'Event voice' },
          document: { pixels: 'NEVER COPY' },
        }),
      ],
    );
    await runAsUser(owner, async () => {
      assert.equal(await ownedCaptionBrandBrief(event, group), 'Event voice');
      await pg.query('UPDATE campaigns SET payload=$2::jsonb WHERE id=$1', [
        event,
        JSON.stringify({ organizationOverrides: { brandBrief: '' } }),
      ]);
      assert.equal(await ownedCaptionBrandBrief(event, group), '');
      await pg.query("UPDATE campaigns SET payload='{}'::jsonb WHERE id=$1", [
        event,
      ]);
      assert.equal(
        await ownedCaptionBrandBrief(event, group),
        'Organization voice',
      );
      assert.equal(
        await ownedCaptionBrandBrief(undefined, group),
        'Organization voice',
      );
      await assert.rejects(
        ownedCaptionBrandBrief(event, foreign),
        /another organization/,
      );
      await assert.rejects(
        ownedCaptionBrandBrief(undefined, foreign),
        /not found/,
      );
    });
    await runAsUser(
      { id: 'team', email: 'team@example.test', workosId: 'workos_team' },
      async () => {
        await assert.rejects(
          ownedCaptionBrandBrief(event, group),
          /Event not found/,
        );
      },
    );
  } finally {
    await pg.close();
  }
});
