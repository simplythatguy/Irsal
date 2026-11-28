import test from 'node:test';
import assert from 'node:assert/strict';
import { blankCampaign } from '../lib/document.ts';
import { eventLocationUrl, publicEventLocation } from '../lib/event-location.ts';
import { campaignSchema } from '../lib/validation.ts';
import {
  applyEventDetailsEdit,
  eventDetailsValues,
  eventEndCandidates,
  eventEndLocal,
  resolveEventEnd,
  eventConnectionNetworks,
} from '../lib/event-management.ts';

const location = {
  address: {
    label: 'Garden Hall, 100 Street, Edmonton',
    lat: 53.5444,
    lng: -113.4909,
    placeId: 'private-google-place',
  },
  lat: 53.5448,
  lng: -113.4905,
};

test('event locations survive campaign validation, support removal and enforce the saved-place distance rule', () => {
  const original = blankCampaign('Opening');
  assert.equal('eventLocation' in campaignSchema.parse(original), false);
  const campaign = {
    ...original,
    event: { ...original.event, venue: location.address.label },
    eventLocation: {
      ...location,
      savedPinId: 'private-pin',
      organizationId: 'private-organization',
      ownerId: 'private-owner',
    },
  };
  assert.deepEqual(campaignSchema.parse(campaign).eventLocation, location);
  assert.equal(
    campaignSchema.parse({ ...campaign, eventLocation: null }).eventLocation,
    null,
  );
  for (const invalid of [
    { ...location, lat: 54 },
    { ...location, lat: 91 },
    { ...location, lng: -181 },
    { ...location, lat: Number.NaN },
    { ...location, lng: Number.POSITIVE_INFINITY },
    { ...location, address: { ...location.address, lat: -91 } },
  ])
    assert.equal(
      campaignSchema.safeParse({ ...campaign, eventLocation: invalid }).success,
      false,
    );
  assert.equal(
    campaignSchema.safeParse({
      ...campaign,
      eventLocation: {
        address: { label: 'Across the date line', lat: 0, lng: 179.99 },
        lat: 0,
        lng: -179.99,
      },
    }).success,
    true,
  );
});

test('public locations expose only the approved address and precise point bound to the current venue', () => {
  const expected = {
    address: 'Garden Hall, 100 Street, Edmonton',
    lat: 53.5448,
    lng: -113.4905,
  };
  assert.deepEqual(
    publicEventLocation(location, location.address.label),
    expected,
  );
  assert.deepEqual(
    publicEventLocation(location, '  ' + location.address.label + '  '),
    expected,
  );
  assert.equal(publicEventLocation(location, 'A different venue'), undefined);
  assert.equal(publicEventLocation(null, location.address.label), undefined);
  assert.equal(
    publicEventLocation({ ...location, lat: 54 }, location.address.label),
    undefined,
  );
  const url = new URL(eventLocationUrl(expected));
  assert.equal(url.origin + url.pathname, 'https://www.google.com/maps/search/');
  assert.equal(url.searchParams.get('query'), '53.5448,-113.4905');
  assert.throws(() => eventLocationUrl({ lat: 91, lng: 0 }));
});

test('event detail location edits and removals merge with their venue while preserving concurrent jobs', () => {
  const original = blankCampaign('Opening');
  const edit = eventDetailsValues(original);
  edit.event.venue = location.address.label;
  edit.eventLocation = location;
  const current = {
    ...original,
    revision: 4,
    generation: { jobId: 'new-job', pipeline: 'image', timings: {} },
    captions: { x: 'Newer caption' },
    event: { ...original.event, description: 'Newer description' },
  };
  const saved = applyEventDetailsEdit(current, original, edit);
  assert.deepEqual(saved.eventLocation, location);
  assert.equal(saved.event.venue, location.address.label);
  assert.equal(saved.event.description, 'Newer description');
  assert.equal(saved.generation, current.generation);
  assert.equal(saved.document, current.document);
  assert.equal(saved.captions, current.captions);
  assert.equal(saved.revision, 4);
  const remove = eventDetailsValues(saved);
  remove.eventLocation = null;
  assert.equal(applyEventDetailsEdit(saved, saved, remove).eventLocation, null);
  const manualVenue = eventDetailsValues(saved);
  manualVenue.event.venue = 'A text-only replacement';
  const replaced = applyEventDetailsEdit(saved, saved, manualVenue);
  assert.equal(replaced.event.venue, 'A text-only replacement');
  assert.equal(replaced.eventLocation, null);
  const draft = eventDetailsValues(saved);
  draft.eventLocation.address.label = 'Draft-only change';
  assert.equal(saved.eventLocation.address.label, location.address.label);
});

