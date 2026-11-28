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
const registration = await import('../lib/event-registration-store.ts');
const ticketing = await import('../lib/event-ticketing.ts');
const ticketStore = await import('../lib/event-ticketing-store.ts');
const owner = {
  id: 'owner',
  email: 'owner@example.test',
  workosId: 'workos_owner',
};
const foreign = {
  id: 'team',
  email: 'team@example.test',
  workosId: 'workos_team',
};
const asOwner = (fn) => runAsUser(owner, fn);
const eventId = 'a0000000-0000-4000-8000-000000000001';
const groupId = 'a0000000-0000-4000-8000-000000000002';
const req = (body, origin = 'https://studio.example') =>
  new Request('https://studio.example/api/event', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
const publish = (patch = {}) =>
  asOwner(() =>
    registration.saveEventRegistration(eventId, {
      revision: 0,
      designRevision: 1,
      state: 'open',
      capacity: 2,
      canvasId: null,
      ...patch,
    }),
  );
async function setup(t) {
  const { pg, db } = await testDatabase();
  state.db = db;
  state.files.clear();
  state.env = {};
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw Error('No network or paid providers in event operations tests');
  };
  t.after(async () => {
    globalThis.fetch = originalFetch;
    state.db = null;
    await pg.close();
  });
  const campaign = {
    ...blankCampaign('A gathering', groupId),
    id: eventId,
    revision: 1,
    event: {
      title: 'The Long Table',
      organizer: 'Northstar',
      description: 'Dinner with neighbours.',
      date: '24 October 2036',
      time: '6 PM',
      venue: 'Garden Hall',
      website: '',
    },
  };
  await pg.query(
    "INSERT INTO campaign_groups(id,owner_id,name,updated_at) VALUES($1,'owner','Northstar',now())",
    [groupId],
  );
  await pg.query(
    "INSERT INTO campaigns(id,owner_id,name,group_id,payload,revision,updated_at) VALUES($1,'owner',$2,$3,$4,1,now())",
    [eventId, campaign.name, groupId, campaign],
  );
  return { pg, db, campaign };
}

const discovery = await import('../lib/event-discovery-store.ts');
const directoryRoute = await import('../app/api/events/discover/route.ts');
const organizerRoute = await import('../app/api/organizers/[id]/route.ts');
const publicOrganizerRoute =
  await import('../app/api/organizers/public/[slug]/route.ts');

const profile = (patch = {}) => ({
  name: 'Northstar Community',
  bio: 'Come as you are.',
  city: 'Edmonton',
  website: 'https://northstar.example.test',
  published: true,
  collections: [],
  ...patch,
});
const saveProfile = (value, revision = 0) =>
  asOwner(() =>
    discovery.saveOrganizerProfile(groupId, { revision, profile: value }),
  );
