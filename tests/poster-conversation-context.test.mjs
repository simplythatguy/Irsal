import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileFunction } from 'node:vm';
import ts from 'typescript';
import * as transport from './fixtures/image-design-transport.mjs';

registerHooks({
  resolve(specifier, context, next) {
    const normalized = specifier.startsWith('.')
      ? new URL(specifier, context.parentURL)
      : null;
    if (normalized) {
      if (!extname(normalized.pathname)) normalized.pathname += '.ts';
      if (
        [
          'owned-assets',
          'server',
          'design-assets',
          'poster-taste-store',
          'poster-prompt',
          'poster-fresh-context',
        ].some((name) => normalized.pathname.endsWith('/lib/' + name + '.ts'))
      )
        return {
          url: new URL('./fixtures/image-design-transport.mjs', import.meta.url)
            .href,
          shortCircuit: true,
        };
      if (existsSync(fileURLToPath(normalized)))
        return { url: normalized.href, shortCircuit: true };
    }
    return next(specifier, context);
  },
});

const generation = await import('../lib/poster-generation.ts');
const { blankCampaign } = await import('../lib/document.ts');
const { canvasesFor, selectCanvas } = await import('../lib/canvases.ts');
const { posterImageSource, imageDocument } =
  await import('../lib/image-design.ts');
const { campaignSchema } = await import('../lib/validation.ts');
const { posterConversationFor } = await import('../lib/poster-conversation.ts');

// Run the real saved-revision normalization with a read-only revision lookup.
// No job, database, network or paid provider is created by this fixture.
function durableFixture(source, extraScope = {}) {
  const file = ts.createSourceFile(
    'generation-jobs.ts',
    readFileSync(new URL('../lib/generation-jobs.ts', import.meta.url), 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  const bodies = file.statements.filter(
    (node) =>
      ts.isFunctionDeclaration(node) &&
      ['sourceForJob', 'durableRequest'].includes(node.name?.text),
  );
  const compiled = ts.transpileModule(
    bodies.map((node) => node.getText(file)).join('\n'),
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
      },
    },
  ).outputText;
  const scope = {
    ...generation,
    campaignSchema,
    canvasesFor,
    selectCanvas,
    posterImageSource,
    requireActiveGroup: async () => {},
    requestUser: () => ({ id: 'fixture-owner' }),
    parseObject: JSON.parse,
    ApiError: transport.ApiError,
    posterConversationFor,
    ...extraScope,
  };
  const db = {
    prepare(sql) {
      assert.match(sql, /^SELECT /);
      return {
        bind(...values) {
          assert.deepEqual(values, [
            source.id,
            source.revision,
            'fixture-owner',
          ]);
          return { first: async () => ({ payload: JSON.stringify(source) }) };
        },
      };
    },
  };
  const normalize = compileFunction(
    `with (scope) { ${compiled}; return durableRequest; }`,
    ['scope'],
  )(scope);
  return (input) => normalize(db, input);
}

function conversationEvent() {
  return {
    ...blankCampaign(),
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    revision: 7,
    campaignId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
    messages: [
      {
        id: 'subject',
        role: 'user',
        text: 'Make a poster for NIGHT MARKET. Print "Friday, 23 October" exactly. Use blue.',
      },
      {
        id: 'proposal',
        role: 'assistant',
        text: 'I suggest the title "Moonlight Shopping" and a gold palette.',
      },
      {
        id: 'correction',
        role: 'user',
        text: 'Keep NIGHT MARKET, not your suggested title. Change blue to deep red. No sponsors.',
      },
      ...Array.from({ length: 18 }, (_, i) => ({
        id: 'chat-' + i,
        role: i % 2 ? 'assistant' : 'user',
        text: 'Event preparation discussion ' + i,
      })),
      { id: 'generate', role: 'user', text: 'Go ahead and generate it now.' },
    ],
  };
}