test('either concurrent venue or pin changes conflict with a location edit as one atomic choice', () => {
  const original = {
    ...blankCampaign('Opening'),
    eventLocation: location,
  };
  original.event.venue = location.address.label;
  const edit = eventDetailsValues(original);
  edit.eventLocation.lat += 0.001;
  assert.throws(
    () =>
      applyEventDetailsEdit(
        {
          ...original,
          event: { ...original.event, venue: 'Concurrent venue' },
        },
        original,
        edit,
      ),
    /changed/,
  );
  const manualVenue = eventDetailsValues(original);
  manualVenue.event.venue = 'My venue';
  assert.throws(
    () =>
      applyEventDetailsEdit(
        {
          ...original,
          eventLocation: { ...location, lng: location.lng + 0.001 },
        },
        original,
        manualVenue,
      ),
    /changed/,
  );
  const unchangedLocation = eventDetailsValues(original);
  unchangedLocation.name = 'Renamed';
  const newerLocation = { ...location, lat: location.lat + 0.001 };
  assert.deepEqual(
    applyEventDetailsEdit(
      { ...original, eventLocation: newerLocation },
      original,
      unchangedLocation,
    ).eventLocation,
    newerLocation,
  );
  delete unchangedLocation.eventLocation;
  assert.deepEqual(
    applyEventDetailsEdit(original, original, unchangedLocation).eventLocation,
    location,
  );
  const alreadySaved = {
    lat: edit.eventLocation.lat,
    lng: edit.eventLocation.lng,
    address: { ...edit.eventLocation.address },
  };
  assert.deepEqual(
    applyEventDetailsEdit(
      { ...original, eventLocation: alreadySaved },
      original,
      edit,
    ).eventLocation,
    edit.eventLocation,
  );
});

test('event end time converts the named zone to exact UTC independently of browser zone', () => {
  assert.equal(
    resolveEventEnd('2026-10-03T18:30', 'America/Edmonton'),
    '2026-10-04T00:30:00.000Z',
  );
  assert.equal(
    eventEndLocal('2026-10-04T00:30:00.000Z', 'America/Edmonton'),
    '2026-10-03T18:30:00',
  );
  assert.equal(
    resolveEventEnd('2026-10-03T18:30:25', 'Asia/Kathmandu'),
    '2026-10-03T12:45:25.000Z',
  );
});

test('DST gaps are rejected and repeated end times require an explicit occurrence', () => {
  assert.deepEqual(
    eventEndCandidates('2026-03-08T02:30', 'America/Edmonton'),
    [],
  );
  assert.throws(
    () => resolveEventEnd('2026-03-08T02:30', 'America/Edmonton'),
    /does not exist/,
  );
  const repeated = eventEndCandidates('2024-11-03T01:30', 'America/Edmonton');
  assert.deepEqual(repeated, [
    '2024-11-03T07:30:00.000Z',
    '2024-11-03T08:30:00.000Z',
  ]);
  assert.throws(
    () => resolveEventEnd('2024-11-03T01:30', 'America/Edmonton'),
    /occurs twice/,
  );
  assert.equal(
    resolveEventEnd('2024-11-03T01:30', 'America/Edmonton', repeated[1]),
    repeated[1],
  );
  assert.throws(() => resolveEventEnd('2026-02-30T13:00', 'UTC'), /valid end/);
  assert.throws(
    () => resolveEventEnd('2026-10-03T13:00', '+06:00'),
    /named time zone/,
  );
});

