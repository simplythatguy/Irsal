import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';

registerHooks({
  resolve(specifier, context, next) {
    if (
      specifier.startsWith('.') &&
      !context.parentURL?.includes('/node_modules/') &&
      !extname(specifier)
    )
      return next(specifier + '.ts', context);
    return next(specifier, context);
  },
});
const { blankCampaign } = await import('../lib/document.ts');
const { runStudioAgent } = await import('../lib/studio-agent.ts');
const { applyStudioEventCommand } = await import('../lib/studio-native-actions.ts');
const {
  createCanPublish,
  createDateLabel,
  createDraftFields,
  createEntry,
  createValues,
  defaultCreateStart,
} = await import('../lib/create-event.ts');

const organizationId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const env = {
  OPENAI_API_KEY: 'fixture',
  WORKOS_COOKIE_PASSWORD: 'test-only-secret-that-is-longer-than-32-characters',
};
const sentence =
  'Welcome back night for new students on Friday at 8pm in the Student Union Courtyard, free, with a poster.';

test('empty or whitespace Create input creates nothing', () => {
  for (const value of ['', '   ', '\n\t '])
    assert.equal(createDraftFields(createEntry(value), new Date()), null);
});

test('a short entry becomes the name and a sentence goes to the assistant', () => {
  assert.deepEqual(createEntry('  Welcome  Back Night '), {
    kind: 'name',
    name: 'Welcome Back Night',
  });
  assert.equal(createEntry(sentence).kind, 'sentence');
  assert.equal(createEntry('Quiz night. Bring friends').kind, 'sentence');
  const start = new Date(2026, 9, 30, 14, 0);
  const fields = createDraftFields(createEntry(sentence), start);
  assert.equal(fields.name, '');
  assert.equal(fields.text, sentence);
  assert.equal(Date.parse(fields.startsAt), start.getTime());
  assert.match(fields.startsAt, /^2026-10-30T14:00:00[+-]\d{2}:\d{2}$/, 'the clock time Create showed, with its offset');
});

test('once the Create draft has a name, every entry goes to the assistant', () => {
  assert.deepEqual(createEntry('Pizza Party'), { kind: 'name', name: 'Pizza Party' });
  assert.deepEqual(createEntry('generate a couple', true), { kind: 'sentence', text: 'generate a couple' });
  assert.deepEqual(createEntry('more posters', true), { kind: 'sentence', text: 'more posters' });
});

test('a greeting or acknowledgement never becomes the event name', () => {
  for (const value of ['hello', 'Hi there!', 'thanks', 'ok', 'Good morning'])
    assert.deepEqual(createEntry(value), { kind: 'sentence', text: value });
  assert.equal(createEntry('Hello Kitty Market').kind, 'name');
});

test('the default date is the next evening at 7 PM: today before 5 PM, otherwise tomorrow', () => {
  const at = (date) => [date.getDate(), date.getHours(), date.getMinutes(), date.getSeconds()];
  assert.deepEqual(at(defaultCreateStart(new Date(2026, 9, 30, 9, 5))), [30, 19, 0, 0]);
  assert.deepEqual(at(defaultCreateStart(new Date(2026, 9, 30, 16, 59))), [30, 19, 0, 0]);
  assert.deepEqual(at(defaultCreateStart(new Date(2026, 9, 30, 17, 0))), [31, 19, 0, 0]);
  assert.deepEqual(at(defaultCreateStart(new Date(2026, 9, 31, 23, 40))), [1, 19, 0, 0]);
});

test('Publish needs a name, a date and a place', () => {
  const draft = blankCampaign('Untitled event', organizationId);
  assert.equal(createCanPublish(createValues(draft), true), false);
  const named = { ...draft, name: 'Welcome Back Night' };
  assert.equal(createCanPublish(createValues(named), true), false);
  const placed = { ...named, event: { ...named.event, venue: 'Courtyard' } };
  assert.equal(createCanPublish(createValues(placed), true), true);
});

