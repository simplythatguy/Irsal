import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CANONICAL_STUDIO_NAVIGATION,
  STUDIO_NAVIGATION,
  STUDIO_NAVIGATION_DESTINATIONS,
  canonicalStudioDestination,
  explicitStudioNavigation,
  legacyStudioHash,
  redirectLegacyStudioHash,
  studioNavigationCommandSchema,
  studioNavigationFromHash,
  studioNavigationHref,
  studioNavigationSectionHref,
  studioNavigationWithoutPanel,
} from '../lib/studio-navigation.ts';
import { parseStudioRoute, studioChatHref, studioRouteHref } from '../lib/studio-route.ts';
import { prefetchStudioReads } from '../lib/studio-prefetch.ts';
import { ReadCache } from '../lib/read-cache.ts';

const id = '11111111-1111-4111-8111-111111111111';
const org = 'org-1';
const team = 'team-1';
const context = { eventId: id, organizationId: org, teamId: team };

// docs/REDESIGN.md section 3, in enum order, then the five new keys.
const PLACES = [
  ['overview', 'Home', '#events'],
  ['plan.overview', 'Event page', `#event/${id}`],
  ['plan.checklist', 'Plan > Checklist', `#event/${id}/plan?view=checklist`],
  ['plan.run-of-show', 'Plan > Run of show', `#event/${id}/plan?view=run-of-show`],
  ['plan.budget', 'Plan > Budget', `#event/${id}/plan?view=budget`],
  ['plan.notes', 'Plan > Notes', `#event/${id}/plan?view=notes`],
  ['chat', 'Chat', `#event/${id}?chat=open`],
  ['canvas', 'Poster', `#event/${id}/poster`],
  ['canvas.history', 'Poster > Version history', `#event/${id}/poster?panel=history`],
  ['canvas.size', 'Poster > Additional size', `#event/${id}/poster?panel=size`],
  ['canvas.groups', 'Poster > Carousel groups', `#event/${id}/poster?panel=groups`],
  ['share', 'Share', `#event/${id}/share`],
  ['share.accounts', 'Share > Accounts', `#event/${id}/share?step=0`],
  ['share.types', 'Share > Post types', `#event/${id}/share?step=1`],
  ['share.review', 'Share > Review', `#event/${id}/share?step=2`],
  ['share.activity', 'Manage > Posts', `#event/${id}/manage/posts`],
  ['guests.list', 'Guests > List', `#event/${id}/guests`],
  ['guests.orders', 'Manage > Orders', `#event/${id}/manage/orders`],
  ['guests.tickets', 'Manage > Tickets', `#event/${id}/manage/tickets`],
  ['guests.form', 'Manage > Page', `#event/${id}/manage/page`],
  ['guests.form.questions', 'Manage > Questions', `#event/${id}/manage/questions`],
  ['guests.form.page', 'Manage > Page', `#event/${id}/manage/page`],
  ['guests.form.registration', 'Manage > Tickets > Registration', `#event/${id}/manage/tickets?section=registration`],
  ['guests.check-in', 'Guests > Scan', `#event/${id}/guests?mode=scan`],
  ['guests.reports', 'Manage > Reports', `#event/${id}/manage/reports`],
  ['guests.reports.attendance', 'Manage > Reports > Attendance', `#event/${id}/manage/reports?section=attendance`],
  ['guests.reports.payments', 'Manage > Reports > Ticket payments', `#event/${id}/manage/reports?section=payments`],
  ['guests.email', 'Manage > Emails', `#event/${id}/manage/emails`],
  ['guests.readiness', 'Guests > Scan > Readiness', `#event/${id}/guests?mode=scan&panel=readiness`],
  ['guests.hub', 'Manage > Attendee hub', `#event/${id}/manage/hub`],
  ['guests.sessions', 'Manage > Sessions', `#event/${id}/manage/sessions`],
  ['monitoring.posts', 'Manage > Posts', `#event/${id}/manage/posts`],
  ['monitoring.inbox', 'Inbox > Messages', '#inbox?view=messages'],
  ['monitoring.contacts', 'Inbox > Contacts', '#inbox?view=contacts'],
  ['settings.account', 'Settings > Account', '#settings/account'],
  ['settings.appearance', 'Settings > Appearance', '#settings/appearance'],
  ['settings.keybinds', 'Settings > Keybinds', '#settings/keybinds'],
  ['settings.archived', 'Settings > Archived', '#settings/archived'],
  ['event.details', 'Manage > Details', `#event/${id}/manage/details`],
  ['event.branding', 'Manage > Branding', `#event/${id}/manage/branding`],
  ['event.accounts', 'Manage > Share accounts', `#event/${id}/manage/share-accounts`],
  ['organization.branding', 'Settings > Organizations > Brand', `#settings/organizations/${org}/brand`],
  ['organization.teams', 'Settings > Organizations > Teams', `#settings/organizations/${org}/teams`],
  ['organization.accounts', 'Settings > Organizations > Default accounts', `#settings/organizations/${org}/accounts`],
  ['organization.public', 'Settings > Organizations > Public page', `#settings/organizations/${org}/public`],
  ['organization.payments', 'Settings > Organizations > Payments', `#settings/organizations/${org}/payments`],
  ['library.places', 'Settings > Organizations > Saved places', `#settings/organizations/${org}/places?team=${team}`],
  ['accounts', 'Settings > Accounts', '#settings/accounts'],
  ['organizations', 'Settings > Organizations', '#settings/organizations'],
  ['publishing.activity', 'Inbox > Activity', '#inbox?view=activity'],
  ['publishing.calendar', 'Inbox > Activity > Calendar', '#inbox?view=activity&layout=calendar'],
  ['manage', 'Manage', `#event/${id}/manage`],
  ['invite', 'Invite', `#event/${id}/invite`],
  ['message', 'Message', `#event/${id}/message`],
  ['manage.discounts', 'Manage > Discounts', `#event/${id}/manage/discounts`],
  ['manage.series', 'Manage > Repeat dates', `#event/${id}/manage/series`],
];

