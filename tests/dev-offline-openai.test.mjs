import test from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { handleOpenAI } from '../lib/dev-offline/openai.ts';
import { refinePosterPrompt } from '../lib/poster-prompt.ts';
import { generateCopyText } from '../lib/copy-provider.ts';
import { captionBudget, captionInstruction } from '../lib/copy-guidance.ts';
import {
  captionIdentityIssues,
  captionIssues,
} from '../lib/caption-quality.ts';
import { captionValidation } from '../lib/social-captions.ts';
import { generateOpenAIStructured } from '../lib/openai-structured.ts';
import { runStudioAgent } from '../lib/studio-agent.ts';
import { selectFreshPosterContext } from '../lib/poster-fresh-context.ts';
import { decideStudioVoiceNavigation } from '../lib/studio-voice-navigation.ts';
import { blankCampaign } from '../lib/document.ts';
import { posterChoiceCount } from '../lib/dev-offline/openai.ts';
import { posterEventFacts } from '../lib/poster-event-facts.ts';

const offline = (url, init) => handleOpenAI(new Request(url, init));

const commission = (overrides) => ({
  brief: 'Make a poster for Spring Mixer on May 3 at 7 pm at Hall B',
  comments: [],
  aspectRatio: 0.8,
  hasSource: false,
  hasAttachments: false,
  originalityPlan: {
    version: 'poster-originality-v1',
    candidate: 2,
    emphasisIndex: 1,
  },
  ...overrides,
});
const astra = { apiKey: 'offline-placeholder', model: 'gpt-6-astra' };

test('a new poster commission selects verbatim title, date, time and venue', async () => {
  const result = await refinePosterPrompt(commission(), astra, offline);
  assert.deepEqual(result.lettering, [
    'Spring Mixer',
    'May 3',
    '7 PM',
    'Hall B',
  ]);
  assert.equal(result.copyMode, 'verbatim');
  assert.deepEqual(result.authoredCopy, []);
  assert.match(result.direction, /Spring Mixer/);
});

test('the saved event title wins when the brief repeats it', async () => {
  const result = await refinePosterPrompt(
    commission({
      brief: 'Can you design the poster? It is the Night Market, Friday 9 pm.',
      existingEvent: { title: 'night market', description: '' },
    }),
    astra,
    offline,
  );
  assert.equal(result.lettering[0], 'Night Market');
  assert.ok(result.lettering.includes('9 PM'));
});

test('a source poster or attachment leaves lettering to the image model', async () => {
  for (const flags of [{ hasSource: true }, { hasAttachments: true }]) {
    const result = await refinePosterPrompt(commission(flags), astra, offline);
    assert.equal(result.lettering, null);
  }
});

test('a fresh concept carries the saved title into the commission lettering', async () => {
  const existingEvent = { title: 'Spring Mixer', description: '' };
  const conversation = {
    messages: [
      { role: 'user', text: 'Make a poster for Spring Mixer' },
      { role: 'assistant', text: 'Your poster is ready.' },
    ],
    omittedMessages: 0,
  };
  const brief = 'Try a whole new idea';
  const fresh = await selectFreshPosterContext(
    { brief, conversation, existingEvent },
    astra,
    offline,
  );
  assert.deepEqual(fresh.wording, ['Spring Mixer']);
  const result = await refinePosterPrompt(
    commission({ brief, freshContext: fresh, existingEvent }),
    astra,
    offline,
  );
  assert.deepEqual(result.lettering, ['Spring Mixer']);
});

test('voice navigation stays put offline', async () => {
  assert.deepEqual(
    await decideStudioVoiceNavigation({
      input: { text: 'Open the guest list', currentDestination: null },
      apiKey: 'offline-placeholder',
      request: offline,
    }),
    { destination: 'none' },
  );
});

