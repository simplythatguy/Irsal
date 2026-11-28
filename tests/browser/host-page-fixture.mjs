// The host event page harness with its reads answered in place. Writes are recorded, every
// other API call is blocked.
import { readFile } from 'node:fs/promises';
import { expect } from '@playwright/test';

export const eventId = 'b0000000-0000-4000-8000-000000000001';
const hour = 3600000;
const uuid = (n) => 'b0000000-0000-4000-8000-' + String(n).padStart(12, '0');
const poster = await readFile(new URL('../../public/landing/art.webp', import.meta.url));

const spotPoint = { lat: 53.52, lng: -113.52 };
const snapshot = (startsAt, endsAt, spot = false) => ({
  title: 'Welcome Back Night',
  organizer: 'Northgate Student Union',
  description: 'Music, food trucks and the first night back together.',
  date: 'Friday 30 October',
  time: '7:00 PM',
  venue: 'Student Union Courtyard',
  location: spot ? { address: 'Student Union Courtyard', ...spotPoint } : null,
  website: '',
  startsAt,
  endsAt,
  timeZone: 'UTC',
  coverAssetId: uuid(90),
});

function campaign({ startsAt, endsAt, settlement = 'auto', spot = false }) {
  return {
    ...(spot
      ? { eventLocation: { address: { label: 'Student Union Courtyard', lat: 53.5201, lng: -113.5201 }, ...spotPoint } }
      : {}),
    id: eventId,
    campaignId: uuid(2),
    name: 'Welcome Back Night',
    brief: '',
    event: {
      title: 'Welcome Back Night',
      organizer: 'Northgate Student Union',
      date: 'Friday 30 October',
      time: '7:00 PM',
      venue: 'Student Union Courtyard',
      description: 'Music, food trucks and the first night back together.',
      website: '',
    },
    lifecycle: { startsAt, endsAt, timeZone: 'UTC', settlement },
    document: {
      version: 1,
      background: '#ffffff',
      layers: [{ id: 'art', type: 'image', src: '/api/assets/' + uuid(90), x: 0, y: 0, width: 1080, height: 1350 }],
      overrides: {},
    },
    captions: {},
    destinations: [],
    updatedAt: new Date().toISOString(),
    revision: 4,
    messages: [],
  };
}

function plan() {
  const titles = ['Book the courtyard', 'Confirm food trucks', 'Order wristbands', 'Brief the door team', 'Print the run of show', 'Test the speakers', 'Post the reminder', 'Set up the check-in table', 'Send thank-you notes'];
  return {
    eventId,
    revision: 7,
    updatedAt: new Date().toISOString(),
    plan: {
      kind: 'gathering',
      goal: '',
      target: null,
      currency: 'CAD',
      tasks: titles.map((title, i) => ({ id: uuid(100 + i), title, phase: 'prepare', done: i < 3, status: i < 3 ? 'done' : 'todo', due: null, owner: '', notes: '' })),
      agenda: [
        { id: uuid(200), title: 'Doors open', time: '00:00', duration: 1440, owner: '', notes: '', done: false },
      ],
      expenses: [],
      reflection: '',
    },
  };
}

export const moments = {
  draft: { offset: [72 * hour, 75 * hour], registration: 'draft' },
  live: { offset: [72 * hour, 75 * hour], registration: 'open' },
  'event-day': { offset: [-hour, 2 * hour], registration: 'open' },
  settled: { offset: [-72 * hour, -69 * hour], registration: 'closed', settlement: 'settled' },
};

const day = (offset) => new Date(Date.now() + offset * 24 * hour).toISOString().slice(0, 10);
const ticket = (price) => ({ id: uuid(300), name: 'General', description: '', price, capacity: null, minPerOrder: 1, maxPerOrder: 4, opensAt: null, closesAt: null, hidden: false, accessCode: '', checkInOpensAt: null, checkInClosesAt: null });
const attributed = (id, platform, account, going, checkedIn) => ({ id: uuid(id), event: 'Welcome Back Night', platform, account, post_type: 'post', posted_at: new Date().toISOString(), going, checked_in: checkedIn });