function requestFor(source) {
  return {
    brief: source.messages.find((message) => message.id === 'generate').text,
    current: {
      ...source,
      messages: [{ id: 'injected', role: 'user', text: 'UNSAVED CLIENT FACT' }],
    },
    format: 'portrait',
    assets: [],
    comments: [],
    job: {
      requestId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      designId: source.id,
      sourceRevision: source.revision,
      inputCanvasId: 'main',
      targetCanvasId: 'main',
      kind: 'design',
      userMessageId: 'generate',
    },
  };
}

test('first poster returns the exact saved event facts instead of the latest complaint', async () => {
  transport.state.calls = [];
  transport.state.env = {};
  const source = conversationEvent();
  source.name = 'RC Cars & Code';
  source.event = {
    title: 'RC Cars & Code',
    organizer: 'Calgary RC Club',
    date: 'November 1, 2026',
    time: '4–7 PM',
    venue: 'Downtown library in Calgary',
    description: 'An in-person RC car and coding event for about 50 people.',
    website: '',
  };
  const complaint =
    'I dont see the tasks I have to do and I also dont see the poster';
  source.messages.at(-1).text = complaint;
  const accepted = await durableFixture(source)({
    ...requestFor(source),
    savedEvent: { ...source.event, title: 'UNSAVED CLIENT TITLE' },
  });
  assert.equal(
    accepted.request.current,
    undefined,
    'event metadata must not manufacture a source image for the first poster',
  );
  const response = await generation.executePosterGeneration(
    accepted.request,
    'https://fixture.invalid',
    undefined,
    accepted.request.campaignContext,
  );
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.deepEqual(result.event, source.event);
  assert.equal(
    transport.state.calls.filter((call) => call.stage === 'image').length,
    1,
  );
  assert.equal(
    transport.state.calls.filter((call) => call.stage === 'metadata').length,
    0,
  );
});

test('first poster after a conversation carries saved wording and corrections into refinement and the image prompt', async () => {
  transport.state.calls = [];
  transport.state.env = {
    POSTER_PROMPT_MODEL: 'gpt-6.1-sol',
    POSTER_PROMPT_SERVICE_TIER: 'fast',
  };
  const source = conversationEvent();
  const accepted = await durableFixture(source)(requestFor(source));
  const response = await generation.executePosterGeneration(
    accepted.request,
    'https://fixture.invalid',
    undefined,
    accepted.request.campaignContext,
  );
  assert.equal(response.status, 200);
  const prompt = transport.state.calls.find((call) => call.stage === 'prompt');
  assert.equal(prompt.input.brief, 'Go ahead and generate it now.');
  assert.ok(
    JSON.stringify(prompt.input).includes('Friday, 23 October'),
    'earlier exact wording must reach the existing Sol refinement',
  );
  assert.ok(
    JSON.stringify(prompt.input).includes('Change blue to deep red'),
    'the later correction must survive',
  );
  assert.ok(!JSON.stringify(prompt.input).includes('UNSAVED CLIENT FACT'));
  const image = transport.state.calls.find((call) => call.stage === 'image');
  assert.match(image.prompt, /Friday, 23 October/);
  assert.match(image.prompt, /Change blue to deep red/);
  assert.equal(
    transport.state.calls.filter((call) => call.stage === 'image').length,
    1,
  );
});