test('the registry lists the 51 kept keys in order plus the five new keys', () => {
  assert.deepEqual(STUDIO_NAVIGATION_DESTINATIONS, PLACES.map(([key]) => key));
  assert.equal(PLACES.length, 56);
  assert.deepEqual(Object.keys(STUDIO_NAVIGATION), [...STUDIO_NAVIGATION_DESTINATIONS]);
});

test('every destination opens its section 3 place, label and hash, and parses back to its canonical key', () => {
  for (const [destination, label, hash] of PLACES) {
    assert.equal(STUDIO_NAVIGATION[destination].label, label, destination);
    assert.equal(studioNavigationHref(destination, context), hash, destination);
    assert.equal(studioNavigationFromHash(hash), canonicalStudioDestination(destination), hash);
  }
});

test('merged keys resolve to the key that owns their place', () => {
  assert.equal(canonicalStudioDestination('share.activity'), 'monitoring.posts');
  assert.equal(canonicalStudioDestination('guests.form'), 'guests.form.page');
  assert.equal(CANONICAL_STUDIO_NAVIGATION.includes('share.activity'), false);
  assert.equal(CANONICAL_STUDIO_NAVIGATION.includes('guests.form'), false);
  assert.equal(CANONICAL_STUDIO_NAVIGATION.length, 54);
  const hashes = CANONICAL_STUDIO_NAVIGATION.map((destination) => studioNavigationHref(destination, context));
  assert.equal(new Set(hashes).size, hashes.length, 'No two canonical keys share a place');
});

test('a destination without its event or organization falls back to the nearest top-level place', () => {
  assert.equal(studioNavigationHref('monitoring.posts', {}), '#inbox?view=activity');
  assert.equal(studioNavigationHref('organization.payments', { eventId: id }), '#settings/organizations');
  assert.equal(studioNavigationHref('guests.list', {}), '#events');
  assert.equal(studioNavigationHref('library.places', { organizationId: org }), `#settings/organizations/${org}/places`);
});