function createTurn(t, outputs, messages, create = true) {
  const event = {
    ...blankCampaign('Untitled event', organizationId),
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    revision: 1,
    messages,
  };
  t.mock.method(globalThis, 'fetch', async (url) =>
    assert.fail('Unexpected network request: ' + url),
  );
  const modelCalls = [];
  const commands = [];
  const request = async (url, init) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    modelCalls.push(JSON.parse(init.body));
    const next = outputs.shift();
    assert.ok(next, 'model called more times than scripted');
    return Response.json({
      status: 'completed',
      output: [
        'text' in next
          ? {
              type: 'message',
              content: [{ type: 'output_text', text: next.text }],
            }
          : {
              type: 'function_call',
              call_id: 'call-' + modelCalls.length,
              name: next.tool,
              arguments: JSON.stringify(next.args),
            },
      ],
    });
  };
  async function run() {
    let reply = await runStudioAgent(
      {
        kind: 'start',
        eventId: event.id,
        revision: event.revision,
        userMessageId: messages.at(-1).id,
        capabilities: ['update_event', 'generate_poster', 'manage_event_operations'],
        ...(create ? { create: true } : {}),
      },
      { ownerId: 'owner', event, env, request },
    );
    while (reply.status === 'command') {
      commands.push(reply.command);
      reply = await runStudioAgent(
        {
          kind: 'resume',
          eventId: event.id,
          revision: event.revision,
          continuation: reply.continuation,
          operationId: reply.command.operationId,
          confirmed: false,
          result: {
            status: reply.command.tool === 'generate_poster' ? 'accepted' : 'completed',
            summary: 'Saved.',
          },
        },
        { ownerId: 'owner', event, env, request },
      );
    }
    return reply;
  }
  return { run, modelCalls, commands };
}

const fill = [
  { tool: 'update_event', args: { name: 'Welcome Back Night', details: { venue: 'Student Union Courtyard' } } },
  {
    tool: 'manage_event_operations',
    args: {
      operation: {
        action: 'update_schedule',
        startsAt: '2026-10-30T20:00:00-06:00',
        endsAt: null,
        timeZone: 'America/Edmonton',
      },
    },
  },
  {
    tool: 'manage_event_operations',
    args: {
      operation: {
        action: 'add_plan_items',
        tasks: [{ title: 'Book the courtyard' }, { title: 'Order snacks' }],
        agenda: [],
        expenses: [],
      },
    },
  },
  { tool: 'generate_poster', args: { mode: 'new', instruction: 'x', sourceCanvasId: null, format: null } },
];

test('one Create sentence fills the page through native operations and makes exactly one poster job', async (t) => {
  const turn = createTurn(
    t,
    [
      ...fill,
      { tool: 'generate_poster', args: { mode: 'new', instruction: 'again', sourceCanvasId: null, format: null } },
      { tool: 'manage_event_operations', args: { operation: { action: 'update_registration', state: 'open' } } },
      { text: 'Filled the name, date, place and a first plan. Making the poster now.' },
    ],
    [{ id: 'create-turn', role: 'user', text: sentence }],
  );
  const reply = await turn.run();
  assert.deepEqual(
    turn.commands.map((command) =>
      command.tool === 'manage_event_operations' ? command.args.operation.action : command.tool,
    ),
    ['update_event', 'update_schedule', 'add_plan_items', 'generate_poster'],
  );
  const posters = turn.commands.filter((command) => command.tool === 'generate_poster');
  assert.equal(posters.length, 1);
  assert.equal(posters[0].args.instruction, sentence, 'the image pipeline gets the original sentence');
  assert.ok(turn.commands.every((command) => !command.requiresConfirmation));
  assert.match(turn.modelCalls[0].instructions, /sent from Create/);
  const outputs = turn.modelCalls.flatMap((call) => call.input).filter((item) => item.type === 'function_call_output');
  assert.match(outputs.at(-2).output, /Only one image job/);
  assert.match(outputs.at(-1).output, /Publishing, sharing, sending/);
  assert.equal(reply.status, 'completed');
});

