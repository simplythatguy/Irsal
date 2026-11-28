import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { testDatabase } from './fixtures/postgres.mjs';
import { state } from './fixtures/event-workspace-transport.mjs';
registerHooks({
  resolve(specifier, context, next) {
    const url = specifier.startsWith('@/')
      ? new URL('../' + specifier.slice(2), import.meta.url)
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
          url: new URL(
            './fixtures/event-workspace-transport.mjs',
            import.meta.url,
          ).href,
          shortCircuit: true,
        };
      if (existsSync(fileURLToPath(url)))
        return { url: url.href, shortCircuit: true };
    }
    return next(specifier, context);
  },
});
const { runAsUser } = await import('../lib/request-user.ts');
const { blankCampaign } = await import('../lib/document.ts');
const ops = await import('../lib/event-operations-store.ts');
const registration = await import('../lib/event-registration-store.ts');
const links = await import('../lib/event-link-store.ts');
const discovery = await import('../lib/event-discovery-store.ts');
const ticketing = await import('../lib/event-ticketing-store.ts');
const route = await import('../app/api/events/[id]/link/route.ts');
const orders = await import('../lib/event-order-store.ts');
const owner = {
    id: 'owner',
    email: 'owner@example.test',
    workosId: 'workos_owner',
  },
  other = { id: 'team', email: 'team@example.test', workosId: 'workos_team' };
const groupId = 'a0000000-0000-4000-8000-000000000001',
  eventId = 'a0000000-0000-4000-8000-000000000002';
const asOwner = (fn) => runAsUser(owner, fn);
async function setup(t) {
  const { pg, db } = await testDatabase();
  state.db = db;
  state.env = {};
  t.after(async () => {
    state.db = null;
    await pg.close();
  });
  await pg.query(
    "INSERT INTO campaign_groups(id,owner_id,name,updated_at) VALUES($1,'owner','Northstar',now())",
    [groupId],
  );
  async function event(id = eventId, ownerId = 'owner') {
    const payload = {
      ...blankCampaign('Gathering', ownerId === 'owner' ? groupId : null),
      id,
      revision: 1,
      event: {
        title: 'The Long Table',
        organizer: 'Northstar',
        description: 'Dinner',
        date: 'October 24, 2036',
        time: '6 PM',
        venue: 'Garden Hall',
        website: '',
      },
    };
    await pg.query(
      'INSERT INTO campaigns(id,owner_id,name,group_id,payload,revision,updated_at) VALUES($1,$2,$3,$4,$5,1,now())',
      [id, ownerId, payload.name, payload.campaignId, payload],
    );
    return payload;
  }
  await event();
  await asOwner(() => ops.ensureEventRegistration(eventId));
  return { pg, event };
}
const read = () => asOwner(() => ops.readEventRegistration(eventId));
const save = async (slug, revision) =>
  asOwner(() => links.saveEventLink(eventId, { slug, revision }));
const publish = async (state = 'open') =>
  asOwner(async () =>
    registration.saveEventRegistration(eventId, {
      revision: (await ops.readEventRegistration(eventId)).revision,
      designRevision: 1,
      state,
      capacity: 20,
      canvasId: null,
    }),
  );

test('Custom paths retain the immutable event identity and every previous invitation', async (t) => {
  const { pg } = await setup(t),
    initial = await read();
  let saved = await save('Dinner-With-Friends', initial.revision);
  assert.equal(saved.slug, initial.slug);
  assert.equal(saved.publicSlug, 'dinner-with-friends');
  assert.equal(saved.state, 'draft');
  await assert.rejects(
    registration.readPublicEvent('dinner-with-friends'),
    /unavailable/,
  );
  await publish();
  saved = await read();
  const changed = await save('the-long-table', saved.revision);
  for (const path of [initial.slug, 'dinner-with-friends', 'the-long-table']) {
    const page = await registration.readPublicEvent(path);
    assert.equal(page.title, 'The Long Table');
    assert.equal(page.canonicalSlug, 'the-long-table');
  }
  const retry = await save('the-long-table', saved.revision);
  assert.equal(retry.revision, changed.revision);
  await assert.rejects(save('another-link', saved.revision), /changed/);
  const reset = await save('', changed.revision);
  assert.equal(reset.publicSlug, null);
  assert.equal(
    (await registration.readPublicEvent('the-long-table')).canonicalSlug,
    initial.slug,
  );
  assert.equal(
    (await pg.query('SELECT count(*)::int n FROM event_link_aliases')).rows[0]
      .n,
    2,
  );
});