test('context preserves exact roles and text, excludes later messages, attachment URLs and client-supplied history', async () => {
  const source = conversationEvent();
  source.messages[0].text = '  ليلة السوق\n"الجمعة ٢٣ أكتوبر"  ';
  source.messages[0].attachments = [
    {
      name: 'Earlier reference',
      url: '/api/assets/11111111-1111-4111-8111-111111111111',
    },
  ];
  source.messages.push({
    id: 'later',
    role: 'user',
    text: 'FUTURE FACT MUST NOT LEAK',
  });
  const input = requestFor(source);
  input.conversation = {
    messages: [{ role: 'user', text: 'FORGED CONTEXT' }],
    omittedMessages: 0,
  };
  const accepted = await durableFixture(source)(input);
  assert.equal(
    accepted.request.current,
    undefined,
    'the first canvas still uses the existing first-poster path',
  );
  assert.deepEqual(
    accepted.request.conversation.messages,
    source.messages.slice(0, -2).map(({ role, text }) => ({ role, text })),
  );
  assert.equal(accepted.request.conversation.omittedMessages, 0);
  assert.doesNotMatch(
    JSON.stringify(accepted.request.conversation),
    /FORGED|FUTURE|UNSAVED|api\/assets/,
  );
  assert.deepEqual(
    accepted.request.assets,
    [],
    'prior attachments are not silently resurrected',
  );
});

test('a verified source request cutoff excludes settled source-era choices without reporting them as budget omissions', () => {
  const source = conversationEvent();
  const context = posterConversationFor(source, 'generate', 'correction');
  assert.deepEqual(
    context.messages,
    source.messages.slice(3, -1).map(({ role, text }) => ({ role, text })),
  );
  assert.equal(context.omittedMessages, 0);
  assert.equal(
    posterConversationFor(source, 'generate', 'generate'),
    undefined,
  );
  assert.deepEqual(
    posterConversationFor(source, 'generate', 'outside-current-window'),
    posterConversationFor(source, 'generate'),
    'an unavailable source marker cannot invent a cutoff',
  );
});

test('legacy requests without a pinned message keep their existing scope and discard forged context', async () => {
  const source = conversationEvent();
  const input = requestFor(source);
  delete input.job.userMessageId;
  input.conversation = {
    messages: [{ role: 'user', text: 'FORGED LEGACY CONTEXT' }],
    omittedMessages: 0,
  };
  const accepted = await durableFixture(source)(input);
  assert.equal(accepted.request.conversation, undefined);
  assert.equal(accepted.request.brief, input.brief);
  assert.equal(posterConversationFor(source, 'absent'), undefined);
  assert.equal(posterConversationFor(source, source.messages[0].id), undefined);
});

test('a fresh concept on a blank canvas retains owned native event facts without forwarding raw history to creativity', async () => {
  transport.state.env = { POSTER_PROMPT_MODEL: 'gpt-6.1-sol' };
  transport.state.calls = [];
  transport.state.freshContext = {
    facts: ['Garden Hall', '6 PM'],
    wording: ['NIGHT MARKET'],
    requirements: [],
  };
  const source = conversationEvent();
  source.event.title = 'NIGHT MARKET';
  source.event.venue = 'Garden Hall';
  source.event.time = '6 PM';
  const accepted = await durableFixture(source)({
    ...requestFor(source),
    newIdea: true,
  });
  assert.deepEqual(accepted.request.current.event, source.event);
  const response = await generation.executePosterGeneration(
    accepted.request,
    'https://fixture.invalid',
    undefined,
    accepted.request.campaignContext,
  );
  assert.equal(response.status, 200);
  const selection = transport.state.calls.find(
    (call) => call.stage === 'fresh-context',
  );
  assert.equal(selection.input.existingEvent.venue, 'Garden Hall');
  assert.equal(selection.input.existingEvent.time, '6 PM');
  assert.doesNotMatch(JSON.stringify(selection.input), /UNSAVED CLIENT FACT/);
  const commission = transport.state.calls.find(
    (call) => call.stage === 'prompt',
  );
  assert.equal(commission.input.conversation, undefined);
  assert.equal(commission.input.existingEvent, undefined);
  assert.deepEqual(commission.input.freshContext, transport.state.freshContext);
});

