import { mkdir } from 'node:fs/promises';
import { test, expect } from '@playwright/test';

const shots = 'work/g3/shots/manage-harness';
const eventId = 'c0000000-0000-4000-8000-000000000001';
const hour = 3600000;
const uuid = (n) => 'c0000000-0000-4000-8000-' + String(n).padStart(12, '0');
const day = (offset) => new Date(Date.now() + offset * 24 * hour).toISOString().slice(0, 10);

const moments = {
  draft: { offset: [72 * hour, 75 * hour], registration: 'draft' },
  live: { offset: [96 * hour, 99 * hour], registration: 'open' },
  'event-day': { offset: [-hour, 2 * hour], registration: 'open' },
  settled: { offset: [-72 * hour, -69 * hour], registration: 'closed', settled: true },
};

function campaign(startsAt, endsAt, settled) {
  return {
    id: eventId,
    campaignId: uuid(2),
    name: 'Welcome Back Night',
    brief: '',
    event: { title: 'Welcome Back Night', organizer: '', date: '', time: '', venue: 'Student Union Courtyard', description: '', website: '' },
    lifecycle: { startsAt, endsAt, timeZone: 'UTC', settlement: settled ? 'settled' : 'auto' },
    document: { version: 1, background: '#ffffff', layers: [], overrides: {} },
    captions: {},
    destinations: [],
    updatedAt: new Date().toISOString(),
    revision: 4,
    messages: [],
  };
}

const ticket = (price) => ({ id: uuid(300), name: 'General', description: '', price, capacity: null, minPerOrder: 1, maxPerOrder: 4, opensAt: null, closesAt: null, hidden: false, accessCode: '', checkInOpensAt: null, checkInClosesAt: null });

async function openManage(page, moment, { dark = false, paid = false, stalled = false, offers = [] } = {}) {
  const { offset, registration, settled } = moments[moment];
  const startsAt = new Date(Date.now() + offset[0]).toISOString();
  const endsAt = new Date(Date.now() + offset[1]).toISOString();
  const blocked = [];
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const base = '/api/events/' + eventId;
    const json = (body) => route.fulfill({ json: body });
    switch (url.pathname) {
      case base + '/registration':
        return json({ eventId, revision: 2, slug: 'welcome-back', publicSlug: 'welcome-back', state: registration, capacity: 150, registered: 42, snapshot: registration === 'draft' ? null : { startsAt, endsAt, timeZone: 'UTC' }, designRevision: 4, updatedAt: startsAt });
      case base + '/ticketing':
        return json({ eventId, revision: 1, counts: {}, settings: { currency: 'cad', tickets: [ticket(paid ? 1500 : 0)], questions: [{}, {}], faqs: [], agenda: [], listing: 'unlisted' } });
      case base + '/plan':
        return json({ eventId, revision: 7, updatedAt: startsAt, plan: { kind: 'gathering', goal: '', target: null, currency: 'USD', reflection: '', agenda: Array.from({ length: 6 }, (_, i) => ({ id: uuid(200 + i), title: 'Item ' + i, time: '19:00', duration: 30, owner: '', notes: '', done: false })), expenses: [{ id: uuid(250), title: 'Venue', estimated: 60000, actual: 42000 }], tasks: Array.from({ length: 9 }, (_, i) => ({ id: uuid(100 + i), title: 'Task ' + i, phase: 'prepare', done: i < 4, status: i < 4 ? 'done' : 'todo', due: null, owner: '', notes: '' })) } });
      case base + '/guests':
        return json({ guests: [], summary: { going: 42, waitlist: 0, cancelled: 0, checkedIn: moment === 'settled' ? 38 : moment === 'event-day' ? 12 : 0, total: 42 }, limit: 100, truncated: false, nextCursor: null });
      case base + '/reports':
        return json({ tickets: [], events: [], scope: 'event', generatedAt: startsAt, sources: [{ label: 'Instagram' }, { label: 'X' }, { label: 'Direct / unknown' }], daily: [{ date: day(stalled ? -5 : 0), registrations: 3, people: 3 }], posts: [{ id: uuid(400), platform: 'instagram', account: '@northgatesu', going: 18, checked_in: 0 }, { id: uuid(401), platform: 'x', account: '', going: 6, checked_in: 0 }] });
      case base + '/messages':
        return json({ configuration: { configured: true }, audiences: {}, items: moment === 'live' ? [{ id: uuid(500), kind: 'message', state: 'confirmed', recipientCount: 42, sendAt: new Date(Date.now() + 30 * hour).toISOString(), cancelledAt: null }] : [] });
      case base + '/communications':
        return json({ configuration: {}, items: [] });
      case base + '/invitations':
        return json({ configuration: { configured: true }, candidates: [], items: [], invited: Array.from({ length: 12 }, (_, i) => ({ id: uuid(600 + i), email: '', name: '', status: i < 5 ? 'accepted' : 'pending', invitedAt: startsAt, respondedAt: null, delivery: null })) });
      case base + '/discounts':
        return json({ eventId, revision: 0, settings: { currency: 'cad', offers }, uses: {} });
      case base + '/readiness':
        return json({ eventId, revisions: {}, publicSlug: 'welcome-back', checks: [{ id: 'a', status: 'ready' }, { id: 'b', status: moment === 'event-day' ? 'ready' : 'attention' }] });
      case base + '/sessions':
        return json({ eventId, revision: 0, publishedRevision: 0, draft: { enabled: false, expiresAt: null, sessions: [] }, published: null, counts: [] });
      case base + '/engagement':
        return json({ eventId, revision: 0, publishedRevision: 0, draft: { enabled: false }, published: null });
      case '/api/publish':
        return json({ deliveries: [{ status: 'published' }, { status: 'published' }, { status: 'published' }] });
    }
    blocked.push(url.pathname);
    return route.fulfill({ status: 503, json: { error: 'Unmocked API blocked by Manage fixture.' } });
  });
  await page.goto('/contact');
  await page.waitForLoadState('networkidle');
  await page.evaluate(
    async ({ campaign, dark, settled }) => {
      const harness = await import('/tests/browser/manage-harness.mjs');
      harness.mountManage(campaign, { dark, settled });
    },
    { campaign: campaign(startsAt, endsAt, settled), dark, settled },
  );
  await expect(page.getByRole('heading', { name: 'Manage', level: 1 })).toBeVisible();
  return { blocked, calls: () => page.evaluate(() => window.__manageCalls) };
}