test('a caption names the event and passes the route checks for every budget', async () => {
  const event = {
    title: 'Spring Mixer',
    organizer: '',
    date: 'May 3',
    time: '7 pm',
    venue: 'Hall B',
    description: 'A relaxed evening for new members.',
    website: '',
  };
  for (const platform of ['instagram', 'x', 'snapchat']) {
    const schema = z.object({
      caption: z.string().min(1).max(captionBudget(platform)),
      usedContextIds: z.array(z.string().max(40)).max(3),
    });
    const result = await generateCopyText(
      schema,
      captionInstruction(platform),
      { purpose: 'caption', event, platform, tone: 'friendly' },
      { OPENAI_API_KEY: 'offline-placeholder' },
      offline,
    );
    assert.deepEqual(
      [
        ...captionIssues(result.caption, result.usedContextIds, event, {
          status: 'unavailable',
          cached: false,
          items: [],
        }),
        ...captionValidation(result.caption, platform, 'post'),
        ...captionIdentityIssues(result.caption, event.title),
      ],
      [],
      platform,
    );
  }
});

test('an unrecognised structured schema is rejected like a provider format error', async () => {
  await assert.rejects(
    generateOpenAIStructured(
      z.object({ unknownField: z.string() }),
      'Anything.',
      {},
      { apiKey: 'offline-placeholder', model: 'gpt-6-astra' },
      offline,
    ),
    (error) => error.status === 400,
  );
});

const eventId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const messageId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const chatContext = (text) => ({
  ownerId: 'owner',
  env: {
    OPENAI_API_KEY: 'offline-placeholder',
    WORKOS_COOKIE_PASSWORD:
      'test-only-secret-that-is-longer-than-32-characters',
  },
  request: offline,
  event: {
    ...blankCampaign(),
    id: eventId,
    campaignId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    revision: 2,
    messages: [{ id: messageId, role: 'user', text }],
  },
});
const start = {
  kind: 'start',
  eventId,
  revision: 2,
  userMessageId: messageId,
  capabilities: ['generate_poster', 'manage_event_operations'],
};
const resume = (reply, status) => ({
  kind: 'resume',
  eventId,
  revision: 2,
  continuation: reply.continuation,
  operationId: reply.command.operationId,
  result: { status, summary: 'Native result.' },
  confirmed: false,
});

test('Chat turns a poster request into one poster command and closes after it starts', async () => {
  const context = chatContext('Make a poster for Spring Mixer');
  const reply = await runStudioAgent(start, context);
  assert.equal(reply.status, 'command');
  assert.equal(reply.command.tool, 'generate_poster');
  assert.equal(reply.command.args.mode, 'new');
  assert.equal(reply.command.args.sourceCanvasId, null);
  const final = await runStudioAgent(resume(reply, 'accepted'), context);
  assert.equal(final.status, 'completed');
  assert.match(final.text, /poster is on its way/);
});

test('Chat saves the stated event facts, then starts the poster', async () => {
  const context = chatContext(
    'Make a poster for Spring Mixer on May 3 at 7 pm at Hall B',
  );
  const withFacts = {
    ...start,
    capabilities: ['update_event', ...start.capabilities],
  };
  const facts = await runStudioAgent(withFacts, context);
  assert.equal(facts.command.tool, 'update_event');
  assert.deepEqual(facts.command.args, {
    name: 'Spring Mixer',
    details: {
      title: 'Spring Mixer',
      date: 'May 3',
      time: '7 pm',
      venue: 'Hall B',
    },
  });
  const poster = await runStudioAgent(resume(facts, 'completed'), context);
  assert.equal(poster.command.tool, 'generate_poster');
  const final = await runStudioAgent(resume(poster, 'accepted'), context);
  assert.match(final.text, /poster is on its way/);
});

test('a Create sentence fills the name, venue, schedule and checklist, then starts one poster', async () => {
  const context = chatContext(
    'Rooftop Jazz Night on Saturday 14 November 2026 at 8 pm at Skyline Terrace',
  );
  let reply = await runStudioAgent(
    { ...start, capabilities: ['update_event', ...start.capabilities], create: true },
    context,
  );
  const commands = [];
  while (reply.status === 'command') {
    commands.push(reply.command);
    reply = await runStudioAgent(resume(reply, 'completed'), context);
  }
  assert.deepEqual(
    commands.map((command) => command.args.operation?.action ?? command.tool),
    ['update_event', 'update_schedule', 'add_plan_items', 'generate_poster'],
  );
  assert.deepEqual(commands[0].args, {
    name: 'Rooftop Jazz Night',
    details: { title: 'Rooftop Jazz Night', venue: 'Skyline Terrace' },
  });
  assert.equal(commands[1].args.operation.startsAt, '2026-11-14T20:00:00+00:00');
  assert.equal(reply.status, 'completed');
});

