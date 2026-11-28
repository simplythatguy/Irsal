import test from 'node:test';
import assert from 'node:assert/strict';
import { paletteRecents, paletteResults, paletteSuggestions, rememberPlace } from '../lib/studio-palette.ts';

const event = (id, name, startsAt) => ({ id, name, campaignId: 'org', revision: 1, updated_at: '', pinned: 0, archived: 0, settled: 0, preview: '', thumbnail: null, background: null, lifecycle: { startsAt, endsAt: null, timeZone: 'UTC', settlement: 'auto' } });
const welcome = event('e1', 'Welcome Back Night', '2026-11-06T19:00:00Z');
const jazz = event('e2', 'Rooftop Jazz Night', '2026-11-14T20:00:00Z');
const context = (overrides = {}) => ({ eventId: 'e1', organizationId: 'org', teamId: null, events: [welcome, jazz], guests: [], ...overrides });
const view = (entries) => entries.map(({ group, label, detail, href }) => [group, label, detail, href]);

test('typing finds the open event tools first, then other events, guests and settings', () => {
  const guest = { id: 'g1', name: 'Tika Kerr', status: 'going', checkedInAt: null };
  assert.deepEqual(view(paletteResults('tick', context({ guests: [guest] }))), [
    ['tools', 'Tickets', 'Welcome Back Night', '#event/e1/manage/tickets'],
    ['tools', 'Tickets', 'Rooftop Jazz Night', '#event/e2/manage/tickets'],
    ['tools', 'Reports · Ticket payments', 'Welcome Back Night', '#event/e1/manage/reports?section=payments'],
    ['tools', 'Reports · Ticket payments', 'Rooftop Jazz Night', '#event/e2/manage/reports?section=payments'],
    ['guests', 'Tika Kerr', 'Going · Welcome Back Night', '#event/e1/guests'],
  ]);
});

test('Registration is a section of Tickets, so Tickets answers for it once', () => {
  assert.deepEqual(view(paletteResults('registration', context())).slice(0, 1), [
    ['tools', 'Tickets', 'Welcome Back Night', '#event/e1/manage/tickets'],
  ]);
});

test('every word must match, so an event name narrows tools to that event', () => {
  assert.deepEqual(view(paletteResults('tickets rooftop', context())).slice(0, 1), [
    ['tools', 'Tickets', 'Rooftop Jazz Night', '#event/e2/manage/tickets'],
  ]);
  assert.deepEqual(view(paletteResults('jazz', context())).filter(([group]) => group === 'events'), [
    ['events', 'Rooftop Jazz Night', 'Sat 14 Nov', '#event/e2'],
  ]);
});

test('settings and inbox views are reachable without an open event', () => {
  const entries = view(paletteResults('appear', context({ eventId: null })));
  assert.deepEqual(entries, [['settings', 'Appearance', 'Settings', '#settings/appearance']]);
  assert.deepEqual(view(paletteResults('inbox mess', context({ eventId: null }))), [['tools', 'Inbox · Messages', '', '#inbox?view=messages']]);
  assert.equal(paletteResults('brand', context({ organizationId: null })).some((entry) => entry.href.includes(':org')), false);
});

test('recent places keep the newest first, drop Chat flags, drafts, Create and the current screen', () => {
  let places = [];
  for (const hash of ['#event/e1/guests', '#event/e2/plan?view=checklist&chat=open', '#events?create=1', '#event/draft', '#inbox?view=messages', '#event/e1/guests'])
    places = rememberPlace(places, hash);
  assert.deepEqual(places, ['#event/e1/guests', '#inbox?view=messages', '#event/e2/plan?view=checklist']);
  assert.deepEqual(view(paletteRecents([...places, '#event/gone/share'], context(), '#event/e1/guests')), [
    ['recent', 'Inbox · Messages', '', '#inbox?view=messages'],
    ['recent', 'Plan · Checklist', 'Rooftop Jazz Night', '#event/e2/plan?view=checklist'],
  ]);
});

test("an event's name finds the event once, first, then its main places and Plan once", () => {
  const results = view(paletteResults('jazz', context()));
  assert.deepEqual(results[0], ['events', 'Rooftop Jazz Night', 'Sat 14 Nov', '#event/e2']);
  assert.deepEqual(results.filter(([group]) => group === 'tools').map(([, label]) => label), ['Poster', 'Share', 'Guests', 'Plan', 'Manage']);
  const hrefs = results.map(([, , , href]) => href);
  assert.equal(new Set(hrefs).size, hrefs.length, 'no two results open the same page');
  assert.deepEqual(view(paletteResults('event page', context())).slice(0, 1), [['tools', 'Event page', 'Welcome Back Night', '#event/e1']]);
  const plans = view(paletteResults('plan', context())).filter(([, label]) => label.startsWith('Plan'));
  assert.deepEqual(plans, [
    ['tools', 'Plan', 'Welcome Back Night', '#event/e1/plan?view=checklist'],
    ['tools', 'Plan', 'Rooftop Jazz Night', '#event/e2/plan?view=checklist'],
  ]);
});

test("a Plan view names itself only when the search names it", () => {
  assert.deepEqual(view(paletteResults('budget', context())).slice(0, 1), [['tools', 'Plan · Budget', 'Welcome Back Night', '#event/e1/plan?view=budget']]);
  assert.deepEqual(view(paletteResults('run of show', context())).slice(0, 1), [['tools', 'Plan · Run of show', 'Welcome Back Night', '#event/e1/plan?view=run-of-show']]);
});

test('the empty palette offers recents, then the open event\'s main tools and the next events in Home order', () => {
  const entries = view(paletteSuggestions(['#event/e1/guests'], context(), '#event/e1', Date.parse('2026-11-01T12:00:00Z')));
  assert.deepEqual(entries, [
    ['recent', 'Guests', 'Welcome Back Night', '#event/e1/guests'],
    ['tools', 'Poster', 'Welcome Back Night', '#event/e1/poster'],
    ['tools', 'Share', 'Welcome Back Night', '#event/e1/share'],
    ['tools', 'Plan', 'Welcome Back Night', '#event/e1/plan?view=checklist'],
    ['tools', 'Manage', 'Welcome Back Night', '#event/e1/manage'],
    ['tools', 'Invite', 'Welcome Back Night', '#event/e1/invite'],
    ['events', 'Rooftop Jazz Night', 'Sat 14 Nov', '#event/e2'],
  ]);
  assert.deepEqual(view(paletteSuggestions([], context({ eventId: null, events: [jazz, welcome, { ...event('e3', 'Spring Fair', '2026-04-01T12:00:00Z'), lifecycle: { startsAt: '2026-04-01T12:00:00Z', endsAt: '2026-04-01T15:00:00Z', timeZone: 'UTC', settlement: 'auto' } }] }), '#events', Date.parse('2026-11-01T12:00:00Z'))).map(([group, label]) => [group, label]), [
    ['events', 'Welcome Back Night'],
    ['events', 'Rooftop Jazz Night'],
    ['tools', 'Inbox · Activity'],
    ['tools', 'Inbox · Messages'],
  ]);
});
