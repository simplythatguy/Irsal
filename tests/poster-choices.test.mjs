import test from 'node:test';
import assert from 'node:assert/strict';
import { blankCampaign } from '../lib/document.ts';
import {
  canvasesFor,
  choosePoster,
  eventPosterCanvas,
  pendingPosterChoice,
  syncPosterChoice,
  withoutPosterChoice,
} from '../lib/canvases.ts';
import { posterChoiceSlots } from '../lib/poster-choices.ts';
import { posterOriginalityPlan } from '../lib/poster-originality.ts';
import { campaignSchema } from '../lib/validation.ts';
import { posterEventFacts } from '../lib/poster-event-facts.ts';
import { runStudioAgent } from '../lib/studio-agent.ts';
import { parseStudioTool } from '../lib/studio-tools-server.ts';

const eventId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const orgId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const firstId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const followId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const FIRST = 'A live music night at the warehouse, this Friday at 8.';
const FOLLOW = 'I dont like the poster thats currently there, generate a couple for me to choose from';

const image = (src) => {
  const layer = { id: 'poster', name: 'Poster', type: 'image', role: 'artwork', x: 0, y: 0, width: 1, height: 1, color: '#ffffff', src };
  return { version: 1, renderMode: 'image', background: '#101010', layers: [layer], overrides: { portrait: [layer] } };
};
const poster = (id, completedAt) => ({
  id,
  name: 'Poster ' + id,
  format: 'portrait',
  document: { ...blankCampaign().document, ...image(`/api/assets/${id}`) },
  generation: { pipeline: 'image-chat-v1', timings: {}, completedAt },
});
const named = (canvases = [poster('main', '2026-11-02T10:00:00.000Z')]) => ({
  ...blankCampaign('Live Music Night', orgId),
  id: eventId,
  revision: 3,
  event: { ...blankCampaign().event, title: 'Live Music Night', venue: 'The Warehouse' },
  lifecycle: { settlement: 'auto', startsAt: '2026-11-06T20:00:00+04:00', timeZone: 'Asia/Dubai' },
  canvases,
  activeCanvasId: canvases[0].id,
  document: canvases[0].document,
  messages: [
    { id: firstId, role: 'user', text: FIRST },
    { id: followId, role: 'user', text: FOLLOW },
  ],
});

// ---------------------------------------------------------------- the real assistant path

const env = {
  OPENAI_API_KEY: 'fixture-key',
  WORKOS_COOKIE_PASSWORD: 'test-only-secret-that-is-longer-than-32-characters',
};
const start = {
  kind: 'start',
  eventId,
  revision: 3,
  userMessageId: followId,
  capabilities: ['update_event', 'generate_poster'],
};
const call = (name, args) => ({
  status: 'completed',
  output: [{ type: 'function_call', name, arguments: JSON.stringify(args), call_id: 'call-one', id: 'fc-one' }],
});
const choices = { mode: 'new_idea', instruction: 'rewritten', sourceCanvasId: null, format: null, choices: 2 };

test('a request for options reaches the poster path as one call with independent choices and the exact words', async () => {
  let sent;
  const reply = await runStudioAgent(start, {
    ownerId: 'owner',
    event: named(),
    env,
    now: Date.parse('2026-11-02T09:00:00Z'),
    request: async (_url, init) => {
      sent = JSON.parse(init.body);
      return Response.json(call('generate_poster', choices));
    },
  });
  assert.equal(reply.status, 'command');
  assert.equal(reply.command.tool, 'generate_poster');
  assert.equal(reply.command.args.choices, 2);
  assert.equal(reply.command.args.mode, 'new_idea');
  assert.equal(reply.command.args.instruction, FOLLOW, 'the image path receives the organizer’s own words');
  assert.match(sent.instructions, /POSTER CHOICES: when the user asks for options/);
  assert.match(sent.instructions, /2 for a couple, 3 when no number is given, at most 4/);
  assert.match(
    sent.instructions,
    /feedback about a poster, a poster request and a request for options never rename the event/,
  );
  assert.doesNotMatch(sent.instructions, /This is the first message of a new event/, 'a follow-up is not a Create turn');
  assert.equal(sent.input[1].role, 'developer');
  assert.match(sent.input[1].content, /Asia\/Dubai\): Monday, 2 November 2026 at 13:00/, 'relative days resolve in the event zone');
});