// docs/REDESIGN.md section 3, Legacy hashes.
const LEGACY = [
  ['#studio', '#events'],
  ['#overview', '#events'],
  ['', '#events?create=1'],
  ['#design', `#event/${id}/poster`],
  ['#design/draft', '#events?create=1'],
  ['#design/example', '#events?create=1'],
  [`#plan/${id}`, `#event/${id}`],
  [`#plan/${id}?view=overview`, `#event/${id}`],
  [`#plan/${id}?view=checklist`, `#event/${id}/plan?view=checklist`],
  [`#plan/${id}?view=run-of-show`, `#event/${id}/plan?view=run-of-show`],
  [`#plan/${id}?view=budget`, `#event/${id}/plan?view=budget`],
  [`#plan/${id}?view=notes`, `#event/${id}/plan?view=notes`],
  [`#plan/${id}?view=overview&panel=event-details&section=details`, `#event/${id}/manage/details`],
  [`#plan/${id}?view=overview&panel=event-details&section=branding`, `#event/${id}/manage/branding`],
  [`#plan/${id}?view=overview&panel=event-details&section=accounts`, `#event/${id}/manage/share-accounts`],
  [`#plan/${id}?view=overview&panel=organization&section=brand`, `#settings/organizations/${org}/brand`],
  [`#plan/${id}?view=overview&panel=organization&section=teams`, `#settings/organizations/${org}/teams`],
  [`#plan/${id}?view=overview&panel=organization&section=accounts`, `#settings/organizations/${org}/accounts`],
  [`#plan/${id}?view=overview&panel=organization&section=public`, `#settings/organizations/${org}/public`],
  [`#plan/${id}?view=overview&panel=organization&section=payments`, `#settings/organizations/${org}/payments`],
  [`#plan/${id}?view=overview&panel=places`, `#settings/organizations/${org}/places?team=${team}`],
  ['#chat', `#event/${id}?chat=open`],
  [`#chat/${id}`, `#event/${id}?chat=open`],
  [`#design/${id}`, `#event/${id}/poster`],
  [`#design/${id}?panel=history`, `#event/${id}/poster?panel=history`],
  [`#design/${id}?panel=size`, `#event/${id}/poster?panel=size`],
  [`#design/${id}?panel=carousel-groups`, `#event/${id}/poster?panel=groups`],
  [`#write/${id}`, `#event/${id}/share`],
  [`#publish/${id}`, `#event/${id}/share`],
  [`#publish/${id}?view=compose&step=0`, `#event/${id}/share?step=0`],
  [`#publish/${id}?view=compose&step=1`, `#event/${id}/share?step=1`],
  [`#publish/${id}?view=compose&step=2`, `#event/${id}/share?step=2`],
  [`#publish/${id}?view=activity`, `#event/${id}/manage/posts`],
  [`#guests/${id}`, `#event/${id}/guests`],
  [`#guests/${id}?view=guests`, `#event/${id}/guests`],
  [`#guests/${id}?view=orders`, `#event/${id}/manage/orders`],
  [`#guests/${id}?view=tickets`, `#event/${id}/manage/tickets`],
  [`#guests/${id}?view=form`, `#event/${id}/manage/page`],
  [`#guests/${id}?view=form&section=page`, `#event/${id}/manage/page`],
  [`#guests/${id}?view=form&section=questions`, `#event/${id}/manage/questions`],
  [`#guests/${id}?view=form&section=settings`, `#event/${id}/manage/tickets?section=registration`],
  [`#guests/${id}?view=check-in`, `#event/${id}/guests?mode=scan`],
  [`#guests/${id}?view=reports`, `#event/${id}/manage/reports`],
  [`#guests/${id}?view=reports&section=attendance`, `#event/${id}/manage/reports?section=attendance`],
  [`#guests/${id}?view=reports&section=payments`, `#event/${id}/manage/reports?section=payments`],
  [`#guests/${id}?view=guests&panel=guest-tools&section=email`, `#event/${id}/manage/emails`],
  [`#guests/${id}?view=guests&panel=guest-tools&section=readiness`, `#event/${id}/guests?mode=scan&panel=readiness`],
  [`#guests/${id}?view=guests&panel=guest-tools&section=hub`, `#event/${id}/manage/hub`],
  [`#guests/${id}?view=guests&panel=guest-tools&section=sessions`, `#event/${id}/manage/sessions`],
  ['#analytics', '#inbox?view=activity'],
  [`#analytics/posts?event=${id}`, `#event/${id}/manage/posts`],
  [`#analytics/posts?event=${id}&post=p1`, `#event/${id}/manage/posts?post=p1`],
  [`#analytics/accounts?event=${id}`, `#event/${id}/manage/posts`],
  [`#analytics/performance?event=${id}`, `#event/${id}/manage/posts`],
  ['#analytics/inbox?account=a1&status=open&conversation=c1', '#inbox?view=messages&account=a1&status=open&conversation=c1'],
  ['#inbox?account=a1&status=open&conversation=c1', '#inbox?view=messages&account=a1&status=open&conversation=c1'],
  ['#analytics/contacts?account=a1', '#inbox?view=contacts&account=a1'],
  ['#audience?account=a1', '#inbox?view=contacts&account=a1'],
  ['#audience/contacts?account=a1&create=1', '#inbox?view=contacts&account=a1'],
  ['#analytics/activity', '#inbox?view=activity'],
  ['#publishing', '#inbox?view=activity'],
  ['#publishing/activity?filter=attention&post=p1&section=comments', '#inbox?view=activity&filter=attention&post=p1&section=comments'],
  ['#analytics/calendar', '#inbox?view=activity&layout=calendar'],
  ['#publishing/calendar?day=2026-10-30', '#inbox?view=activity&layout=calendar&day=2026-10-30'],
  ['#settings/security', '#settings/account'],
  ['#settings/automation', '#settings/account'],
  ['#settings/preferences', '#settings/appearance'],
  ['#accounts', '#settings/accounts'],
  ['#campaigns', '#settings/organizations'],
  [`#campaigns/${org}`, `#settings/organizations/${org}`],
];