async function listedEvent(patch = {}) {
  await asOwner(() =>
    ticketStore.saveEventTicketing(eventId, {
      revision: 0,
      settings: {
        ...ticketing.emptyTicketing(),
        listing: 'public',
        category: 'Food & drink',
        tags: ['neighbours'],
        startsAt: '2036-10-25T01:00:00Z',
        endsAt: '2036-10-25T03:00:00Z',
        timeZone: 'America/Edmonton',
        onlineUrl: 'https://secret.example.test',
        confirmationMessage: 'Private welcome',
        ...patch,
      },
    }),
  );
  return publish({ revision: 1 });
}
test('directory contains only explicitly listed published events and never private settings or attendee information', async (t) => {
  const { pg } = await setup(t);
  await publish();
  assert.deepEqual((await discovery.readEventDirectory({})).events, []);
  await asOwner(() =>
    ticketStore.saveEventTicketing(eventId, {
      revision: 0,
      settings: {
        ...ticketing.emptyTicketing(),
        listing: 'public',
        category: 'Community',
        startsAt: '2036-10-24T18:00:00Z',
        endsAt: '2036-10-24T20:00:00Z',
        onlineUrl: 'https://private.example.test',
        confirmationMessage: 'Secret welcome',
      },
    }),
  );
  const directory = await discovery.readEventDirectory({});
  assert.equal(directory.events.length, 1);
  const serialized = JSON.stringify(directory);
  for (const privateText of [
    'owner@example.test',
    'private.example.test',
    'Secret welcome',
    'owner_id',
    'ticketing',
    'accessCode',
    'manageToken',
  ])
    assert(!serialized.includes(privateText), privateText);
  await pg.query(
    'UPDATE campaigns SET payload=payload||\'{"archived":true}\'::jsonb WHERE id=$1',
    [eventId],
  );
  assert.equal((await discovery.readEventDirectory({})).events.length, 0);
  await pg.query(
    'UPDATE campaigns SET payload=payload||\'{"archived":false}\'::jsonb WHERE id=$1',
    [eventId],
  );
  await pg.query("UPDATE studio_users SET enabled=0 WHERE id='owner'");
  assert.equal((await discovery.readEventDirectory({})).events.length, 0);
});
test('search is parameterized, handles wildcard literals, filters exact local dates, categories and saved public IDs', async (t) => {
  await setup(t);
  const page = await listedEvent();
  for (const query of [
    { q: 'neighbours' },
    { q: 'dinner', location: 'Garden', category: 'Food & drink' },
    { from: '2036-10-24', to: '2036-10-24' },
    { saved: page.slug },
  ])
    assert.equal((await discovery.readEventDirectory(query)).events.length, 1);
  for (const query of [
    { q: '%' },
    { q: "' OR 1=1 --" },
    { q: '_' },
    { category: 'Music' },
    { from: '2036-10-25' },
    { saved: 'none' },
    { saved: crypto.randomUUID() },
  ])
    assert.equal((await discovery.readEventDirectory(query)).events.length, 0);
  for (const query of [
    { page: -1 },
    { page: 1001 },
    { from: '2036-12-30', to: '2036-01-01' },
    { saved: 'invalid' },
    { q: 'a'.repeat(151) },
  ])
    await assert.rejects(discovery.readEventDirectory(query));
  const response = await directoryRoute.GET(
    new Request('https://studio.example/api/events/discover?q=dinner'),
  );
  assert.equal(response.status, 200);
  assert.equal((await response.json()).events.length, 1);
});
test('organizer profiles require exact owner and revision; review snapshots do not expose private branding', async (t) => {
  const { pg } = await setup(t);
  const initial = await asOwner(() => discovery.readOrganizerProfile(groupId));
  assert.equal(initial.revision, 0);
  assert.equal(initial.profile.published, false);
  assert.equal(
    (await pg.query('SELECT count(*)::integer AS n FROM organizer_profiles'))
      .rows[0].n,
    0,
  );
  assert.equal(
    (
      await organizerRoute.GET(req({}), {
        params: Promise.resolve({ id: groupId }),
      })
    ).status,
    401,
  );
  await assert.rejects(
    runAsUser(foreign, () => discovery.readOrganizerProfile(groupId)),
    { status: 404 },
  );
  const first = await saveProfile(profile());
  assert.equal(first.revision, 1);
  assert.equal((await saveProfile(profile())).revision, 1);
  await assert.rejects(saveProfile(profile({ bio: 'Different' })), {
    status: 409,
  });
  const visible = await discovery.readPublicOrganizer(first.slug);
  assert.equal(visible.name, 'Northstar Community');
  assert(!JSON.stringify(visible).includes('owner'));
  await saveProfile(profile({ published: false }), 1);
  await assert.rejects(discovery.readPublicOrganizer(first.slug), {
    status: 404,
  });
  assert.equal(
    (
      await publicOrganizerRoute.GET(req({}), {
        params: Promise.resolve({ slug: first.slug }),
      })
    ).status,
    404,
  );
});
test('collections use owned event choices, remove hidden listings from public results and disappear with archived groups', async (t) => {
  const { pg } = await setup(t);
  const page = await listedEvent();
  const collection = {
    id: crypto.randomUUID(),
    name: 'At the table',
    description: 'Dinner series',
    eventSlugs: [page.slug],
  };
  await assert.rejects(
    saveProfile(
      profile({
        collections: [{ ...collection, eventSlugs: [crypto.randomUUID()] }],
      }),
    ),
    { status: 409 },
  );
  const saved = await saveProfile(profile({ collections: [collection] }));
  const publicProfile = await discovery.readPublicOrganizer(saved.slug);
  assert.equal(publicProfile.events[0].slug, page.slug);
  assert.deepEqual(publicProfile.collections[0].eventSlugs, [page.slug]);
  assert.equal(
    (await registration.readPublicEvent(page.slug)).organizerSlug,
    saved.slug,
  );
  assert.equal(
    (await discovery.readEventDirectory({})).events[0].organizerSlug,
    saved.slug,
  );
  const config = await asOwner(() => ticketStore.readEventTicketing(eventId));
  await asOwner(() =>
    ticketStore.saveEventTicketing(eventId, {
      ...config,
      settings: { ...config.settings, listing: 'unlisted' },
    }),
  );
  const hidden = await discovery.readPublicOrganizer(saved.slug);
  assert.equal(hidden.events.length, 0);
  assert.deepEqual(hidden.collections[0].eventSlugs, []);
  await pg.query('UPDATE campaign_groups SET archived=1 WHERE id=$1', [
    groupId,
  ]);
  await assert.rejects(discovery.readPublicOrganizer(saved.slug), {
    status: 404,
  });
  await assert.rejects(saveProfile(profile(), saved.revision), { status: 409 });
  await pg.query('DELETE FROM campaign_groups WHERE id=$1', [groupId]);
  assert.equal(
    (await pg.query('SELECT count(*)::integer AS n FROM organizer_profiles'))
      .rows[0].n,
    0,
  );
});