test("Luna's Create turn can save a brief's own name, its place and its end time", async (t) => {
  const brief = "Zack & Ashley's Wedding Nove 10 6pm until 10pm @ Burj Khalifa";
  const schedule = {
    action: 'update_schedule',
    startsAt: '2026-11-10T18:00:00+04:00',
    endsAt: '2026-11-10T22:00:00+04:00',
    timeZone: 'Asia/Dubai',
  };
  const turn = createTurn(
    t,
    [
      {
        tool: 'update_event',
        args: { name: "Zack & Ashley's Wedding", details: { title: "Zack & Ashley's Wedding", venue: 'Burj Khalifa' } },
      },
      { tool: 'manage_event_operations', args: { operation: schedule } },
      { text: 'Filled the name, date, time and place.' },
    ],
    [{ id: 'create-turn', role: 'user', text: brief }],
  );
  await turn.run();
  const [first] = turn.modelCalls;
  assert.match(first.instructions, /event's own name only, never its date, time or place words/);
  assert.match(first.instructions, /details\.venue set to the stated place \(after at, in or @\)/);
  assert.match(first.instructions, /endsAt, each as the stated clock time/);
  assert.match(first.instructions, /misspelled or abbreviated month/);
  const tool = (name) => first.tools.find((item) => item.name === name);
  assert.match(tool('update_event').description, /without its date, time or place/);
  const scheduleSchema = tool('manage_event_operations').parameters.properties.operation.anyOf.find(
    (branch) => branch.properties.action.const === 'update_schedule',
  );
  assert.deepEqual(Object.keys(scheduleSchema.properties).sort(), ['action', 'endsAt', 'startsAt', 'timeZone']);

  const [details, saved] = turn.commands;
  assert.deepEqual(saved.args.operation, schedule, 'the end time reaches the native schedule save');
  const event = {
    ...blankCampaign('Untitled event', organizationId),
    id: details.eventId,
    lifecycle: { settlement: 'auto', startsAt: '2026-11-02T19:00:00+04:00', timeZone: 'Asia/Dubai' },
  };
  const next = applyStudioEventCommand(event, details);
  assert.equal(next.name, "Zack & Ashley's Wedding");
  assert.equal(next.event.title, "Zack & Ashley's Wedding");
  assert.equal(next.event.venue, 'Burj Khalifa');
  assert.equal(createValues(next).place, 'Burj Khalifa', 'the event page and Create read the saved place');
});

test('ordinary first messages are not Create turns', async (t) => {
  const turn = createTurn(t, [{ text: 'Done.' }], [{ id: 'first', role: 'user', text: sentence }], false);
  await turn.run();
  assert.doesNotMatch(turn.modelCalls[0].instructions, /sent from Create/);
});

test('the Create instructions apply only to the first message of a new event', async (t) => {
  const turn = createTurn(
    t,
    [{ text: 'Done.' }],
    [
      { id: 'first', role: 'user', text: sentence },
      { id: 'reply', role: 'assistant', text: 'Filled.' },
      { id: 'later', role: 'user', text: 'Thanks' },
    ],
  );
  await turn.run();
  assert.doesNotMatch(turn.modelCalls[0].instructions, /sent from Create/);
});

test('Create shows a stated end on its Date row', () => {
  const zone = 'Asia/Dubai';
  const start = new Date('2026-11-10T14:00:00Z');
  const end = new Date('2026-11-10T18:00:00Z');
  assert.match(createDateLabel(start, zone, end), /10 Nov · 6:00–10:00 PM$/);
  assert.match(createDateLabel(start, zone), /10 Nov · 6:00 PM$/);
});