test('every legacy hash form redirects to its listed new hash', () => {
  for (const [hash, expected] of LEGACY) assert.equal(redirectLegacyStudioHash(hash, context), expected, hash || '(empty)');
});

test('current hashes are left alone and the redirect is idempotent', () => {
  for (const [, , hash] of PLACES) assert.equal(redirectLegacyStudioHash(hash, context), null, hash);
  for (const hash of ['#settings/account', '#settings/appearance', '#settings/keybinds', '#settings/archived', '#events?create=1'])
    assert.equal(redirectLegacyStudioHash(hash, context), null, hash);
  assert.equal(redirectLegacyStudioHash('#settings', context), null, 'Settings keeps its grouped list');
  for (const [hash] of LEGACY) {
    const next = redirectLegacyStudioHash(hash, context);
    assert.equal(redirectLegacyStudioHash(next, context), null, next);
  }
});

test('organization hashes wait until the organization is known', () => {
  const unknown = { eventId: id };
  assert.equal(redirectLegacyStudioHash(`#plan/${id}?view=overview&panel=organization&section=brand`, unknown), null);
  assert.equal(redirectLegacyStudioHash(`#plan/${id}?view=overview&panel=places`, unknown), null);
  assert.equal(redirectLegacyStudioHash(`#plan/${id}?view=overview&panel=places`, { eventId: id, organizationId: org }), `#settings/organizations/${org}/places`);
});

test('malformed and foreign hashes never become destinations', () => {
  for (const hash of ['#constructor', '#__proto__', '#https://example.test', '#settings.automation', '#event', '#event/x/unknown', '#event/x/poster/extra'])
    assert.equal(studioNavigationFromHash(hash), null, hash);
  for (const hash of ['#constructor', '#__proto__', '#how-it-works', '#contact']) assert.equal(redirectLegacyStudioHash(hash, context), null, hash);
});