const groups = (page) => page.locator('.event-manage :is(.manage-group, .manage-event) h2');
const row = (page, label) => page.locator('.manage-rows > .ds-value-row', { has: page.getByText(label, { exact: true }) });
const value = (page, label) => row(page, label).locator('.ds-value-row-value');

test('Manage groups every tool by job and leads with the current stage', async ({ page }) => {
  const order = {
    draft: ['Get ready', 'Bring people', 'On the day', 'After', 'This event'],
    live: ['Bring people', 'Get ready', 'On the day', 'After', 'This event'],
    'event-day': ['On the day', 'Get ready', 'Bring people', 'After', 'This event'],
    settled: ['After', 'Get ready', 'Bring people', 'On the day', 'This event'],
  };
  for (const moment of Object.keys(order)) {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    const manage = await openManage(page, moment);
    await expect(groups(page).first()).toHaveText(order[moment][0]);
    const heads = await groups(page).allTextContents();
    expect(heads.at(-1)).toBe('This event');
    expect(order[moment].filter((head) => heads.includes(head)), 'jobs keep their order').toEqual(heads);
    // Every job on show is named alike; a job shows with two or more rows (or one that needs the host).
    for (const section of await page.locator('.event-manage .manage-group:not([data-lead])').all()) {
      await expect(section.locator('h2')).toHaveCount(1);
      const rows = await section.locator('.ds-value-row').count();
      if (rows < 2) await expect(section.locator('.ds-value-row-value[data-tone="needs"]')).toHaveCount(1);
    }
    const sizes = await page.locator('.event-manage :is(.manage-group, .manage-event) h2').evaluateAll((heads) =>
      [...new Set(heads.map((head) => getComputedStyle(head).fontSize + ' ' + getComputedStyle(head).fontWeight))],
    );
    expect(sizes, 'one heading treatment').toHaveLength(1);
    expect(manage.blocked).toEqual([]);
  }
  const visible = await page.locator('.event-manage .manage-group .ds-value-row-label').allTextContents();
  expect(visible).toEqual([
    'Reports', 'Thank-you message', 'Notes',
    'Details', 'Tickets', 'Questions', 'Event page', 'Plan', 'Poster',
    'Posts', 'Invitations',
    'Check-in setup', 'Run of show',
  ]);
  const more = page.locator('.manage-more');
  await expect(more.locator('summary')).toHaveText('More tools (6)');
  await more.locator('summary').click();
  await expect(more.locator('.ds-value-row-label')).toHaveText(['Branding', 'Guest emails', 'Discounts', 'Share accounts', 'Sessions and agenda', 'Attendee hub']);
  await expect(more.getByRole('link', { name: 'Attendee hub' })).toHaveAttribute('href', '#to/guests.hub');
  const actions = await page.locator('.manage-event-actions > *').allTextContents();
  expect(actions).toEqual(['Copy event', 'Repeat dates', 'Reopen', 'Archive', 'Delete event']);
});

