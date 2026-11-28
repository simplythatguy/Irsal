import test from 'node:test';
import assert from 'node:assert/strict';
import { blankCampaign } from '../lib/document.ts';
import { campaignSchema } from '../lib/validation.ts';
import { withSubmittedDesign } from '../lib/workspace.ts';
import {
  eventLifecycleSchema,
  eventIsSettled,
  eventOrganizationDefaults,
  eventTeamId,
  pinDistanceMetres,
  savedPinInputSchema,
} from '../lib/event-workspace.ts';

const org = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';

test('team selection stays inside the destination organization on create, reopen and reassignment', () => {
  const teams = [
    { id: 'team-a', organizationId: org },
    { id: 'team-b', organizationId: 'organization-b' },
  ];
  assert.equal(eventTeamId(teams, org, 'team-a'), 'team-a');
  assert.equal(eventTeamId(teams, 'organization-b', 'team-a'), null);
  assert.equal(eventTeamId(teams, 'organization-b', 'team-b'), 'team-b');
  assert.equal(eventTeamId(teams, 'new-organization', 'team-a'), null);
  assert.equal(eventTeamId(teams, org, 'deleted-team'), null);
  assert.equal(eventTeamId(teams, org, null), null);
  assert.equal(eventTeamId(undefined, org, 'team-a'), null);
});
const draft = () => ({
  ...blankCampaign('Event', org),
  composerDraft: 'A real event',
  revision: 1,
});
function withCanvases() {
  const event = draft();
  return {
    ...event,
    canvases: ['first', 'second', 'third'].map((id) => ({
      id,
      name: id,
      format: 'portrait',
      document: event.document,
    })),
  };
}

test('legacy event/message fields remain optional with no invented end time or teams', () => {
  const event = draft();
  event.messages = [
    { id: 'old-message', role: 'assistant', text: 'Your poster is ready.' },
  ];
  assert.deepEqual(campaignSchema.parse(event), event);
  assert.equal(eventIsSettled({ settled: true }), true);
  assert.equal(eventIsSettled({ settled: 0 }), false);
  assert.equal(eventIsSettled(event), false);
});

test('automatic settlement uses the exact instant and manual active/settled overrides win', () => {
  const lifecycle = {
    endsAt: '2026-10-03T18:00:00-06:00',
    timeZone: 'America/Edmonton',
    settlement: 'auto',
  };
  const instant = Date.parse('2026-10-04T00:00:00Z');
  assert.equal(eventLifecycleSchema.safeParse(lifecycle).success, true);
  assert.equal(eventIsSettled({ lifecycle }, instant - 1), false);
  assert.equal(eventIsSettled({ lifecycle }, instant), true);
  assert.equal(
    eventIsSettled(
      { lifecycle: { ...lifecycle, settlement: 'active' } },
      instant + 1,
    ),
    false,
  );
  assert.equal(
    eventIsSettled(
      { lifecycle: { ...lifecycle, settlement: 'settled' } },
      instant - 1,
    ),
    true,
  );
  assert.equal(
    eventIsSettled({ lifecycle: { settlement: 'auto' }, settled: true }),
    false,
  );
  const event = {
    ...draft(),
    archived: true,
    lifecycle: { settlement: 'active' },
  };
  const row = withSubmittedDesign({ campaigns: [], designs: [] }, event)
    .designs[0];
  assert.equal(row.archived, 1);
  assert.equal(row.settled, 0);
});

test('end times reject missing zones, invalid calendar dates and nonexistent DST wall times', () => {
  const valid = {
    endsAt: '2026-10-03T18:00:00-06:00',
    timeZone: 'America/Edmonton',
    settlement: 'auto',
  };
  for (const invalid of [
    { ...valid, endsAt: '2026-10-03T18:00:00' },
    { ...valid, endsAt: '2026-02-30T18:00:00-07:00' },
    { ...valid, endsAt: '2026-03-08T02:30:00-07:00' },
    { ...valid, timeZone: undefined },
    { ...valid, timeZone: 'not-a-zone' },
    { ...valid, timeZone: '+06:00' },
  ]) {
    assert.equal(
      eventLifecycleSchema.safeParse(invalid).success,
      false,
      JSON.stringify(invalid),
    );
    assert.equal(
      eventIsSettled({ lifecycle: invalid }, Date.parse('2030-01-01')),
      false,
    );
  }
  for (const endsAt of [
    '2024-11-03T01:30:00-04:00',
    '2024-11-03T01:30:00-05:00',
    '2024-11-03T05:30:00Z',
  ])
    assert.equal(
      eventLifecycleSchema.safeParse({
        ...valid,
        endsAt,
        timeZone: 'America/New_York',
      }).success,
      true,
      endsAt,
    );
});

test('an unscheduled event retains a valid named time zone without becoming settled', () => {
  const lifecycle = {
    startsAt: null,
    timeZone: 'America/Edmonton',
    settlement: 'active',
  };
  assert.deepEqual(eventLifecycleSchema.parse(lifecycle), lifecycle);
  assert.equal(eventIsSettled({ lifecycle }, Date.parse('2030-01-01')), false);
  assert.equal(
    eventLifecycleSchema.safeParse({ ...lifecycle, timeZone: 'not-a-zone' })
      .success,
    false,
  );
  assert.equal(
    eventLifecycleSchema.safeParse({ ...lifecycle, timeZone: '+06:00' })
      .success,
    false,
  );
  assert.equal(
    eventLifecycleSchema.safeParse({
      settlement: 'auto',
      timeZone: 'America/Edmonton',
    }).success,
    true,
  );
});