test('the Chat sheet opens and closes on the same event screen', () => {
  assert.equal(studioChatHref(`#event/${id}/guests?mode=scan`, true), `#event/${id}/guests?mode=scan&chat=open`);
  assert.equal(studioChatHref(`#event/${id}/guests?mode=scan&chat=open`, false), `#event/${id}/guests?mode=scan`);
  assert.equal(studioChatHref('#events', true), null);
  const route = parseStudioRoute(`#event/${id}/manage/posts?post=p1&chat=open`);
  assert.deepEqual({ kind: route.kind, screen: route.screen, row: route.row, chat: route.chat, post: route.query.get('post') }, { kind: 'event', screen: 'manage', row: 'posts', chat: true, post: 'p1' });
  assert.equal(studioRouteHref(route), `#event/${id}/manage/posts?post=p1&chat=open`);
  assert.equal(studioNavigationFromHash(`#event/${id}/plan?view=budget&chat=open`), 'plan.budget');
});

test("Share's Connect return opens Share at its first step", () => {
  assert.equal(studioNavigationFromHash(`#event/${id}/share?step=0`), 'share.accounts');
  assert.equal(legacyStudioHash(`#event/${id}/share?step=0`), `#publish/${id}?view=compose&step=0`);
});

test('screens that read old subview words see the same subview through the legacy adapter', () => {
  for (const [hash, legacy] of [
    [`#event/${id}/manage/tickets?section=registration`, `#guests/${id}?view=form&section=settings`],
    [`#event/${id}/manage/emails`, `#guests/${id}?view=guests&section=email&panel=guest-tools`],
    [`#event/${id}/guests?mode=scan`, `#guests/${id}?view=check-in`],
    [`#event/${id}/manage/posts?post=p1`, `#analytics/posts?event=${id}&post=p1`],
    ['#inbox?view=contacts&account=a1', '#analytics/contacts?account=a1'],
  ]) assert.equal(legacyStudioHash(hash), legacy, hash);
});

test('navigation schema cannot carry record IDs, arbitrary URLs, consent or native write arguments', () => {
  assert.deepEqual(studioNavigationCommandSchema.parse({ destination: 'organization.payments' }), { destination: 'organization.payments' });
  assert.equal(studioNavigationCommandSchema.safeParse({ destination: 'share.activity' }).success, true);
  for (const args of [
    { destination: 'settings.automation' }, { destination: 'canvas', eventId: 'other' },
    { destination: 'share.review', confirm: true }, { destination: 'event.details', save: true },
    { destination: 'organization.payments', accountId: 'other' }, { url: 'https://example.test' },
    { destination: 'message', send: true }, { destination: 'invite', recipients: ['a@example.test'] },
  ]) assert.equal(studioNavigationCommandSchema.safeParse(args).success, false);
});

test('complete explicit typed commands open the redesigned places through their labels and aliases', () => {
  for (const [text, destination] of [
    ['Open Home', 'overview'], ['Open my events', 'overview'], ['Open Events', 'overview'],
    ['Open the event page', 'plan.overview'], ['Open this event', 'plan.overview'], ['Open Overview', 'plan.overview'],
    ['Open Plan', 'plan.checklist'], ['Open planning', 'plan.checklist'],
    ['Can you take me to the outline?', 'plan.run-of-show'], ['Please show me the budget screen.', 'plan.budget'],
    ['Open the conversation', 'chat'], ['Open posters', 'canvas'],
    ['Open posts', 'monitoring.posts'], ['Open delivery history', 'monitoring.posts'], ['Open post performance', 'monitoring.posts'],
    ['Open monitoring', 'monitoring.posts'],
    ['Open scan', 'guests.check-in'], ['Open the scanner', 'guests.check-in'], ['Open check in guests', 'guests.check-in'],
    ['Open form', 'guests.form.page'], ['Open public page', 'guests.form.page'], ['Open rsvp', 'guests.form.page'],
    ['Open capacity', 'guests.form.registration'], ['Open waitlist', 'guests.form.registration'],
    ['Open receipt email', 'guests.email'], ['Open messages', 'monitoring.inbox'], ['Open activity', 'publishing.activity'],
    ['Open registration questions', 'guests.form.questions'], ['Open ticket payments', 'guests.reports.payments'],
    ['Switch to the post types tab', 'share.types'], ['Open organization payments', 'organization.payments'],
    ['Open attendee hub', 'guests.hub'], ['Open event details', 'event.details'], ['Open connected accounts', 'accounts'],
    ['Open saved places', 'library.places'],
    ['Open Manage', 'manage'], ['Open event tools', 'manage'], ['Open Invite', 'invite'], ['Open invitations', 'invite'],
    ['Open message guests', 'message'], ['Open promo codes', 'manage.discounts'], ['Open repeat dates', 'manage.series'],
    ['Open timed entry', 'manage.series'],
  ]) assert.equal(explicitStudioNavigation(text), destination, text);
  for (const destination of CANONICAL_STUDIO_NAVIGATION)
    assert.equal(explicitStudioNavigation('Open ' + STUDIO_NAVIGATION[destination].label), destination, destination);
  assert.equal(explicitStudioNavigation('Open summary'), null);
});