test('a Create sentence keeps the host time zone Create saved', async () => {
  const context = chatContext('Rooftop Jazz Night on Saturday 14 November 2026 at 8 pm at Skyline Terrace');
  context.event.lifecycle = { startsAt: '2026-10-31T20:00:00.000Z', timeZone: 'Asia/Tokyo' };
  let reply = await runStudioAgent(
    { ...start, capabilities: ['update_event', ...start.capabilities], create: true },
    context,
  );
  while (reply.status === 'command' && reply.command.args.operation?.action !== 'update_schedule')
    reply = await runStudioAgent(resume(reply, 'completed'), context);
  assert.deepEqual(reply.command.args.operation, {
    action: 'update_schedule',
    startsAt: '2026-11-14T20:00:00+09:00',
    endsAt: null,
    timeZone: 'Asia/Tokyo',
  });
});

test("the owner's wedding brief saves its name, place, start and end, then letters all four facts", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-11-02T09:00:00Z') });
  const text = "Zack & Ashley's Wedding Nove 10 6pm until 10pm @ Burj Khalifa";
  const context = chatContext(text);
  context.event.lifecycle = { startsAt: '2026-11-02T19:00:00+04:00', timeZone: 'Asia/Dubai' };
  let reply = await runStudioAgent(
    { ...start, capabilities: ['update_event', ...start.capabilities], create: true },
    context,
  );
  const commands = [];
  while (reply.status === 'command') {
    commands.push(reply.command);
    reply = await runStudioAgent(resume(reply, 'completed'), context);
  }
  const [details, schedule, , poster] = commands;
  assert.deepEqual(details.args, {
    name: "Zack & Ashley's Wedding",
    details: { title: "Zack & Ashley's Wedding", venue: 'Burj Khalifa' },
  });
  assert.deepEqual(schedule.args.operation, {
    action: 'update_schedule',
    startsAt: '2026-11-10T18:00:00+04:00',
    endsAt: '2026-11-10T22:00:00+04:00',
    timeZone: 'Asia/Dubai',
  });
  assert.equal(poster.args.instruction, text);
  // The poster job reads the event as these commands saved it.
  const eventFacts = posterEventFacts(
    {
      event: { venue: details.args.details.venue },
      lifecycle: { settlement: 'auto', ...schedule.args.operation },
      eventLocation: null,
    },
    [text],
  );
  const result = await refinePosterPrompt(commission({ brief: text, eventFacts }), astra, offline);
  assert.deepEqual(result.lettering, [
    "Zack & Ashley's Wedding",
    'Tuesday 10 November',
    '6–10 PM',
    'Burj Khalifa',
  ]);
});

test('Chat asks for a new idea when the organizer wants a different concept', async () => {
  const reply = await runStudioAgent(
    start,
    chatContext('Try a different poster concept'),
  );
  assert.equal(reply.command.args.mode, 'new_idea');
});

test('Chat adds a starter checklist for a plan request', async () => {
  const context = chatContext('Help me plan this event');
  const reply = await runStudioAgent(start, context);
  assert.equal(reply.command.tool, 'manage_event_operations');
  assert.equal(reply.command.args.operation.action, 'add_plan_items');
  assert.ok(reply.command.args.operation.tasks.length >= 3);
  const final = await runStudioAgent(resume(reply, 'completed'), context);
  assert.match(final.text, /Plan checklist/);
});

test('Chat answers a greeting with text and never calls an unadvertised tool', async () => {
  const greeting = await runStudioAgent(start, chatContext('Hi there'));
  assert.equal(greeting.status, 'completed');
  assert.match(greeting.text, /local test assistant/);
  const withoutTools = await runStudioAgent(
    { ...start, capabilities: [] },
    chatContext('Make a poster for Spring Mixer'),
  );
  assert.equal(withoutTools.status, 'completed');
});