test('choices stay fresh posters and need room for all of them before any request', async () => {
  const run = (event, args) =>
    runStudioAgent(start, {
      ownerId: 'owner',
      event,
      env,
      request: async (_url, init) =>
        JSON.parse(init.body).input.some((item) => item.type === 'function_call_output')
          ? Response.json({ status: 'completed', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Blocked.' }] }] })
          : Response.json(call('generate_poster', args)),
    });
  const edit = await run(named(), { ...choices, mode: 'edit', sourceCanvasId: 'main' });
  assert.equal(edit.status, 'completed');
  assert.match(edit.text, /Blocked|fresh posters/);
  const full = named(Array.from({ length: 11 }, (_, index) => poster('p' + index, '2026-11-02T10:00:00.000Z')));
  const crowded = await run(full, choices);
  assert.equal(crowded.status, 'completed');
  assert.throws(() => parseStudioTool('generate_poster', JSON.stringify({ ...choices, choices: 5 })));
  assert.equal(parseStudioTool('generate_poster', JSON.stringify({ ...choices, choices: null })).args.choices, undefined);
});

test('the first Create turn names the event from its description and resolves its day and hour', async () => {
  let instructions = '';
  await runStudioAgent(
    { ...start, userMessageId: firstId, create: true },
    {
      ownerId: 'owner',
      event: { ...named(), name: 'Untitled event', messages: [{ id: firstId, role: 'user', text: FIRST }] },
      env,
      request: async (_url, init) => {
        instructions = JSON.parse(init.body).instructions;
        return Response.json({ status: 'completed', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Filled.' }] }] });
      },
    },
  );
  assert.match(instructions, /is named \\?"Live Music Night\\?" with details.venue \\?"The Warehouse\\?"/);
  assert.match(instructions, /a bare hour with no am or pm \(at 8\) as an evening time \(8 PM\)/);
  assert.match(instructions, /this Friday, tomorrow\) as its next occurrence from the current date line/);
});

test('a named event’s poster prints its saved name and the facts its brief states, never a sentence about the poster', () => {
  const event = named();
  const now = Date.parse('2026-11-02T09:00:00Z');
  assert.deepEqual(posterEventFacts(event, [FIRST], now), {
    name: 'Live Music Night',
    date: 'Friday 6 November',
    time: '8 PM',
    place: 'The Warehouse',
  });
  assert.deepEqual(posterEventFacts(event, [FOLLOW], now), { name: 'Live Music Night' });
  assert.equal(posterEventFacts({ ...event, event: { ...event.event, title: 'Untitled event' } }, [FOLLOW], now), undefined);
  assert.equal(posterEventFacts(event, ['Party at 10 Downing Street on Friday'], now).time, undefined);
});

// ---------------------------------------------------------------- the choice and the event poster

test('posters to choose from get their own request and canvas IDs, the same on every replay', async () => {
  const requestId = '11111111-1111-5111-8111-111111111111';
  const slots = await posterChoiceSlots(requestId, 3);
  assert.deepEqual(slots.map((slot) => slot.index), [0, 1, 2]);
  assert.equal(slots[0].requestId, requestId);
  assert.equal(new Set(slots.map((slot) => slot.requestId)).size, 3);
  assert.equal(new Set(slots.map((slot) => slot.canvasId)).size, 3);
  assert.ok(slots.every((slot) => !slot.inPlace));
  assert.deepEqual(await posterChoiceSlots(requestId, 3), slots);
  for (const slot of slots) assert.match(slot.requestId + slot.canvasId, /^[0-9a-f-]{72}$/);
  const first = await posterChoiceSlots(requestId, 9, 'main');
  assert.equal(first.length, 4, 'at most four');
  assert.deepEqual([first[0].canvasId, first[0].inPlace], ['main', true]);
  assert.equal(first.filter((slot) => slot.inPlace).length, 1);
});

test('the posters of one set take different concepts', () => {
  const plans = [0, 1, 2, 3].map((index) =>
    posterOriginalityPlan('22222222-2222-4222-8222-22222222222' + index, { set: followId, index }),
  );
  assert.equal(new Set(plans.map((plan) => plan.candidate)).size, 4);
  assert.equal(new Set(plans.map((plan) => plan.emphasisIndex)).size, 4);
  assert.deepEqual(posterOriginalityPlan('a'), posterOriginalityPlan('a'), 'an ordinary request keeps its plan');
});

test('candidates wait side by side; Use this makes one the event poster and keeps the others', () => {
  const choiceId = 'choice:' + followId;
  let event = {
    ...named(),
    posterChoice: { id: choiceId, canvasIds: ['c1', 'c2'], createdAt: '2026-11-02T11:00:00.000Z' },
    messages: [...named().messages, { id: choiceId, role: 'assistant', text: '', posterChoice: true }],
  };
  assert.deepEqual(
    pendingPosterChoice(event).candidates.map((candidate) => [candidate.id, !!candidate.canvas]),
    [['c1', false], ['c2', false]],
    'both are on their way',
  );
  event = syncPosterChoice({ ...event, canvases: [...event.canvases, poster('c1', '2026-11-02T11:01:00.000Z')] });
  assert.deepEqual(event.messages.at(-1).canvasIds, ['c1'], 'the row lists a poster once it exists');
  assert.ok(campaignSchema.safeParse(event).success, 'the saved shape stays valid while a poster is on its way');
  event = syncPosterChoice({ ...event, canvases: [...event.canvases, poster('c2', '2026-11-02T11:02:00.000Z')] });
  assert.equal(eventPosterCanvas(event).id, 'main', 'an unchosen candidate never replaces the event poster');

  const chosen = choosePoster(event, 'c1', new Date('2026-11-02T11:05:00.000Z'));
  assert.equal(eventPosterCanvas(chosen).id, 'c1');
  assert.equal(chosen.activeCanvasId, 'c1');
  assert.equal(pendingPosterChoice(chosen), null);
  assert.deepEqual(canvasesFor(chosen).map((canvas) => canvas.id), ['main', 'c1', 'c2'], 'nothing is deleted');
  assert.ok(campaignSchema.safeParse(chosen).success);

  const later = { ...chosen, canvases: [...chosen.canvases, poster('edit', '2026-11-02T12:00:00.000Z')] };
  assert.equal(eventPosterCanvas(later).id, 'edit', 'a newer poster becomes the event poster');
  assert.equal(choosePoster(event, 'missing'), event, 'only a made poster can be chosen');
});

test('a candidate that fails leaves the set, and an empty set ends', () => {
  const choiceId = 'choice:' + followId;
  const event = {
    ...named(),
    posterChoice: { id: choiceId, canvasIds: ['c1', 'c2'], createdAt: '2026-11-02T11:00:00.000Z' },
    messages: [...named().messages, { id: choiceId, role: 'assistant', text: '', posterChoice: true }],
  };
  const one = withoutPosterChoice(event, 'c2');
  assert.deepEqual(one.posterChoice.canvasIds, ['c1']);
  assert.equal(withoutPosterChoice(one, 'c1').posterChoice, undefined);
  assert.equal(withoutPosterChoice(event, 'other'), event);
});
