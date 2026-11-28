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
const store = await import('../lib/event-operations-store.ts');
const registration = await import('../lib/event-registration-store.ts');
const ticketing = await import('../lib/event-ticketing.ts');
const ticketStore = await import('../lib/event-ticketing-store.ts');
const ticketRoute = await import('../app/api/events/[id]/ticketing/route.ts');
const checkinRoute = await import('../app/api/events/[id]/check-in/route.ts');
const accessRoute =
  await import('../app/api/events/public/[slug]/tickets/route.ts');
const calendarRoute =
  await import('../app/api/events/public/[slug]/calendar/route.ts');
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
const context = { params: Promise.resolve({ id: eventId }) };
const req = (body, origin = 'https://studio.example') =>
  new Request('https://studio.example/api/event', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
const rsvp = (patch = {}) => ({
  requestId: crypto.randomUUID(),
  manageToken:
    crypto.randomUUID().replaceAll('-', '') +
    crypto.randomUUID().replaceAll('-', ''),
  name: 'Sam',
  email: crypto.randomUUID() + '@example.test',
  partySize: 1,
  website: '',
  ...patch,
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
const ticket = (patch = {}) => ({
  id: crypto.randomUUID(),
  name: 'General admission',
  description: 'A place at the table.',
  capacity: 2,
  minPerOrder: 1,
  maxPerOrder: 2,
  opensAt: null,
  closesAt: null,
  hidden: false,
  accessCode: '',
  checkInOpensAt: null,
  checkInClosesAt: null,
  ...patch,
});
const question = (patch = {}) => ({
  id: crypto.randomUUID(),
  label: 'Meal preference',
  type: 'single',
  options: ['Standard', 'Vegetarian'],
  required: true,
  ticketIds: [],
  condition: null,
  ...patch,
});
const settings = (patch = {}) => ({ ...ticketing.emptyTicketing(), ...patch });
const save = (value, revision = 0) =>
  asOwner(() =>
    ticketStore.saveEventTicketing(eventId, { revision, settings: value }),
  );

test('multi-event reports retain owner boundaries and use exact UTC registration date filters', async (t) => {
  const { pg, campaign } = await setup(t);
  const second = {
    ...campaign,
    id: crypto.randomUUID(),
    name: 'Second gathering',
  };
  await pg.query(
    "INSERT INTO campaigns(id,owner_id,name,group_id,payload,revision,updated_at) VALUES($1,'owner',$2,$3,$4,1,now())",
    [second.id, second.name, groupId, second],
  );
  for (const id of [eventId, second.id])
    await asOwner(() =>
      store.addEventGuest(id, {
        id: crypto.randomUUID(),
        name: 'Guest',
        email: '',
        partySize: 2,
        status: 'going',
        notes: '',
      }),
    );
  const foreignGroup = crypto.randomUUID(),
    foreignEvent = {
      ...campaign,
      id: crypto.randomUUID(),
      campaignId: foreignGroup,
    };
  await pg.query(
    "INSERT INTO campaign_groups(id,owner_id,name,updated_at) VALUES($1,'team','Private organization',now())",
    [foreignGroup],
  );
  await pg.query(
    "INSERT INTO campaigns(id,owner_id,name,group_id,payload,revision,updated_at) VALUES($1,'team','Private event',$2,$3,1,now())",
    [foreignEvent.id, foreignGroup, foreignEvent],
  );
  await runAsUser(foreign, () =>
    store.addEventGuest(foreignEvent.id, {
      id: crypto.randomUUID(),
      name: 'Foreign guest',
      email: '',
      partySize: 10,
      status: 'going',
      notes: '',
    }),
  );
  const single = await asOwner(() =>
    ticketStore.eventRegistrationReport(eventId),
  );
  assert.equal(single.events.length, 1);
  assert.equal(single.tickets[0].people, 2);
  for (const scope of ['organization', 'workspace']) {
    const report = await asOwner(() =>
      ticketStore.eventRegistrationReport(eventId, { scope }),
    );
    assert.equal(report.events.length, 2);
    assert.equal(
      report.events.reduce((sum, r) => sum + r.people, 0),
      4,
    );
    assert(!JSON.stringify(report).includes('Private event'));
  }
  assert.equal(
    (
      await asOwner(() =>
        ticketStore.eventRegistrationReport(eventId, {
          scope: 'workspace',
          from: '2036-01-01',
        }),
      )
    ).tickets.length,
    0,
  );
  await assert.rejects(
    asOwner(() =>
      ticketStore.eventRegistrationReport(eventId, {
        from: '2036-01-01',
        to: '2035-01-01',
      }),
    ),
  );
  await assert.rejects(
    runAsUser(foreign, () =>
      ticketStore.eventRegistrationReport(eventId, { scope: 'workspace' }),
    ),
    { status: 404 },
  );
});

test('ticket settings are owned, revision checked, replayable and read-only until saved', async (t) => {
  const { pg } = await setup(t);
  const read = await asOwner(() => ticketStore.readEventTicketing(eventId));
  assert.equal(read.revision, 0);
  assert.equal(
    (await pg.query('SELECT count(*)::integer AS n FROM event_registrations'))
      .rows[0].n,
    0,
  );
  assert.equal((await ticketRoute.GET(req({}), context)).status, 401);
  assert.equal(
    (await runAsUser(foreign, () => ticketRoute.GET(req({}), context))).status,
    404,
  );
  const config = settings({ tickets: [ticket()] });
  const first = await save(config);
  assert.equal(first.revision, 1);
  assert.equal((await save(config)).revision, 1);
  await assert.rejects(save({ ...config, closedMessage: 'different' }), {
    status: 409,
  });
  await assert.rejects(
    save(
      settings({ tickets: [ticket({ minPerOrder: 3, maxPerOrder: 1 })] }),
      1,
    ),
  );
  await assert.rejects(
    save(settings({ tickets: [ticket({ hidden: true })] }), 1),
  );
  assert.equal(
    (await pg.query('SELECT revision FROM campaigns WHERE id=$1', [eventId]))
      .rows[0].revision,
    1,
  );
});

test('public catalog never exposes access codes or online URLs; hidden admission needs the exact code', async (t) => {
  await setup(t);
  const publicType = ticket(),
    hidden = ticket({
      hidden: true,
      accessCode: 'PRIVATE123',
      name: 'Invited guests',
    });
  await save(
    settings({
      tickets: [publicType, hidden],
      onlineUrl: 'https://example.test/private-meeting',
      confirmationMessage: 'Bring your notebook.',
    }),
  );
  const page = await publish({ revision: 1, capacity: 20 });
  const catalog = await registration.readPublicEvent(page.slug);
  assert.equal(catalog.ticketing.tickets.length, 1);
  assert.equal(catalog.ticketing.hasHiddenTickets, true);
  assert(!JSON.stringify(catalog).includes('PRIVATE123'));
  assert(!JSON.stringify(catalog).includes('private-meeting'));
  assert(!JSON.stringify(catalog).includes(hidden.id));
  const unlocked = await registration.readPublicEvent(page.slug, 'private123');
  assert.equal(unlocked.ticketing.tickets.length, 2);
  assert(!JSON.stringify(unlocked).includes('PRIVATE123'));
  await assert.rejects(
    registration.registerEventGuest(page.slug, rsvp({ ticketId: hidden.id })),
    { status: 403 },
  );
  await assert.rejects(registration.registerEventGuest(page.slug, rsvp()), {
    status: 400,
  });
  const receipt = await registration.registerEventGuest(
    page.slug,
    rsvp({ ticketId: hidden.id, accessCode: 'private123' }),
  );
  assert.equal(receipt.ticketName, 'Invited guests');
  assert.equal(receipt.onlineUrl, 'https://example.test/private-meeting');
  assert.match(receipt.checkInCode, /^[a-f0-9-]{36}$/);
  assert.equal(
    (
      await accessRoute.POST(
        req({ accessCode: 'PRIVATE123' }, 'https://evil.test'),
        { params: Promise.resolve({ slug: page.slug }) },
      )
    ).status,
    403,
  );
});

test('ticket quotas, waitlist limits, disabled waitlist and registration windows are enforced in the database', async (t) => {
  const { pg } = await setup(t);
  const general = ticket({ capacity: 1, maxPerOrder: 1 }),
    vip = ticket({ name: 'VIP', capacity: 3 });
  const config = settings({
    tickets: [general, vip],
    waitlistLimit: 1,
    showRemaining: true,
  });
  const record = await save(config);
  const page = await publish({ revision: 1, capacity: 20 });
  const attempt = rsvp({ ticketId: general.id });
  const first = await registration.registerEventGuest(page.slug, attempt);
  assert.equal(first.status, 'going');
  assert.equal(
    (
      await registration.registerEventGuest(
        page.slug,
        rsvp({ ticketId: general.id }),
      )
    ).status,
    'waitlist',
  );
  await assert.rejects(
    registration.registerEventGuest(page.slug, rsvp({ ticketId: general.id })),
    /waitlist is full/,
  );
  assert.equal(
    (
      await registration.registerEventGuest(
        page.slug,
        rsvp({ ticketId: vip.id, partySize: 2 }),
      )
    ).status,
    'going',
  );
  assert.equal(
    (await registration.readPublicEvent(page.slug)).ticketing.tickets[0]
      .remaining,
    0,
  );
  await assert.rejects(
    save(settings({ tickets: [vip] }), record.revision),
    /cannot be deleted/,
  );
  await assert.rejects(
    save(
      settings({ tickets: [general, { ...vip, capacity: 1 }] }),
      record.revision,
    ),
    /below confirmed/,
  );
  const stopped = await save(
    { ...config, waitlistEnabled: false },
    record.revision,
  );
  await assert.rejects(
    registration.registerEventGuest(page.slug, rsvp({ ticketId: general.id })),
    /waitlist is closed/,
  );
  await registration.manageEventRsvp(page.slug, {
    manageToken: attempt.manageToken,
    cancel: true,
  });
  assert.equal(
    (
      await registration.registerEventGuest(
        page.slug,
        rsvp({ ticketId: general.id }),
      )
    ).status,
    'going',
  );
  const future = new Date(Date.now() + 86400000).toISOString();
  await save({ ...config, opensAt: future }, stopped.revision);
  assert.equal((await registration.readPublicEvent(page.slug)).open, false);
  await assert.rejects(
    registration.registerEventGuest(page.slug, rsvp({ ticketId: vip.id })),
    { status: 409 },
  );
  assert.equal(
    (
      await pg.query(
        'SELECT registered FROM event_registrations WHERE event_id=$1',
        [eventId],
      )
    ).rows[0].registered,
    3,
  );
  assert.equal(
    (await registration.registerEventGuest(page.slug, attempt)).status,
    'cancelled',
    'exact replay resolves despite a changed catalog',
  );
});

test('required, conditional, ticket-specific and agreement questions retain private answer snapshots', async (t) => {
  await setup(t);
  const general = ticket(),
    meal = question();
  const details = question({
    label: 'Dietary details',
    type: 'paragraph',
    options: [],
    condition: { questionId: meal.id, equals: 'Vegetarian' },
  });
  const consent = question({
    label: 'I agree to the event terms',
    type: 'terms',
    options: [],
  });
  const config = settings({
    tickets: [general],
    questions: [meal, details, consent],
  });
  await save(config);
  const page = await publish({ revision: 1 });
  await assert.rejects(
    registration.registerEventGuest(page.slug, rsvp({ ticketId: general.id })),
    /Meal preference/,
  );
  await assert.rejects(
    registration.registerEventGuest(
      page.slug,
      rsvp({
        ticketId: general.id,
        answers: { [meal.id]: 'Vegetarian', [consent.id]: true },
      }),
    ),
    /Dietary details/,
  );
  const attempt = rsvp({
    ticketId: general.id,
    answers: {
      [meal.id]: 'Standard',
      [details.id]: 'Hidden answer must be ignored',
      [consent.id]: true,
    },
    trackingSource: 'poster-qr',
  });
  const receipt = await registration.registerEventGuest(page.slug, attempt);
  assert.equal(receipt.answers.length, 2);
  assert(!JSON.stringify(receipt.answers).includes('Hidden answer'));
  const guests = await asOwner(() => store.readEventGuests(eventId));
  assert.equal(guests.guests[0].trackingSource, 'poster-qr');
  assert.equal(guests.guests[0].answers[0].label, 'Meal preference');
  const report = await asOwner(() =>
    ticketStore.eventRegistrationReport(eventId),
  );
  assert.equal(report.sources[0].label, 'poster-qr');
  assert.equal(report.sources[0].people, 1);
  const modified = await registration.manageEventRsvp(page.slug, {
    manageToken: attempt.manageToken,
    revision: receipt.revision,
    update: { name: 'Sam Updated', answers: attempt.answers },
  });
  assert.equal(modified.name, 'Sam Updated');
  assert.equal(modified.revision, receipt.revision + 1);
  const replay = await registration.manageEventRsvp(page.slug, {
    manageToken: attempt.manageToken,
    revision: receipt.revision,
    update: { name: 'Sam Updated', answers: attempt.answers },
  });
  assert.equal(replay.revision, modified.revision);
  await assert.rejects(
    registration.manageEventRsvp(page.slug, {
      manageToken: attempt.manageToken,
      revision: receipt.revision,
      update: { name: 'Stale edit', answers: attempt.answers },
    }),
    { status: 409 },
  );
  assert.throws(
    () =>
      ticketing.ticketingSettingsSchema.parse({ questions: [details, meal] }),
    /earlier/,
  );
});

test('admission code only identifies a ticket to its authenticated host, respects windows and rejects duplicate entry', async (t) => {
  await setup(t);
  const general = ticket({
    checkInOpensAt: new Date(Date.now() + 3600000).toISOString(),
  });
  const config = settings({
    tickets: [general],
    onlineUrl: 'https://example.test/private',
  });
  await save(config);
  const page = await publish({ revision: 1 });
  const attempt = rsvp({ ticketId: general.id });
  const receipt = await registration.registerEventGuest(page.slug, attempt);
  const body = {
    code: receipt.checkInCode,
    checkIn: true,
    revision: receipt.revision,
  };
  assert.equal((await checkinRoute.POST(req(body), context)).status, 401);
  await assert.rejects(
    runAsUser(foreign, () => ticketStore.checkInEventTicket(eventId, body)),
    { status: 404 },
  );
  await assert.rejects(
    asOwner(() => ticketStore.checkInEventTicket(eventId, body)),
    /entry window/,
  );
  await save({ ...config, tickets: [{ ...general, checkInOpensAt: null }] }, 1);
  const guest = await asOwner(() =>
    ticketStore.checkInEventTicket(eventId, body),
  );
  assert(guest.checkedInAt);
  await assert.rejects(
    asOwner(() => ticketStore.checkInEventTicket(eventId, body)),
    /already checked in/,
  );
  assert.equal(
    (
      await registration.manageEventRsvp(page.slug, {
        manageToken: attempt.manageToken,
      })
    ).allowEdits,
    false,
  );
  await assert.rejects(
    registration.manageEventRsvp(page.slug, {
      manageToken: attempt.manageToken,
      cancel: true,
    }),
    { status: 404 },
  );
  await assert.rejects(
    registration.manageEventRsvp(page.slug, {
      manageToken: receipt.checkInCode,
    }),
    /./,
    'an admission code is never a management token',
  );
});

test('calendar downloads use exact timestamps, escape injected properties and fold multibyte text safely', async (t) => {
  await setup(t);
  const initial = await publish();
  assert.equal(
    (
      await calendarRoute.GET(new Request('https://studio.example/calendar'), {
        params: Promise.resolve({ slug: initial.slug }),
      })
    ).status,
    409,
  );
  const config = settings({
    startsAt: '2036-10-24T18:00:00-06:00',
    endsAt: '2036-10-24T20:00:00-06:00',
    timeZone: 'America/Edmonton',
  });
  await save(config);
  const response = await calendarRoute.GET(
    new Request('https://studio.example/calendar'),
    { params: Promise.resolve({ slug: initial.slug }) },
  );
  assert.equal(response.status, 200);
  assert.match(response.headers.get('Content-Type'), /text\/calendar/);
  const ics = await response.text();
  assert.match(ics, /DTSTART:20361025T000000Z/);
  assert.match(ics, /DTEND:20361025T020000Z/);
  const malicious = ticketing.eventCalendar(
    {
      slug: 'a',
      title: 'é'.repeat(100) + '\nBEGIN:VEVENT',
      description: 'a;b,c\\d',
      venue: '',
      startsAt: config.startsAt,
      endsAt: config.endsAt,
    },
    'https://example.test/e/a',
  );
  assert.equal(malicious.split('\r\nBEGIN:VEVENT').length, 2);
  for (const line of malicious.split('\r\n'))
    assert(Buffer.byteLength(line, 'utf8') <= 75);
  assert(malicious.includes('DESCRIPTION:a\\;b\\,c\\\\d'));
});

test('unified schedules stay private until publication and update snapshot and calendar atomically', async (t) => {
  const { pg, campaign } = await setup(t);
  const oldStart = '2036-10-24T18:00:00.000Z',
    oldEnd = '2036-10-24T19:00:00.000Z',
    newEnd = '2036-10-24T21:00:00.000Z';
  const config = await save(
    settings({
      startsAt: oldStart,
      endsAt: oldEnd,
      timeZone: 'UTC',
      closesAt: '2036-10-24T20:00:00.000Z',
    }),
  );
  const page = await publish({
    revision: 1,
    ticketingRevision: config.revision,
  });
  const edited = {
    ...campaign,
    revision: 2,
    lifecycle: {
      startsAt: oldStart,
      endsAt: newEnd,
      timeZone: 'UTC',
      settlement: 'auto',
    },
  };
  await pg.query('UPDATE campaigns SET payload=$1,revision=2 WHERE id=$2', [
    edited,
    eventId,
  ]);
  assert.equal((await registration.readPublicEvent(page.slug)).endsAt, oldEnd);
  const savedSettings = await asOwner(() =>
    ticketStore.readEventTicketing(eventId),
  );
  await assert.rejects(
    save({ ...savedSettings.settings, endsAt: newEnd }, savedSettings.revision),
    { status: 409 },
  );
  const request = {
    revision: page.revision,
    designRevision: 2,
    ticketingRevision: savedSettings.revision,
    state: 'open',
    capacity: 20,
    canvasId: null,
  };
  const published = await asOwner(() =>
    registration.saveEventRegistration(eventId, request),
  );
  const nextSettings = await asOwner(() =>
    ticketStore.readEventTicketing(eventId),
  );
  assert.equal(published.snapshot.startsAt, oldStart);
  assert.equal(published.snapshot.endsAt, newEnd);
  assert.equal(nextSettings.settings.endsAt, newEnd);
  assert.equal(nextSettings.revision, savedSettings.revision + 1);
  assert.equal((await registration.readPublicEvent(page.slug)).endsAt, newEnd);
  assert.equal(
    (await asOwner(() => registration.saveEventRegistration(eventId, request)))
      .revision,
    published.revision,
  );
  edited.revision = 3;
  edited.lifecycle.endsAt = '2036-10-24T22:00:00.000Z';
  await pg.query('UPDATE campaigns SET payload=$1,revision=3 WHERE id=$2', [
    edited,
    eventId,
  ]);
  const closed = await asOwner(() =>
    registration.saveEventRegistration(eventId, {
      ...request,
      state: 'closed',
      revision: published.revision,
      designRevision: 3,
      ticketingRevision: nextSettings.revision,
    }),
  );
  assert.equal(closed.snapshot.endsAt, newEnd);
  assert.equal(
    (await asOwner(() => ticketStore.readEventTicketing(eventId))).settings
      .endsAt,
    newEnd,
  );
});

test('publication rejects a ticket-settings revision changed after review without writing a schedule', async (t) => {
  const { pg, campaign } = await setup(t);
  const config = await save(
    settings({
      startsAt: '2036-10-24T18:00:00Z',
      endsAt: '2036-10-24T19:00:00Z',
    }),
  );
  const page = await publish({
    revision: 1,
    ticketingRevision: config.revision,
  });
  const edited = {
    ...campaign,
    revision: 2,
    lifecycle: {
      startsAt: '2036-10-24T18:00:00Z',
      endsAt: '2036-10-24T21:00:00Z',
      timeZone: 'UTC',
      settlement: 'auto',
    },
  };
  await pg.query('UPDATE campaigns SET payload=$1,revision=2 WHERE id=$2', [
    edited,
    eventId,
  ]);
  await save(
    { ...config.settings, closedMessage: 'Contact the host' },
    config.revision,
  );
  await assert.rejects(
    asOwner(() =>
      registration.saveEventRegistration(eventId, {
        revision: page.revision,
        designRevision: 2,
        ticketingRevision: config.revision,
        state: 'open',
        capacity: 20,
        canvasId: null,
      }),
    ),
    { status: 409 },
  );
  assert.equal(
    (await registration.readPublicEvent(page.slug)).endsAt,
    '2036-10-24T19:00:00Z',
  );
  assert.equal(
    (await asOwner(() => store.readEventRegistration(eventId))).revision,
    page.revision,
  );
});

test('fresh public listing settings validate the owned schedule without publishing its calendar', async (t) => {
  const { pg, campaign } = await setup(t);
  const lifecycle = {
    startsAt: '2036-10-24T18:00:00.000Z',
    endsAt: '2036-10-24T21:00:00.000Z',
    timeZone: 'UTC',
    settlement: 'auto',
  };
  await pg.query('UPDATE campaigns SET payload=$1 WHERE id=$2', [{ ...campaign, lifecycle }, eventId]);
  const intent = settings({ listing: 'public' });
  const configured = await save(intent);
  assert.equal(configured.settings.startsAt, null);
  assert.equal(configured.settings.endsAt, null);
  assert.equal((await save(intent)).revision, configured.revision);
  const draft = await asOwner(() => store.readEventRegistration(eventId));
  assert.equal(draft.state, 'draft');
  assert.equal(draft.snapshot, null);
  const request = { revision: draft.revision, designRevision: 1, ticketingRevision: configured.revision, state: 'open', capacity: 20, canvasId: null };
  const published = await asOwner(() => registration.saveEventRegistration(eventId, request));
  assert.equal(published.snapshot.startsAt, lifecycle.startsAt);
  assert.equal(published.snapshot.endsAt, lifecycle.endsAt);
  const calendar = await asOwner(() => ticketStore.readEventTicketing(eventId));
  assert.equal(calendar.settings.startsAt, lifecycle.startsAt);
  assert.equal(calendar.settings.endsAt, lifecycle.endsAt);
  await assert.rejects(save({ ...calendar.settings, closedMessage: 'A stale change' }, configured.revision), { status: 409 });
});

test('public listing setup cannot bypass the owned lifecycle, ownership or active-event guards', async (t) => {
  const { pg, campaign } = await setup(t);
  const intent = settings({ listing: 'public' });
  await assert.rejects(save(intent), /Public directory listings need exact event start and end times/);
  const lifecycle = { startsAt: '2036-10-24T18:00:00.000Z', endsAt: '2036-10-24T21:00:00.000Z', timeZone: 'UTC', settlement: 'auto' };
  const current = { ...campaign, lifecycle };
  await pg.query('UPDATE campaigns SET payload=$1 WHERE id=$2', [current, eventId]);
  await assert.rejects(save({ ...intent, startsAt: lifecycle.startsAt, endsAt: lifecycle.endsAt }), { status: 409 });
  await assert.rejects(runAsUser(foreign, () => ticketStore.saveEventTicketing(eventId, { revision: 0, settings: intent })), { status: 404 });
  const configured = await save(intent);
  await pg.query('UPDATE campaigns SET payload=$1 WHERE id=$2', [{ ...current, archived: true }, eventId]);
  await assert.rejects(save({ ...intent, closedMessage: 'Archived change' }, configured.revision), { status: 409 });
  assert.equal((await asOwner(() => ticketStore.readEventTicketing(eventId))).settings.closedMessage, '');
});

test('public settings keep reviewed dates when private dates change and publication still requires a complete schedule', async (t) => {
  const { pg, campaign } = await setup(t);
  const lifecycle = { startsAt: '2036-10-24T18:00:00.000Z', endsAt: '2036-10-24T21:00:00.000Z', timeZone: 'UTC', settlement: 'auto' };
  await pg.query('UPDATE campaigns SET payload=$1 WHERE id=$2', [{ ...campaign, lifecycle }, eventId]);
  const configured = await save(settings({ listing: 'public' }));
  const draft = await asOwner(() => store.readEventRegistration(eventId));
  const published = await asOwner(() => registration.saveEventRegistration(eventId, { revision: draft.revision, designRevision: 1, ticketingRevision: configured.revision, state: 'open', capacity: 20, canvasId: null }));
  const calendar = await asOwner(() => ticketStore.readEventTicketing(eventId));
  const nextLifecycle = { ...lifecycle, endsAt: undefined };
  await pg.query('UPDATE campaigns SET payload=$1,revision=2 WHERE id=$2', [{ ...campaign, revision: 2, lifecycle: nextLifecycle }, eventId]);
  const saved = await save({ ...calendar.settings, closedMessage: 'Contact the host' }, calendar.revision);
  const stillPublic = await registration.readPublicEvent(published.slug);
  assert.equal(stillPublic.startsAt, lifecycle.startsAt);
  assert.equal(stillPublic.endsAt, lifecycle.endsAt);
  await assert.rejects(asOwner(() => registration.saveEventRegistration(eventId, { revision: published.revision, designRevision: 2, ticketingRevision: saved.revision, state: 'open', capacity: 20, canvasId: null })), /Public directory listings need exact event start and end times/);
  assert.equal((await registration.readPublicEvent(published.slug)).endsAt, lifecycle.endsAt);
  assert.equal((await asOwner(() => ticketStore.readEventTicketing(eventId))).revision, saved.revision);
});

test('a private schedule change during listing setup rejects the stale write without publishing dates', async (t) => {
  const { pg, db, campaign } = await setup(t);
  const lifecycle = { startsAt: '2036-10-24T18:00:00.000Z', endsAt: '2036-10-24T21:00:00.000Z', timeZone: 'UTC', settlement: 'auto' };
  await pg.query('UPDATE campaigns SET payload=$1 WHERE id=$2', [{ ...campaign, lifecycle }, eventId]);
  const configured = await save(settings());
  let raced = false;
  state.db = {
    prepare(sql) {
      if (!sql.startsWith('UPDATE event_registrations SET ticketing=')) return db.prepare(sql);
      return {
        bind(...values) {
          const query = db.prepare(sql).bind(...values);
          return {
            async first() {
              raced = true;
              await pg.query('UPDATE campaigns SET payload=$1,revision=2 WHERE id=$2', [{ ...campaign, revision: 2, lifecycle: { ...lifecycle, endsAt: undefined } }, eventId]);
              return query.first();
            },
          };
        },
      };
    },
  };
  try {
    await assert.rejects(save({ ...configured.settings, listing: 'public' }, configured.revision), { status: 409 });
  } finally {
    state.db = db;
  }
  assert.equal(raced, true);
  const unchanged = await asOwner(() => ticketStore.readEventTicketing(eventId));
  assert.equal(unchanged.revision, configured.revision);
  assert.equal(unchanged.settings.listing, 'unlisted');
  assert.equal(unchanged.settings.startsAt, null);
  assert.equal((await asOwner(() => store.readEventRegistration(eventId))).snapshot, null);
});