test('the offline commission prints a stated date, time and place in the saved form it is sent', async () => {
  const brief = "Zack & Ashley's Wedding Nove 10 6pm until 10pm @ burj khalifa";
  const eventFacts = { date: 'Tuesday 10 November', time: '6–10 PM', place: 'Burj Khalifa' };
  const saved = await refinePosterPrompt(commission({ brief, eventFacts }), astra, offline);
  assert.deepEqual(saved.lettering.map((line) => line.toLowerCase()), [
    "zack & ashley's wedding",
    'tuesday 10 november',
    '6–10 pm',
    'burj khalifa',
  ]);
  const named = await refinePosterPrompt(commission({ brief: "Zack & Ashley's Wedding", eventFacts: {} }), astra, offline);
  assert.deepEqual(named.lettering.map((line) => line.toLowerCase()), ["zack & ashley's wedding"], 'a fact it is not sent is not printed');
  // The server offers a fact only when the organizer stated it, earlier in the conversation too.
  const fresh = await refinePosterPrompt(
    commission({
      brief: 'I dont like the poster thats currently there, generate a couple for me to choose from',
      freshContext: { facts: [], wording: [], requirements: [] },
      eventFacts: { name: 'Live Music Night', date: 'Friday 6 November', time: '8 PM', place: 'The Warehouse' },
    }),
    astra,
    offline,
  );
  assert.deepEqual(fresh.lettering, ['Live Music Night', 'Friday 6 November', '8 PM', 'The Warehouse']);
});

test('requests for options name how many fresh posters to make', () => {
  const cases = [
    ['I dont like the poster thats currently there, generate a couple for me to choose from', 2],
    ['Give me a few poster options', 3],
    ['Can I see some options?', 3],
    ['Make 3 versions', 3],
    ['Show me five different posters to choose from', 4],
    ['two more concepts please', 2],
    ['Make the title bigger', null],
    ['Add a couple of tasks to the plan', null],
    ['Make a poster', null],
  ];
  for (const [text, count] of cases) assert.equal(posterChoiceCount(text), count, text);
});

test('the owner’s two messages: Create names the event, then a couple of fresh posters without a rename', async () => {
  const first = 'A live music night at the warehouse, this Friday at 8.';
  const follow = 'I dont like the poster thats currently there, generate a couple for me to choose from';
  const created = chatContext(first);
  let reply = await runStudioAgent(
    { ...start, capabilities: ['update_event', ...start.capabilities], create: true },
    created,
  );
  assert.equal(reply.command.tool, 'update_event');
  assert.deepEqual(reply.command.args, {
    name: 'Live Music Night',
    details: { title: 'Live Music Night', venue: 'The Warehouse' },
  });

  const followId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const named = chatContext(follow);
  named.event = {
    ...named.event,
    name: 'Live Music Night',
    event: { ...named.event.event, title: 'Live Music Night', venue: 'The Warehouse' },
    messages: [
      { id: messageId, role: 'user', text: first },
      { id: followId, role: 'user', text: follow },
    ],
  };
  reply = await runStudioAgent(
    { ...start, userMessageId: followId, capabilities: ['update_event', ...start.capabilities] },
    named,
  );
  assert.equal(reply.command.tool, 'generate_poster', 'a sentence about the poster never renames the event');
  assert.equal(reply.command.args.mode, 'new_idea');
  assert.equal(reply.command.args.choices, 2);
  assert.equal(reply.command.args.instruction, follow);
  const final = await runStudioAgent({ ...resume(reply, 'accepted'), revision: 2 }, named);
  assert.equal(final.text, 'Which one do you like?');
});

test('an explicit rename is the one later message that changes the name', async () => {
  const context = chatContext('Rename the event to Warehouse Sessions');
  context.event = { ...context.event, name: 'Live Music Night' };
  const reply = await runStudioAgent({ ...start, capabilities: ['update_event', ...start.capabilities] }, context);
  assert.equal(reply.command.tool, 'update_event');
  assert.deepEqual(reply.command.args, { name: 'Warehouse Sessions', details: { title: 'Warehouse Sessions' } });
});

test('a named event’s commission prints its saved name, never the feedback sentence', async () => {
  const result = await refinePosterPrompt(
    commission({
      brief: 'I dont like the poster thats currently there, generate a couple for me to choose from',
      freshContext: { facts: [], wording: [], requirements: [] },
      eventFacts: { name: 'Live Music Night' },
    }),
    astra,
    offline,
  );
  assert.deepEqual(result.lettering, ['Live Music Night']);
});