test('detail edits preserve newer jobs, captions, canvases, drafts and unedited event facts', () => {
  const original = blankCampaign('Opening', 'org-a');
  const edit = eventDetailsValues(original);
  edit.name = 'Opening night';
  edit.event.venue = 'Supplied venue';
  const current = {
    ...original,
    revision: 4,
    generation: { jobId: 'new-job', pipeline: 'image', timings: {} },
    composerDraft: 'Newer draft',
    event: { ...original.event, organizer: 'Newer organizer' },
    captions: { x: 'Newer caption' },
  };
  const saved = applyEventDetailsEdit(current, original, edit);
  assert.equal(saved.name, 'Opening night');
  assert.equal(saved.event.venue, 'Supplied venue');
  assert.equal(saved.event.organizer, 'Newer organizer');
  assert.equal(saved.generation, current.generation);
  assert.equal(saved.document, current.document);
  assert.equal(saved.captions, current.captions);
  assert.equal(saved.composerDraft, 'Newer draft');
  assert.equal(saved.revision, 4);
  assert.equal(saved.lifecycle, undefined);
});

test('detail conflicts fail closed, including coupled organization/team moves', () => {
  const original = blankCampaign('Opening', 'org-a');
  const edit = eventDetailsValues(original);
  edit.event.venue = 'My venue';
  assert.throws(
    () =>
      applyEventDetailsEdit(
        { ...original, event: { ...original.event, venue: 'Other venue' } },
        original,
        edit,
      ),
    /changed/,
  );
  assert.throws(
    () =>
      applyEventDetailsEdit(
        { ...original, id: 'another-event' },
        original,
        edit,
      ),
    /selected event changed/,
  );
  const move = eventDetailsValues(original);
  move.campaignId = 'org-b';
  assert.throws(
    () =>
      applyEventDetailsEdit(
        { ...original, teamId: 'new-team' },
        original,
        move,
      ),
    /assignment changed/,
  );
});

test('inheritance reset differs from an explicit empty default and preserves other overrides', () => {
  const original = {
    ...blankCampaign('Opening', 'org-a'),
    organizationOverrides: {
      connectedAccountIds: ['owned-account'],
      brandBrief: 'Existing brief',
    },
  };
  const edit = eventDetailsValues(original);
  delete edit.organizationOverrides.connectedAccountIds;
  const current = {
    ...original,
    organizationOverrides: {
      ...original.organizationOverrides,
      brandBrief: 'Newer brief',
    },
  };
  assert.deepEqual(
    applyEventDetailsEdit(current, original, edit).organizationOverrides,
    { brandBrief: 'Newer brief' },
  );
  edit.organizationOverrides.connectedAccountIds = [];
  assert.deepEqual(
    applyEventDetailsEdit(current, original, edit).organizationOverrides,
    { brandBrief: 'Newer brief', connectedAccountIds: [] },
  );
});

test('connection choices are exactly the requested networks inside the existing provider gate', () => {
  assert.deepEqual(eventConnectionNetworks('zernio'), [
    'instagram',
    'whatsapp',
    'x',
    'youtube',
    'linkedin',
    'discord',
    'slack',
    'tiktok',
  ]);
  assert.deepEqual(eventConnectionNetworks('postproxy'), [
    'instagram',
    'x',
    'linkedin',
  ]);
  assert.ok(!eventConnectionNetworks('zernio').includes('facebook'));
});

test('a chosen place keeps its pin under its own name, and any other venue text hides it', () => {
  const location = {
    address: { label: '1 Sheikh Mohammed bin Rashid Blvd, Dubai', lat: 25.1972, lng: 55.2744, name: 'Burj Khalifa' },
    lat: 25.1972,
    lng: 55.2744,
  };
  assert.deepEqual(publicEventLocation(location, 'Burj Khalifa'), {
    address: '1 Sheikh Mohammed bin Rashid Blvd, Dubai',
    lat: 25.1972,
    lng: 55.2744,
  });
  assert.ok(publicEventLocation(location, '1 Sheikh Mohammed bin Rashid Blvd, Dubai'), 'older pins match their address');
  assert.equal(publicEventLocation(location, 'Burj Khalifa ballroom'), undefined);
});
