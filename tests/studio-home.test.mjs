import test from 'node:test';
import assert from 'node:assert/strict';
import { homeEvents, homeGroups, homeLeadStatus, homeTrailing } from '../lib/studio-home.ts';

const now = Date.parse('2026-10-30T18:00:00Z');
const zone = 'UTC';
const row = (id, overrides = {}) => ({
  id,
  name: 'Event ' + id,
  revision: 1,
  updated_at: '2026-10-30T00:00:00Z',
  campaignId: 'org',
  venue: 'Courtyard',
  ...overrides,
});
const at = (startsAt, endsAt, settlement = 'auto') => ({ lifecycle: { startsAt, endsAt, timeZone: zone, settlement } });
const live = (going, checkedIn = 0) => ({ registration: { state: 'open', going, checkedIn, capacity: null } });

test('each Home row shows the one trailing word the blueprint names', () => {
  for (const [name, value, expected] of [
    ['draft', row('a', at('2026-11-03T19:00:00Z', '2026-11-03T22:00:00Z')), 'Draft'],
    ['live', row('b', { ...at('2026-11-03T19:00:00Z', '2026-11-03T22:00:00Z'), ...live(42) }), '42 going'],
    ['event day', row('c', { ...at('2026-10-30T19:00:00Z', '2026-10-30T22:00:00Z'), ...live(42, 28) }), '28 of 42 in'],
    ['ended', row('d', { ...at('2026-10-20T19:00:00Z', '2026-10-20T22:00:00Z'), ...live(130, 118) }), '118 came'],
  ]) assert.deepEqual(homeTrailing(value, now), { text: expected, tone: 'muted' }, name);
  assert.deepEqual(homeTrailing(row('e', live(3)), now, 1), { text: 'Post failed', tone: 'attention' });
  assert.deepEqual(homeTrailing(row('e', live(3)), now, 2), { text: '2\u00a0posts failed', tone: 'attention' });
});

test('Home groups by day under Today and Tomorrow, puts undated events last before Past and moves ended events to Past', () => {
  const rows = [
    row('later', at('2026-11-03T19:00:00Z', '2026-11-03T22:00:00Z')),
    row('today', at('2026-10-30T19:00:00Z', '2026-10-30T22:00:00Z')),
    row('tomorrow', at('2026-10-31T19:00:00Z', '2026-10-31T22:00:00Z')),
    row('undated'),
    row('ended', at('2026-10-20T19:00:00Z', '2026-10-20T22:00:00Z')),
    row('reopened', at('2026-10-21T19:00:00Z', '2026-10-21T22:00:00Z', 'active')),
  ];
  const { days, past } = homeGroups(rows, now);
  assert.deepEqual(days.map((day) => [day.title, day.weekday, day.rows.map((item) => item.row.id)]), [
    ['21 October', 'Wednesday', ['reopened']],
    ['Today', 'Friday', ['today']],
    ['Tomorrow', 'Saturday', ['tomorrow']],
    ['3 November', 'Tuesday', ['later']],
    ['No date', '', ['undated']],
  ]);
  assert.deepEqual(past.map((item) => item.row.id), ['ended']);
  assert.equal(days[1].rows[0].line, '7:00 PM · Courtyard');
});

test('Home lists unarchived events of active organizations, filtered by organization, team and search', () => {
  const index = {
    campaigns: [{ id: 'org' }, { id: 'other' }, { id: 'closed', archived: true }],
    designs: [
      row('a', { teamId: 'team' }),
      row('b', { campaignId: 'other', name: 'Night market' }),
      row('c', { archived: true }),
      row('d', { campaignId: 'closed' }),
    ],
  };
  assert.deepEqual(homeEvents(index).map((item) => item.id), ['a', 'b']);
  assert.deepEqual(homeEvents(index, { organizationId: 'org', teamId: 'team' }).map((item) => item.id), ['a']);
  assert.deepEqual(homeEvents(index, { search: 'market' }).map((item) => item.id), ['b']);
  assert.deepEqual(homeEvents(index, { search: 'courtyard' }).map((item) => item.id), ['a', 'b']);
});

test('Home files an older event by typed wording that names one day, never under No date', () => {
  const { days } = homeGroups(
    [
      row('market', { date: 'Saturday, December 12, 2026', time: '5 PM' }),
      row('weekly', { date: 'Every Friday', time: '' }),
    ],
    now,
  );
  assert.deepEqual(
    days.map((day) => [day.title, day.weekday, day.rows.map((item) => [item.row.id, item.line])]),
    [
      ['12 December', 'Saturday', [['market', '5:00 PM · Courtyard']]],
      ['No date', '', [['weekly', 'Courtyard']]],
    ],
  );
});

test('a published event with nobody going yet says Live, never a zero count', () => {
  assert.deepEqual(homeTrailing(row('z', { ...at('2026-11-03T19:00:00Z', '2026-11-03T22:00:00Z'), ...live(0) }), now), { text: 'Live', tone: 'muted' });
});

test('the leading Home event counts check-ins on its day and guests going otherwise', () => {
  assert.deepEqual(homeLeadStatus(row('a', at('2026-11-03T19:00:00Z', '2026-11-03T22:00:00Z')), now), { kind: 'draft' });
  assert.deepEqual(homeLeadStatus(row('b', { ...at('2026-10-30T19:00:00Z', '2026-10-30T22:00:00Z'), ...live(42, 28) }), now), {
    kind: 'day',
    count: 28,
    of: 42,
    phrase: '28 of 42 checked in',
  });
  const capped = { registration: { state: 'open', going: 149, checkedIn: 0, capacity: 150 } };
  assert.deepEqual(homeLeadStatus(row('c', { ...at('2026-11-03T19:00:00Z', '2026-11-03T22:00:00Z'), ...capped }), now), {
    kind: 'going',
    count: 149,
    capacity: 150,
    phrase: '149\u00a0going · 1\u00a0spot left',
  });
});
