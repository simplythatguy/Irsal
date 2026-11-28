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

const sessions = await import('../../lib/event-sessions-store.ts');
const hostRoute = await import('../../app/api/events/[id]/sessions/route.ts');
const publicRoute =
  await import('../../app/api/events/public/[slug]/sessions/route.ts');
const { pg, db } = await testDatabase();
state.db = db;
state.env = {};
globalThis.fetch = async () => {
  throw Error('External requests blocked by sessions fixture.');
};
const owner = {
  id: 'owner',
  email: 'owner@example.test',
  workosId: 'workos_owner',
};
const owned = (fn) => runAsUser(owner, fn);
const eventId = 'a0000000-0000-4000-8000-000000000011';
let slug;
const capability = { kind: 'order', manageToken: 'a'.repeat(64) };
const other = { kind: 'rsvp', manageToken: 'b'.repeat(64) };
async function seed() {
  const groupId = 'a0000000-0000-4000-8000-000000000001';
  const campaign = {
    ...blankCampaign('Neighbourhood evening', groupId),
    id: eventId,
    revision: 1,
    event: {
      title: 'Neighbourhood evening',
      organizer: 'Northstar',
      description: 'An evening with neighbours.',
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
    "INSERT INTO campaigns(id,owner_id,name,group_id,payload,revision,updated_at) VALUES($1,'owner','Neighbourhood evening',$2,$3,1,now())",
    [eventId, groupId, campaign],
  );
  const r = await owned(() =>
    registration.saveEventRegistration(eventId, {
      revision: 0,
      designRevision: 1,
      state: 'open',
      capacity: 20,
      canvasId: null,
    }),
  );
  slug = r.slug;
  for (const [i, cap] of [other].entries())
    await registration.registerEventGuest(slug, {
      requestId: crypto.randomUUID(),
      manageToken: cap.manageToken,
      name: 'Private guest ' + i,
      email: 'private' + i + '@example.test',
      partySize: 1,
      website: '',
    });
  const orders = await import('../../lib/event-order-store.ts');
  await orders.registerEventOrder(slug, {
    requestId: crypto.randomUUID(),
    manageToken: capability.manageToken,
    name: 'Avery',
    email: 'avery@example.test',
    website: '',
    items: [{ ticketId: null, quantity: 2, answers: {}, attendees: [] }],
  });
  return { eventId, slug, capability, other };
}
async function dispatch(message) {
  if (message.operation === 'seed') return seed();
  if (message.operation === 'inspect')
    return owned(() => sessions.readEventSessions(eventId));
  if (message.operation === 'remote-save') {
    return owned(async () => {
      const current = await sessions.readEventSessions(eventId);
      return sessions.writeEventSessions(eventId, {
        action: 'save',
        requestId: crypto.randomUUID(),
        revision: current.revision,
        draft: {
          ...current.draft,
          sessions: current.draft.sessions.map((session, index) =>
            index ? session : { ...session, ...message.patch },
          ),
        },
      });
    });
  }
  if (message.operation === 'other-agenda')
    return sessions.readAttendeeSessions(slug, other);
  if (message.operation === 'cancel')
    return pg
      .query(
        "UPDATE event_guests SET status='cancelled' WHERE event_id=$1 AND order_id IS NOT NULL",
        [eventId],
      )
      .then(() => true);
  const url = new URL(message.path, message.origin),
    method = message.method;
  const request = new Request(url, {
    method,
    headers: { Origin: url.origin, 'Content-Type': 'application/json' },
    ...(message.body ? { body: message.body } : {}),
  });
  const response = url.pathname.startsWith('/api/events/public/')
    ? await publicRoute.POST(request, { params: Promise.resolve({ slug }) })
    : await owned(() =>
        hostRoute[method](request, {
          params: Promise.resolve({ id: eventId }),
        }),
      );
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
process.on('disconnect', () => process.exit(0));
process.send({ ready: true });