test('Aliases enforce ownership, revision, authentication and CSRF without publishing private pages', async (t) => {
  const { pg, event } = await setup(t);
  const current = await read(),
    context = { params: Promise.resolve({ id: eventId }) };
  const request = new Request(
    'https://studio.example/api/events/' + eventId + '/link',
    {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://foreign.example',
      },
      body: JSON.stringify({ slug: 'safe-name', revision: current.revision }),
    },
  );
  assert.equal((await asOwner(() => route.PUT(request, context))).status, 403);
  assert.equal(
    (await route.GET(new Request('https://studio.example'), context)).status,
    401,
  );
  await assert.rejects(
    runAsUser(other, () =>
      links.saveEventLink(eventId, {
        slug: 'safe-name',
        revision: current.revision,
      }),
    ),
    /not found|unavailable/i,
  );
  for (const slug of [
    '../escape',
    'two--hyphens',
    '-start',
    'end-',
    'one.two',
    'id',
    'a'.repeat(65),
    eventId,
    'https://outside.example',
  ])
    await assert.rejects(save(slug, current.revision));
  await save('safe-name', current.revision);
  const otherId = crypto.randomUUID();
  await event(otherId);
  await asOwner(() => ops.ensureEventRegistration(otherId));
  await assert.rejects(
    asOwner(async () =>
      links.saveEventLink(otherId, {
        slug: 'safe-name',
        revision: (await ops.readEventRegistration(otherId)).revision,
      }),
    ),
    /already in use/,
  );
  await pg.query(
    "UPDATE campaigns SET payload=jsonb_set(payload,'{archived}','true') WHERE id=$1",
    [eventId],
  );
  await assert.rejects(
    save('different-name', (await read()).revision),
    /Restore this event/,
  );
  await assert.rejects(
    registration.readPublicEvent('safe-name'),
    /unavailable/,
  );
});

test('Alias changes preserve private order receipt access and exact reservation replay', async (t) => {
  await setup(t);
  const initial = await publish();
  const input = {
    requestId: crypto.randomUUID(),
    manageToken: 'a'.repeat(64),
    name: 'Sam',
    email: 'sam@example.test',
    website: '',
    items: [{ ticketId: null, quantity: 2, answers: {}, attendees: [] }],
  };
  const original = await orders.registerEventOrder(initial.slug, input);
  await save('sam-at-the-table', (await read()).revision);
  const replay = await orders.registerEventOrder('sam-at-the-table', input);
  assert.equal(replay.id, original.id);
  const receipt = await orders.manageEventOrder('sam-at-the-table', {
    manageToken: input.manageToken,
  });
  assert.equal(
    receipt.items[0].admissions[0].id,
    original.items[0].admissions[0].id,
  );
  const legacy = await orders.manageEventOrder(initial.slug, {
    manageToken: input.manageToken,
  });
  assert.equal(legacy.id, original.id);
});

test('Public discovery and collections use custom links while saved-event identifiers stay stable', async (t) => {
  await setup(t);
  await publish();
  const currentTicketing = await asOwner(() =>
    ticketing.readEventTicketing(eventId),
  );
  await asOwner(() =>
    ticketing.saveEventTicketing(eventId, {
      revision: currentTicketing.revision,
      settings: {
        listing: 'public',
        startsAt: '2036-10-24T18:00:00Z',
        endsAt: '2036-10-24T20:00:00Z',
      },
    }),
  );
  const registration = await read();
  await asOwner(() =>
    discovery.saveOrganizerProfile(groupId, {
      revision: 0,
      profile: {
        name: 'Northstar',
        published: true,
        collections: [
          {
            id: crypto.randomUUID(),
            name: 'Dinners',
            description: '',
            eventSlugs: [registration.slug],
          },
        ],
      },
    }),
  );
  await save('dinner-in-october', registration.revision);
  const directory = await discovery.readEventDirectory({
    saved: registration.slug,
  });
  assert.equal(directory.events[0].slug, registration.slug);
  assert.equal(directory.events[0].urlSlug, 'dinner-in-october');
  const profile = await asOwner(() => discovery.readOrganizerProfile(groupId));
  const publicProfile = await discovery.readPublicOrganizer(profile.slug);
  assert.equal(publicProfile.collections[0].eventSlugs[0], registration.slug);
  assert.equal(publicProfile.events[0].urlSlug, 'dinner-in-october');
});
