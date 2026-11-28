// Child-process bridge for browser tests. All SQL runs in a disposable PGlite.
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { testDatabase } from './postgres.mjs';
import { state } from './event-workspace-transport.mjs';

registerHooks({
  resolve(specifier, context, next) {
    const url = specifier.startsWith('@/')
      ? new URL('../../' + specifier.slice(2), import.meta.url)
      : specifier.startsWith('.')
        ? new URL(specifier, context.parentURL)
        : null;
    if (url) {
      if (!extname(url.pathname)) url.pathname += '.ts';
      if (
        ['server', 'auth'].some((name) =>
          url.pathname.endsWith('/lib/' + name + '.ts'),
        )
      )
        return {
          url: new URL('./event-workspace-transport.mjs', import.meta.url).href,
          shortCircuit: true,
        };
      if (existsSync(fileURLToPath(url)))
        return { url: url.href, shortCircuit: true };
    }
    return next(specifier, context);
  },
});

const { runAsUser } = await import('../../lib/request-user.ts');
const { campaignSchema } = await import('../../lib/validation.ts');
const designRoute = await import('../../app/api/designs/[id]/route.ts');
const { saveEventPlan } = await import('../../lib/event-operations-store.ts');
const { ticketingSettingsSchema } =
  await import('../../lib/event-ticketing.ts');
const routes = Object.fromEntries(
  await Promise.all(
    [
      'copy',
      'instances',
      'plan',
      'registration',
      'guests',
      'ticketing',
      'reports',
    ].map(async (name) => [
      name,
      await import('../../app/api/events/[id]/' + name + '/route.ts'),
    ]),
  ),
);
const { pg, db } = await testDatabase();
state.db = db;
state.env = {};
const owner = {
  id: 'owner',
  email: 'owner@example.test',
  workosId: 'workos_owner',
};
const owned = (work) => runAsUser(owner, work);
globalThis.fetch = async () => {
  throw Error('Provider/network call blocked by event-copy browser fixture.');
};

async function seed({ campaign, groups, teams, plan, ticketing }) {
  for (const group of groups)
    await pg.query(
      'INSERT INTO campaign_groups(id,owner_id,name,revision,updated_at) VALUES($1,$2,$3,1,now())',
      [group.id, owner.id, group.name],
    );
  for (const team of teams)
    await pg.query(
      'INSERT INTO event_teams(id,owner_id,organization_id,name,updated_at) VALUES($1,$2,$3,$4,now())',
      [team.id, owner.id, team.organizationId, team.name],
    );
  const assets = new Map();
  const serialized = JSON.stringify(campaign, (_key, value) => {
    if (typeof value !== 'string' || !value.startsWith('blob:')) return value;
    if (!assets.has(value)) assets.set(value, crypto.randomUUID());
    return '/api/assets/' + assets.get(value);
  });
  const source = campaignSchema.parse(JSON.parse(serialized));
  for (const asset of assets.values()) {
    await pg.query(
      "INSERT INTO stored_assets(key,owner_id,state) VALUES($1,$2,'ready')",
      [asset, owner.id],
    );
    state.files.set(asset, {
      customMetadata: { ownerId: owner.id },
      httpMetadata: { contentType: 'image/png' },
    });
  }
  await pg.query(
    'INSERT INTO campaigns(id,owner_id,name,group_id,payload,revision,updated_at) VALUES($1,$2,$3,$4,$5,$6,now())',
    [
      source.id,
      owner.id,
      source.name,
      source.campaignId,
      source,
      source.revision,
    ],
  );
  await owned(() => saveEventPlan(source.id, { revision: 0, plan }));
  await pg.query(
    'INSERT INTO event_registrations(event_id,owner_id,slug,capacity,ticketing,ticketing_revision) VALUES($1,$2,$3,80,$4,1)',
    [
      source.id,
      owner.id,
      crypto.randomUUID(),
      ticketingSettingsSchema.parse(ticketing),
    ],
  );
  return source;
}
async function dispatch(message) {
  if (message.operation === 'seed') return seed(message.data);
  if (message.operation === 'inspect') {
    const rows = await pg.query(
      'SELECT payload FROM campaigns WHERE owner_id=$1 ORDER BY id',
      [owner.id],
    );
    const receipts = await pg.query(
      'SELECT count(*)::integer AS count FROM event_copy_requests',
    );
    return {
      campaigns: rows.rows.map((row) => row.payload),
      receipts: receipts.rows[0]?.count,
    };
  }
  if (message.operation === 'change-plan') {
    return pg.query(
      'UPDATE event_plans SET revision=revision+1 WHERE event_id=$1',
      [message.eventId],
    );
  }
  const { path, method = 'GET', body } = message;
  const design = /^\/api\/designs\/([^/]+)$/.exec(path);
  if (design && ['GET', 'PUT', 'DELETE'].includes(method)) {
    const response = await owned(() =>
      designRoute[method](
        new Request('https://studio.example' + path, {
          method,
          headers: {
            Origin: 'https://studio.example',
            'Content-Type': 'application/json',
          },
          ...(body ? { body } : {}),
        }),
        { params: Promise.resolve({ id: design[1] }) },
      ),
    );
    return { status: response.status, body: await response.json() };
  }
  const match = /^\/api\/events\/([^/]+)\/([^/?]+)(?:\?.*)?$/.exec(path);
  if (!match || !routes[match[2]]?.[method])
    throw Error('Unsupported isolated API call: ' + method + ' ' + path);
  const request = new Request('https://studio.example' + path, {
    method,
    headers: {
      Origin: 'https://studio.example',
      'Content-Type': 'application/json',
    },
    ...(body ? { body } : {}),
  });
  const response = await owned(() =>
    routes[match[2]][method](request, {
      params: Promise.resolve({ id: match[1] }),
    }),
  );
  return { status: response.status, body: await response.json() };
}
process.on('message', async ({ id, ...message }) => {
  try {
    process.send({ id, result: await dispatch(message) });
  } catch (error) {
    process.send({ id, error: error.stack ?? error.message });
  }
});
process.on('disconnect', async () => {
  await pg.close();
  process.exit(0);
});
process.send({ ready: true });
