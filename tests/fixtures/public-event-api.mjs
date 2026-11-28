// Public routes execute unchanged against a disposable PostgreSQL-compatible DB.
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
const { blankCampaign } = await import('../../lib/document.ts');
const registration = await import('../../lib/event-registration-store.ts');
const operations = await import('../../lib/event-operations-store.ts');
const ticketing = await import('../../lib/event-ticketing-store.ts');
const links = await import('../../lib/event-link-store.ts');
const seriesStore = await import('../../lib/event-series-store.ts');
const { readEventCopy } = await import('../../lib/event-copy-store.ts');
const { generateSeriesSchedule } = await import('../../lib/event-series.ts');
const routes = Object.fromEntries(
  await Promise.all(
    ['', 'orders', 'manage', 'tickets', 'calendar', 'quote', 'series', 'series/calendar', 'hub', 'sessions'].map(async (name) => [
      name,
      await import(
        '../../app/api/events/public/[slug]/' +
          (name ? name + '/' : '') +
          'route.ts'
      ),
    ]),
  ),
);
const { pg, db } = await testDatabase();
state.db = db;
state.env = {};
globalThis.fetch = async () => {
  throw Error('External network is blocked by the public event fixture.');
};
const owner = {
  id: 'owner',
  email: 'owner@example.test',
  workosId: 'workos_owner',
};
const owned = (work) => runAsUser(owner, work);
const eventId = 'a0000000-0000-4000-8000-000000000011';
const ticketId = 'a0000000-0000-4000-8000-000000000021';
const questionId = 'a0000000-0000-4000-8000-000000000031';
let seeded = false;

async function publish(state = 'open') {
  return owned(async () =>
    registration.saveEventRegistration(eventId, {
      revision: (await operations.readEventRegistration(eventId)).revision,
      designRevision: 1,
      state,
      capacity: 2,
      canvasId: null,
    }),
  );
}
async function seed(options = {}) {
  if (seeded)
    throw Error('Create a fresh fixture process for each public event.');
  seeded = true;
  const groupId = 'a0000000-0000-4000-8000-000000000001';
  await pg.query(
    "INSERT INTO campaign_groups(id,owner_id,name,updated_at) VALUES($1,'owner','Northstar',now())",
    [groupId],
  );
  const campaign = {
    ...blankCampaign('Dinner with neighbours', groupId),
    id: eventId,
    revision: 1,
    ...(options.eventLocation ? { eventLocation: options.eventLocation } : {}),
    event: {
      title: 'Dinner with neighbours',
      organizer: 'Northstar',
      description: 'A shared table and an evening with neighbours.',
      date: '24 October 2036',
      time: '6 PM',
      venue:
        options.eventLocation?.address.label.slice(0, 300) ??
        'Garden Hall, Edmonton',
      website: '',
    },
  };
  await pg.query(
    'INSERT INTO campaigns(id,owner_id,name,group_id,payload,revision,updated_at) VALUES($1,$2,$3,$4,$5,1,now())',
    [eventId, owner.id, campaign.name, groupId, campaign],
  );
  await owned(() =>
    ticketing.saveEventTicketing(eventId, {
      revision: 0,
      settings: {
        startsAt: '2036-10-25T00:00:00Z',
        endsAt: '2036-10-25T03:00:00Z',
        timeZone: 'America/Edmonton',
        allowEdits: true,
        waitlistEnabled: options.waitlistEnabled ?? true,
        questions: [
          {
            id: questionId,
            label: 'Dietary preferences',
            type: 'multiple',
            required: true,
            options: ['Vegetarian', 'Gluten-free'],
            ticketIds: [],
            condition: null,
          },
        ],
        tickets: [
          {
            id: ticketId,
            name: 'General admission',
            description: '',
            capacity: 2,
            minPerOrder: 1,
            maxPerOrder: 2,
            opensAt: null,
            closesAt: null,
            hidden: false,
            accessCode: '',
            checkInOpensAt: null,
            checkInClosesAt: null,
          },
        ],
        ...options.settings,
      },
    }),
  );
  await publish();
  const saved = await owned(async () =>
    links.saveEventLink(eventId, {
      revision: (await operations.readEventRegistration(eventId)).revision,
      slug: options.slug ?? 'rsvp-route-fixture',
    }),
  );
  return { eventId, ticketId, questionId, ...saved };
}
async function dispatch(message) {
  if (message.operation === 'seed') return seed(message.options);
  if (message.operation === 'create-series') {
    const preview = await owned(() => readEventCopy(eventId));
    const result = await owned(() =>
      seriesStore.createEventSeries(eventId, {
        requestId: crypto.randomUUID(),
        title: 'Neighbour dinners',
        mode: 'dates',
        timeZone: 'America/Edmonton',
        includePosters: false,
        revisions: preview.revisions,
        instances: generateSeriesSchedule({
          title: 'Neighbour dinner',
          firstStart: '2036-11-01T18:00',
          count: 3,
          duration: 180,
          interval: 10080,
        }),
      }),
    );
    const pages = [];
    for (const [index, campaign] of result.campaigns.entries()) {
      if (index === 2) continue;
      const current = await owned(() =>
        ticketing.readEventTicketing(campaign.id),
      );
      await owned(() =>
        ticketing.saveEventTicketing(campaign.id, {
          revision: current.revision,
          settings: {
            ...current.settings,
            listing: index === 0 ? 'public' : 'unlisted',
          },
        }),
      );
      const record = await owned(() =>
        operations.readEventRegistration(campaign.id),
      );
      pages.push(
        await owned(() =>
          registration.saveEventRegistration(campaign.id, {
            revision: record.revision,
            designRevision: campaign.revision,
            state: 'open',
            capacity: 2,
            canvasId: null,
          }),
        ),
      );
    }
    return { result, pages };
  }
  if (message.operation === 'close') return publish('closed');
  if (message.operation === 'alias')
    return owned(async () =>
      links.saveEventLink(eventId, {
        revision: (await operations.readEventRegistration(eventId)).revision,
        slug: message.slug,
      }),
    );
  if (message.operation === 'inspect') {
    const rows = await pg.query(
      'SELECT id,name,email,status,party_size,answers FROM event_guests WHERE event_id=$1 ORDER BY id',
      [eventId],
    );
    const registration = await pg.query(
      "SELECT registered,(SELECT COALESCE(sum(party_size),0)::integer FROM event_guests g WHERE g.event_id=r.event_id AND g.status='waitlist') AS waitlisted FROM event_registrations r WHERE event_id=$1",
      [eventId],
    );
    return { guests: rows.rows, ...registration.rows[0] };
  }
  const { path, method = 'GET', body } = message;
  const url = new URL(path, message.origin ?? 'https://public.example');
  const match =
    /^\/api\/events\/public\/([^/]+)(?:\/(series\/calendar|[^/]+))?$/.exec(
      url.pathname,
    );
  if (!match || !routes[match[2] ?? '']?.[method])
    throw Error('Unsupported isolated public API: ' + method + ' ' + path);
  const request = new Request(url, {
    method,
    headers: { Origin: url.origin, 'Content-Type': 'application/json' },
    ...(body ? { body } : {}),
  });
  const response = await routes[match[2] ?? ''][method](request, {
    params: Promise.resolve({ slug: decodeURIComponent(match[1]) }),
  });
  return {
    status: response.status,
    headers: Object.fromEntries(response.headers),
    body: await response.text(),
  };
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