test('The leading job carries its progress: ready count, going, checked in, came', async ({ page }) => {
  const expected = { draft: ['Get ready', '2 of 5'], live: ['Bring people', '42 of 150 going'], 'event-day': ['On the day', '12 of 42 in'], settled: ['After', '38 came'] };
  for (const [moment, [title, count]] of Object.entries(expected)) {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await openManage(page, moment);
    await expect(page.locator('.manage-group[data-lead] h2')).toHaveText(title);
    await expect(page.locator('.manage-lead-count > :not(output)')).toHaveText([count.split(' ')[0], count.slice(count.indexOf(' '))]);
    await expect(page.locator('.manage-lead-count > output')).not.toBeEmpty();
  }
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await openManage(page, 'draft');
  await expect(page.locator('.manage-group[data-lead] .ds-value-row .ds-tick')).toHaveCount(2);
  await expect(page.locator('.manage-group[data-lead] > .manage-lead-track')).toHaveCount(1);
  await expect(row(page, 'Plan').locator('.ds-track')).toHaveCount(0);
});

test('Every row shows its live state; needs-you values in blue ink, results in green', async ({ page }) => {
  await openManage(page, 'live', { paid: true, stalled: true });
  const expected = {
    Details: /^\w{3} \d{1,2} \w{3} · Student Union Courtyard$/,
    Tickets: /15\.00 · 108 left$/,
    Questions: '2 questions',
    'Event page': 'Live · Unlisted',
    Plan: '4 of 9 done · $420 of $600',
    Poster: 'Make one',
    Posts: '3 live · 24 guests',
    Invitations: '12 sent · 5 accepted',
    'Guest emails': /^Message \w{3} \d{1,2}:\d{2} [AP]M$/,
    Discounts: 'Registrations slowed · add one',
    'Check-in setup': '1 thing to check',
    'Run of show': '6 items',
    // Reports says this week's pace, never the going count the job already leads with.
    Reports: '3 this week',
  };
  for (const [label, text] of Object.entries(expected)) await expect(value(page, label)).toHaveText(text);
  for (const label of ['Notes', 'Branding', 'Share accounts', 'Sessions and agenda', 'Attendee hub', 'Thank-you message']) await expect(value(page, label)).toHaveCount(0);
  for (const label of ['Discounts', 'Check-in setup', 'Poster']) await expect(value(page, label)).toHaveAttribute('data-tone', 'needs');
  for (const label of ['Posts', 'Invitations']) await expect(value(page, label)).toHaveAttribute('data-tone', 'done');
  const ink = await value(page, 'Discounts').evaluate((node) => getComputedStyle(node).color);
  const brand = await page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--studio-brand-text)';
    document.querySelector('.event-manage').append(probe);
    return getComputedStyle(probe).color;
  });
  expect(ink).toBe(brand);
});

test('Discounts asks only when paid registrations have stalled; an active offer shows instead', async ({ page }) => {
  await openManage(page, 'live', { paid: true });
  await expect(value(page, 'Discounts')).toHaveCount(0);
  await expect(page.locator('.manage-more .ds-value-row-label', { hasText: 'Discounts' })).toHaveCount(1);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await openManage(page, 'live', { stalled: true });
  await expect(value(page, 'Discounts')).toHaveCount(0);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await openManage(page, 'live', { paid: true, stalled: true, offers: [{ id: uuid(700), enabled: true }] });
  await expect(value(page, 'Discounts')).toHaveText('1 offer');
});

test('After the event, thanks and notes ask for the host and rows open their tools', async ({ page }) => {
  const manage = await openManage(page, 'settled');
  await expect(value(page, 'Thank-you message')).toHaveText('Ready for 38 guests');
  await expect(value(page, 'Thank-you message')).toHaveAttribute('data-tone', 'needs');
  await expect(value(page, 'Notes')).toHaveText('Write what worked');
  await expect(value(page, 'Reports')).toHaveText('38 came of 42');
  await expect(page.getByRole('link', { name: /^Thank-you message/ })).toHaveAttribute('href', '#to/message');
  await expect(page.getByRole('link', { name: /^Reports/ })).toHaveAttribute('href', '#to/guests.reports');
  await page.getByRole('button', { name: 'Copy event' }).click();
  await page.getByRole('button', { name: 'Reopen' }).click();
  await page.getByRole('button', { name: 'Delete event' }).click();
  expect(await manage.calls()).toEqual(['copy', ['lifecycle', 'settle'], ['lifecycle', 'delete']]);
});

for (const width of [1440, 390])
  for (const scheme of ['light', 'dark'])
    test(`Manage renders at ${width}px in ${scheme}`, async ({ page }) => {
      await mkdir(shots, { recursive: true });
      await page.setViewportSize({ width, height: width > 640 ? 1500 : 2300 });
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      for (const moment of ['draft', 'live', 'event-day', 'settled']) {
        await page.unrouteAll({ behavior: 'ignoreErrors' });
        await openManage(page, moment, { dark: scheme === 'dark', paid: true, stalled: true });
        await expect(page.locator('.manage-group[data-lead] .ds-value-row-value').first()).toBeVisible();
        await page.locator('.manage-more > summary').click();
        await page.screenshot({ path: `${shots}/manage-${moment}-${width}-${scheme}.png` });
      }
    });