test('carousel membership and order roundtrip exactly and invalid references fail closed', () => {
  const event = {
    ...withCanvases(),
    carouselGroups: [
      { id: 'group', name: 'My order', canvasIds: ['third', 'first'] },
    ],
  };
  assert.deepEqual(
    campaignSchema.parse(event).carouselGroups,
    event.carouselGroups,
  );
  for (const canvasIds of [['first'], ['first', 'first'], ['first', 'foreign']])
    assert.equal(
      campaignSchema.safeParse({
        ...event,
        carouselGroups: [{ ...event.carouselGroups[0], canvasIds }],
      }).success,
      false,
    );
  assert.equal(
    campaignSchema.safeParse({
      ...event,
      carouselGroups: [event.carouselGroups[0], event.carouselGroups[0]],
    }).success,
    false,
  );
});

test('message links preserve exact canvas IDs, source and timestamp without image bytes', () => {
  const event = {
    ...withCanvases(),
    messages: [
      {
        id: 'm',
        role: 'assistant',
        text: 'Ready',
        canvasIds: ['third', 'first'],
        source: 'voice',
        createdAt: '2026-10-03T18:00:00.000Z',
      },
    ],
  };
  assert.deepEqual(campaignSchema.parse(event).messages, event.messages);
  for (const patch of [
    { canvasIds: ['other-event'] },
    { canvasIds: ['first', 'first'] },
    { canvasIds: Array.from({ length: 13 }, (_, i) => String(i)) },
    { source: 'video' },
    { createdAt: 'yesterday' },
    { createdAt: '2026-10-03T18:00:00' },
  ])
    assert.equal(
      campaignSchema.safeParse({
        ...event,
        messages: [{ ...event.messages[0], ...patch }],
      }).success,
      false,
    );
});

test('organization defaults inherit by omission and explicit empty values clear event defaults', () => {
  const organization = {
    brandBrief: 'Org branding',
    brandKit: {
      primaryColor: '#123456',
      secondaryColors: [],
      sponsorLogos: [],
    },
  };
  const defaults = { connectedAccountIds: ['account'] };
  assert.deepEqual(eventOrganizationDefaults({}, organization, defaults), {
    ...organization,
    ...defaults,
  });
  const overrides = {
    brandBrief: '',
    brandKit: { secondaryColors: [], sponsorLogos: [] },
    connectedAccountIds: [],
  };
  assert.deepEqual(
    eventOrganizationDefaults(
      { organizationOverrides: overrides },
      organization,
      defaults,
    ),
    overrides,
  );
  assert.equal(
    campaignSchema.safeParse({
      ...draft(),
      organizationOverrides: { connectedAccountIds: ['a', 'a'] },
    }).success,
    false,
  );
});

test('saved pin coordinates enforce the 5 km anchor including polar and antimeridian cases', () => {
  const pin = {
    organizationId: org,
    label: 'Entrance',
    address: {
      label: 'Campus',
      lat: 53.5232,
      lng: -113.5263,
      placeId: 'example-place',
    },
    lat: 53.524,
    lng: -113.526,
  };
  assert.equal(savedPinInputSchema.safeParse(pin).success, true);
  assert.equal(
    savedPinInputSchema.safeParse({ ...pin, lat: 30.0444, lng: 31.2357 })
      .success,
    false,
  );
  const equator = {
    ...pin,
    address: { label: 'Anchor', lat: 0, lng: 0 },
    lng: 0,
  };
  const oneMetreDegrees = 180 / (Math.PI * 6371008.8);
  assert.equal(
    savedPinInputSchema.safeParse({ ...equator, lat: 4999 * oneMetreDegrees })
      .success,
    true,
  );
  assert.equal(
    savedPinInputSchema.safeParse({ ...equator, lat: 5001 * oneMetreDegrees })
      .success,
    false,
  );
  assert.ok(
    pinDistanceMetres({ lat: 0, lng: 179.99 }, { lat: 0, lng: -179.99 }) < 2300,
  );
  assert.ok(
    pinDistanceMetres({ lat: 89.999, lng: 0 }, { lat: 89.999, lng: 180 }) < 230,
  );
  for (const patch of [
    { lat: NaN },
    { lng: Infinity },
    { lat: 91 },
    { lng: -181 },
    { label: '  ' },
    { address: { ...pin.address, lat: -91 } },
  ])
    assert.equal(
      savedPinInputSchema.safeParse({ ...pin, ...patch }).success,
      false,
    );
});

test('unified start and end schedules validate chronological order and both daylight-saving offsets', () => {
  const schedule = {
    startsAt: '2024-11-03T01:30:00-04:00',
    endsAt: '2024-11-03T01:30:00-05:00',
    timeZone: 'America/New_York',
    settlement: 'auto',
  };
  assert.equal(eventLifecycleSchema.safeParse(schedule).success, true);
  assert.equal(
    eventLifecycleSchema.safeParse({
      ...schedule,
      startsAt: '2024-03-10T02:30:00-05:00',
    }).success,
    false,
  );
  assert.equal(
    eventLifecycleSchema.safeParse({ ...schedule, startsAt: schedule.endsAt })
      .success,
    false,
  );
  assert.equal(
    eventLifecycleSchema.safeParse({ ...schedule, startsAt: null }).success,
    true,
  );
});