test('negated, quoted, hypothetical, informational, mixed and unsupported typed requests do not bypass ordinary work', () => {
  for (const text of [
    'Do not open the budget', 'Someone said open the budget', '"Open the budget"',
    'If I said open the budget, what would happen?', 'How does the budget work?',
    'How much is in the budget?', 'Open the budget and add an expense', 'Open ticket payments and refund the order',
    'Open organization payments and connect Stripe', 'Open Automation', 'Open event 123', 'Show me the guests who arrived yesterday',
    'Open branding', 'Open https://example.test', 'Open the delete confirmation', 'Check in this guest',
    'Message guests that doors open at 7', 'Invite Sara to the event',
  ]) assert.equal(explicitStudioNavigation(text), null, text);
});

test('branding follows the place the organizer is in', () => {
  for (const current of ['event.details', 'manage', 'manage.series']) assert.equal(explicitStudioNavigation('Open branding', current), 'event.branding', current);
  for (const current of ['organization.teams', 'library.places', 'organizations']) assert.equal(explicitStudioNavigation('Open brand kit', current), 'organization.branding', current);
  for (const current of [null, 'plan.overview', 'guests.list']) assert.equal(explicitStudioNavigation('Open brand', current), null, String(current));
});

test('a routed panel changes section within its redesigned hash', () => {
  assert.equal(studioNavigationSectionHref(`#settings/organizations/${id}/brand`, 'teams'), `#settings/organizations/${id}/teams`);
  assert.equal(studioNavigationSectionHref(`#event/${id}/manage/details?chat=open`, 'accounts'), `#event/${id}/manage/share-accounts?chat=open`);
  assert.equal(studioNavigationSectionHref(`#plan/${id}?view=overview&section=details&panel=event-details`, 'branding'), `#plan/${id}?view=overview&section=branding&panel=event-details`);
});

test('panel dismissal keeps the same event and unrelated route context', () => {
  assert.equal(studioNavigationWithoutPanel(`#event/${id}/poster?panel=history&account=owned`), `#event/${id}/poster?account=owned`);
  assert.equal(studioNavigationWithoutPanel(`#event/${id}/manage/reports?section=payments`), `#event/${id}/manage/reports?section=payments`);
});

test('explicit report navigation warms the requested report rather than the previously remembered subview', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    assert.equal(init?.method ?? 'GET', 'GET');
    assert.equal(typeof url, 'string');
    calls.push(url);
    return new Response(JSON.stringify({ guests: [] }), { headers: { 'content-type': 'application/json' } });
  };
  try {
    for (const [remembered, requested, endpoint] of [['attendance', 'guests.reports.payments', '/finance?'], ['payments', 'guests.reports.attendance', '/reports?']]) {
      const cache = new ReadCache();
      cache.rememberState('event-report-view:' + id, remembered);
      calls.length = 0;
      await prefetchStudioReads(cache, legacyStudioHash(studioNavigationHref(requested, context)));
      assert.equal(calls.some(url => url.startsWith('/api/events/' + id + endpoint)), true);
      assert.equal(calls.some(url => url.startsWith('/api/events/' + id + (endpoint === '/finance?' ? '/reports?' : '/finance?'))), false);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});