test('format adaptation strips conversation while ordinary edits keep source authority and skip refinement', async () => {
  transport.state.env = { POSTER_PROMPT_MODEL: 'gpt-6.1-sol' };
  const source = conversationEvent();
  source.document = imageDocument(
    '/api/assets/11111111-1111-4111-8111-111111111111',
    'portrait',
  );
  const input = requestFor(source);
  input.sourceUrl = source.document.layers[0].src;
  input.job.resultCanvasId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  input.newIdea = false;
  const accepted = await durableFixture(source)(input);
  transport.state.calls = [];
  const edited = await generation.executePosterGeneration(
    accepted.request,
    'https://fixture.invalid',
    undefined,
    accepted.request.campaignContext,
  );
  assert.equal(edited.status, 200);
  assert.equal(
    transport.state.calls.some((call) => call.stage === 'prompt'),
    false,
  );
  assert.match(
    transport.state.calls.find((call) => call.stage === 'image').prompt,
    /source poster is the approved current state/,
  );
  transport.state.calls = [];
  transport.state.freshContext = {
    facts: ['NIGHT MARKET', 'Friday, 23 October'],
    wording: ['NIGHT MARKET', 'Friday, 23 October'],
    requirements: [],
  };
  const newConcept = await generation.executePosterGeneration(
    { ...accepted.request, newIdea: true },
    'https://fixture.invalid',
    undefined,
    accepted.request.campaignContext,
  );
  assert.equal(newConcept.status, 200);
  assert.match(
    transport.state.calls.find((call) => call.stage === 'image').prompt,
    /FRESH CONCEPT CONTENT/,
  );
  const freshPrompt = transport.state.calls.find(
    (call) => call.stage === 'prompt',
  );
  assert.equal(freshPrompt.input.conversation, undefined);
  assert.equal(freshPrompt.input.existingEvent, undefined);
  assert.equal(freshPrompt.input.hasSource, false);
  const freshImage = transport.state.calls.find(
    (call) => call.stage === 'image',
  );
  assert.deepEqual(freshImage.references, []);
  assert.match(freshImage.prompt, /Friday, 23 October/);
  assert.doesNotMatch(freshImage.prompt, /deep red|gold palette|Use blue/);
  const adapting = await generation.preparePosterGeneration(
    { ...accepted.request, job: { ...input.job, kind: 'format' } },
    null,
  );
  assert.equal(adapting.input.conversation, undefined);
});

test('a first poster offers the exact saved schedule and place as clean lettering facts', async () => {
  transport.state.calls = [];
  transport.state.env = {
    POSTER_PROMPT_MODEL: 'gpt-6.1-sol',
    POSTER_PROMPT_SERVICE_TIER: 'fast',
  };
  const source = conversationEvent();
  const brief = "Zack & Ashley's Wedding Nove 10 6pm until 10pm @ Burj Khalifa";
  source.messages.find((message) => message.id === 'generate').text = brief;
  source.event = { ...source.event, title: "Zack & Ashley's Wedding", venue: 'Burj Khalifa' };
  source.lifecycle = {
    settlement: 'auto',
    startsAt: '2026-11-10T18:00:00+04:00',
    endsAt: '2026-11-10T22:00:00+04:00',
    timeZone: 'Asia/Dubai',
  };
  const accepted = await durableFixture(source)({
    ...requestFor(source),
    savedLifecycle: { settlement: 'auto', startsAt: '2030-01-01T09:00:00+04:00', timeZone: 'Asia/Dubai' },
  });
  assert.deepEqual(accepted.request.savedLifecycle, source.lifecycle, 'the saved revision, not the client, supplies the schedule');
  assert.equal(accepted.request.current, undefined);
  const response = await generation.executePosterGeneration(
    accepted.request,
    'https://fixture.invalid',
    undefined,
    accepted.request.campaignContext,
  );
  assert.equal(response.status, 200);
  const prompt = transport.state.calls.find((call) => call.stage === 'prompt');
  assert.equal(prompt.input.eventFacts.time, '6–10 PM');
  assert.equal(prompt.input.eventFacts.place, 'Burj Khalifa');
  assert.match(prompt.input.eventFacts.date, /^Tuesday 10 November( 2026)?$/);
});
