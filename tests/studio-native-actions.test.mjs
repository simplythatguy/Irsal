import test from 'node:test';
import assert from 'node:assert/strict';
import { blankCampaign } from '../lib/document.ts';
import { imageDocument } from '../lib/image-design.ts';
import { addCanvas, removeCanvas } from '../lib/canvases.ts';
import { applyStudioEventCommand } from '../lib/studio-native-actions.ts';
import { campaignSchema } from '../lib/validation.ts';

const eventId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const operationId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const command = (tool, args) => ({
  tool,
  args,
  eventId,
  operationId,
  userMessageId: 'turn',
  revision: 1,
  requiresConfirmation: false,
});
const fixture = () => ({
  ...blankCampaign(),
  id: eventId,
  revision: 1,
  document: imageDocument(
    '/api/assets/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'portrait',
  ),
  messages: [
    { id: 'turn', role: 'user', text: 'Please organize these posters.' },
  ],
});

test('event commands preserve artwork and conversation and validate exact end times', () => {
  const before = fixture();
  const after = applyStudioEventCommand(
    before,
    command('update_event', {
      name: 'Opening night',
      details: { venue: 'Main hall' },
      endsAt: '2026-10-04T22:00:00Z',
      timeZone: 'America/Edmonton',
      settlement: 'auto',
    }),
  );
  assert.equal(after.name, 'Opening night');
  assert.equal(after.event.venue, 'Main hall');
  assert.deepEqual(after.messages, before.messages);
  assert.deepEqual(after.document, before.document);
  assert.equal(after.lifecycle.settlement, 'auto');
  assert.throws(
    () =>
      applyStudioEventCommand(
        before,
        command('update_event', { endsAt: '2026-10-04T22:00:00Z' }),
      ),
    /time zone/,
  );
  assert.throws(
    () =>
      applyStudioEventCommand(
        before,
        command('update_event', {
          endsAt: '2026-10-04T22:00:00-02:00',
          timeZone: 'America/Edmonton',
        }),
      ),
    /offset/,
  );
  const cleared = applyStudioEventCommand(
    after,
    command('update_event', { endsAt: null }),
  );
  assert.equal(cleared.lifecycle.endsAt, undefined);
  assert.equal(cleared.lifecycle.timeZone, undefined);
});

test('carousel groups retain exact requested membership/order and reject missing or unfinished posters', () => {
  let event = addCanvas(fixture(), 'main', 'square', true, 'second');
  event = addCanvas(event, 'second', 'story', false, 'unfinished');
  const group = command('manage_posters', {
    action: 'group',
    canvasIds: ['second', 'main'],
    name: 'Speaker line-up',
    groupId: null,
  });
  const grouped = applyStudioEventCommand(event, group);
  assert.deepEqual(grouped.carouselGroups[0].canvasIds, ['second', 'main']);
  assert.equal(grouped.carouselGroups[0].id, operationId);
  assert.deepEqual(
    applyStudioEventCommand(grouped, group).carouselGroups,
    grouped.carouselGroups,
  );
  assert.throws(
    () =>
      applyStudioEventCommand(event, {
        ...group,
        args: { ...group.args, canvasIds: ['main', 'missing'] },
      }),
    /no longer/,
  );
  assert.throws(
    () =>
      applyStudioEventCommand(event, {
        ...group,
        args: { ...group.args, canvasIds: ['main', 'unfinished'] },
      }),
    /Finish/,
  );
  assert.throws(
    () => applyStudioEventCommand(event, { ...group, eventId: 'foreign' }),
    /changed/,
  );
});

test('removing a poster cleans transcript and group references without changing surviving order', () => {
  let event = addCanvas(fixture(), 'main', 'square', true, 'second');
  event = addCanvas(event, 'second', 'story', true, 'third');
  event.messages.push({
    id: 'reply',
    role: 'assistant',
    text: 'Ready',
    canvasIds: ['main', 'second', 'third'],
  });
  event.carouselGroups = [
    { id: 'all', name: 'All', canvasIds: ['third', 'main', 'second'] },
    { id: 'two', name: 'Two', canvasIds: ['main', 'second'] },
  ];
  const result = removeCanvas(event, 'main');
  assert.deepEqual(result.messages[1].canvasIds, ['second', 'third']);
  assert.deepEqual(result.carouselGroups, [
    { id: 'all', name: 'All', canvasIds: ['third', 'second'] },
  ]);
  assert.equal(result.activeCanvasId, 'third');
  assert.equal(campaignSchema.safeParse(result).success, true);
  assert.deepEqual(event.carouselGroups[0].canvasIds, [
    'third',
    'main',
    'second',
  ]);
});

test('clearing a unified schedule end retains its exact start and zone, while free-text schedule edits route to native details', () => {
  const event = {
    ...fixture(),
    lifecycle: {
      startsAt: '2026-10-04T18:00:00Z',
      endsAt: '2026-10-04T22:00:00Z',
      timeZone: 'America/Edmonton',
      settlement: 'auto',
    },
  };
  const cleared = applyStudioEventCommand(
    event,
    command('update_event', { endsAt: null }),
  );
  assert.equal(cleared.lifecycle.startsAt, event.lifecycle.startsAt);
  assert.equal(cleared.lifecycle.timeZone, event.lifecycle.timeZone);
  assert.equal(cleared.lifecycle.endsAt, undefined);
  assert.throws(
    () =>
      applyStudioEventCommand(
        event,
        command('update_event', { details: { date: 'Next Friday' } }),
      ),
    /Use Event details/,
  );
  const moved = applyStudioEventCommand(
    event,
    command('update_event', { timeZone: 'America/New_York' }),
  );
  assert.equal(moved.lifecycle.startsAt, event.lifecycle.startsAt);
  assert.notEqual(moved.event.time, cleared.event.time);
});