export async function openHost(page, moment, { dark = false, stalled = false, paid = false, spot = false } = {}) {
  const { offset, registration, settlement } = moments[moment];
  const startsAt = new Date(Date.now() + offset[0]).toISOString();
  const endsAt = new Date(Date.now() + offset[1]).toISOString();
  const writes = [];
  const blocked = [];
  let record = plan();
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const base = '/api/events/' + eventId;
    if (url.pathname === base + '/registration')
      return route.fulfill({
        json: {
          eventId, revision: 2, slug: 'welcome-back', publicSlug: 'welcome-back', state: registration,
          capacity: 150, registered: 42,
          snapshot: registration === 'draft' ? null : snapshot(startsAt, endsAt, spot),
          designRevision: 4, updatedAt: startsAt,
        },
      });
    if (url.pathname === base + '/guests')
      return route.fulfill({ json: { guests: [], summary: { going: 42, waitlist: 0, cancelled: 0, checkedIn: moment === 'settled' ? 38 : 28, total: 42 }, limit: 100, truncated: false, nextCursor: null } });
    if (url.pathname === base + '/plan') {
      if (request.method() === 'PUT') {
        const body = request.postDataJSON();
        writes.push(body);
        record = { ...record, revision: record.revision + 1, plan: body.plan };
      }
      return route.fulfill({ json: record });
    }
    if (url.pathname === base + '/ticketing')
      return route.fulfill({ json: { eventId, revision: 1, counts: {}, settings: { currency: 'cad', tickets: [ticket(paid ? 1500 : 0)], questions: [], faqs: [], agenda: [], listing: 'unlisted' } } });
    if (url.pathname === base + '/reports')
      return route.fulfill({
        json: {
          tickets: [], sources: [], events: [], scope: 'event', generatedAt: new Date().toISOString(),
          daily: [{ date: day(stalled ? -4 : 0), registrations: 3, people: 3 }],
          posts:
            moment === 'settled'
              ? [attributed(400, 'instagram', '@northgatesu', 20, 17), attributed(401, 'linkedin', 'Northgate SU', 12, 9)]
              : [attributed(400, 'instagram', '@northgatesu', 18, 0), attributed(401, 'x', '@northgate', 6, 0)],
        },
      });
    if (url.pathname === base + '/messages')
      return route.fulfill({
        json: {
          configuration: { provider: 'test', configured: true, sending: 'test' },
          audiences: {},
          items: [{ id: uuid(500), kind: 'message', revision: 1, state: 'confirmed', audience: 'going', subject: '', message: 'See you Friday', pageRevision: 1, recipientCount: 42, counts: { recipients: 42, delivered: 0, failed: 0, cancelled: 0 }, sendAt: new Date(Date.now() + 30 * hour).toISOString(), createdAt: startsAt, expiresAt: startsAt, confirmedAt: startsAt, cancelledAt: null }],
        },
      });
    if (url.pathname === base + '/communications') return route.fulfill({ json: { configuration: {}, items: [] } });
    if (url.pathname === base + '/discounts')
      return route.fulfill({ json: { eventId, revision: 0, settings: { currency: 'cad', offers: [] }, uses: {} } });
    if (url.pathname === '/api/publish')
      return route.fulfill({ json: { deliveries: moment === 'draft' ? [] : [{ status: 'published' }, { status: 'published' }, { status: 'published' }] } });
    if (url.pathname === '/api/assets/' + uuid(90))
      return route.fulfill({ body: poster, contentType: 'image/webp' });
    if (url.pathname === '/api/events/public/welcome-back/series') return route.fulfill({ json: { events: [] } });
    if (url.pathname === '/api/events/public/welcome-back' && registration !== 'draft') {
      const { coverAssetId, ...published } = snapshot(startsAt, endsAt, spot);
      return route.fulfill({
        json: {
          ...published,
          slug: 'welcome-back',
          open: registration === 'open',
          full: false,
          cover: '/api/assets/' + coverAssetId,
        },
      });
    }
    if (url.pathname.startsWith('/api/events/public/')) return route.fulfill({ status: 404, json: { error: 'Not found' } });
    // No Maps key: a pinned spot keeps its drawn map unless the test installs the Maps double.
    if (url.pathname === '/api/maps/public-config') return route.fulfill({ json: { available: false } });
    blocked.push(request.method() + ' ' + url.pathname);
    return route.fulfill({ status: 503, json: { error: 'Unmocked API blocked by host page fixture.' } });
  });
  await page.goto('/contact');
  await page.waitForLoadState('networkidle');
  await page.evaluate(
    async ({ campaign, dark }) => {
      const harness = await import('/tests/browser/host-page-harness.mjs');
      harness.mountHostPage(campaign, { dark });
    },
    { campaign: campaign({ startsAt, endsAt, settlement, spot }), dark },
  );
  await expect(page.getByRole('textbox', { name: 'Event name' })).toBeVisible();
  return { writes, blocked, calls: () => page.evaluate(() => window.__hostPageCalls) };
}

