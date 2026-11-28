import test from 'node:test';
import assert from 'node:assert/strict';
import { StudioAgentSession } from '../lib/studio-agent-client.ts';
import { StudioVoiceConnection } from '../lib/studio-agent-voice.ts';
import { blankCampaign } from '../lib/document.ts';
import { canvasesFor, eventPosterCanvas } from '../lib/canvases.ts';
import { validateStudioCommand } from '../lib/studio-tools-server.ts';
import { campaignSchema } from '../lib/validation.ts';
import { posterConversationFor } from '../lib/poster-conversation.ts';
import {
  deferred,
  tick,
  studioFixture,
  posterEvent,
  attachment,
  laterAttachment,
  eventId,
  messageId,
  operationId,
} from './fixtures/studio-generation-harness.mjs';

const brandKit = {
  primaryColor: '#FF4500',
  secondaryColors: [],
  logo: attachment,
  logoVariants: [laterAttachment],
  sponsorLogos: [],
};

test('a first poster remains in its event when the assistant saved event details while it generated', async () => {
  const source = {
    ...posterEvent(),
    document: blankCampaign().document,
    imageComments: [],
    composerDraft: '',
  };
  const latest = {
    ...source,
    name: 'RC Cars & Code',
    event: { ...source.event, title: 'RC Cars & Code', venue: 'Downtown library' },
    messages: [...source.messages, { id: 'later-reply', role: 'assistant', text: 'The event details are saved.' }],
  };
  const f = studioFixture(latest);
  const document = posterEvent().document;
  await f.storeDesignResult(source, {
    event: source.event, document, message: 'Your design is ready.', reflow: false,
  }, (current) => ({
    ...current,
    event: source.event,
    document,
    generation: { pipeline: 'image-chat-v1', timings: {}, jobId: operationId },
  }));
  assert.equal(f.current().id, source.id);
  assert.equal(f.current().name, 'RC Cars & Code');
  assert.equal(f.current().event.title, 'RC Cars & Code');
  assert.equal(f.current().event.venue, 'Downtown library');
  assert.equal(f.current().document.layers[0].src, document.layers[0].src);
  assert.equal(f.current().messages.at(-1).id, 'later-reply');
  assert.equal(f.saved.length, 1);
  assert.equal(f.saved[0].generation.jobId, operationId);
});

test('assistant poster failures return once to Chat while preserving their retry inputs', async () => {
  const f = studioFixture();
  const before = f.current().messages.length;
  f.scope.pipeline.generateDesign = async () => {
    throw Error('Some details are invalid. Check text lengths and element settings.');
  };
  const result = await f.executeStudioCommand({
    eventId, operationId, userMessageId: messageId, tool: 'generate_poster',
    args: { mode: 'edit', sourceCanvasId: 'main', instruction: 'Apply my comments.' },
  }, { signal: new AbortController().signal, confirmed: false });
  assert.equal(result.status, 'failed');
  assert.equal(result.summary, 'Some details are invalid. Check text lengths and element settings.');
  assert.equal(f.current().messages.length, before,
    'the assistant continuation owns the single Chat error reply');
  assert.equal(f.current().composerDraft, 'Apply my comments.');
  assert.deepEqual(f.current().imageComments, posterEvent().imageComments);
});

test('ordinary edits retain previously selected branding without asking for another logo variant', async () => {
  const event = {
    ...posterEvent(),
    brandSelection: {
      colors: true,
      icon: false,
      logo: true,
      sponsorLogos: false,
      logoVariantUrl: attachment.url,
      logoTreatment: 'original',
    },
  };
  const f = studioFixture(event);
  f.scope.activeGroup.brandKit = brandKit;
  f.scope.api = async () => ({
    status: 'checked',
    available: ['colors', 'logo'],
    logoOptions: [attachment, laterAttachment],
    selection: event.brandSelection,
    questions: [],
  });
  const questions = [];
  f.scope.setBrandReview = (value) => {
    if (value) questions.push(value);
  };
  await f.reviewBrandAndGenerate('Make the title larger.', f.execution());
  assert.equal(questions.length, 0);
  assert.equal(f.submissions.length, 1);
  assert.deepEqual(
    f.submissions[0].campaign.brandSelection,
    event.brandSelection,
  );
});

test('a new Chat retry after a failed first poster pins the new request and retains earlier discussion and newer drafts', async () => {
  const event = {
    ...posterEvent(),
    document: blankCampaign().document,
    imageComments: [],
    composerDraft: 'Generate now.',
    messages: [
      {
        id: 'subject',
        role: 'user',
        text: 'Print NIGHT MARKET, Friday, 23 October. Use blue.',
      },
      {
        id: 'correction',
        role: 'user',
        text: 'Change blue to deep red. No sponsors.',
      },
      {
        id: messageId,
        role: 'user',
        text: 'Generate now.',
        attachments: [attachment],
      },
    ],
  };
  const first = studioFixture(event);
  first.scope.pipeline.generateDesign = async () => {
    throw new Error('Offline fixture failure');
  };
  await first.generate('Generate now.', false, first.execution());
  const reopened = campaignSchema.parse(
    JSON.parse(JSON.stringify(first.current())),
  );
  reopened.messages.push({
    id: 'later-user',
    role: 'user',
    text: 'Unrelated later discussion',
  });
  reopened.attachments = [attachment, laterAttachment];
  reopened.composerDraft = 'A newer unsent request';
  const retryMessageId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const retryOperationId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  const retryText =
    'Try generating that poster again, keeping the deep red and exact wording. Use this attached logo.';
  reopened.messages.push({
    id: retryMessageId,
    role: 'user',
    text: retryText,
    attachments: [attachment],
  });
  const retry = studioFixture(reopened);
  const result = await retry.executeStudioCommand(
    {
      eventId,
      operationId: retryOperationId,
      userMessageId: retryMessageId,
      tool: 'generate_poster',
      args: {
        mode: 'new',
        sourceCanvasId: null,
        instruction: retryText,
        format: null,
      },
    },
    { signal: new AbortController().signal, confirmed: false },
  );
  assert.equal(result.status, 'accepted');
  assert.equal(retry.submissions.length, 1);
  assert.equal(
    retry.submissions[0].options.userMessageId,
    retryMessageId,
    'an explicit retry is authorized by its new Chat message',
  );
  assert.equal(retry.submissions[0].options.requestId, retryOperationId);
  assert.notEqual(retry.submissions[0].options.requestId, operationId);
  await tick();
  assert.deepEqual(
    retry.scope.settled,
    [[retryOperationId, 'completed']],
    'the accepted Chat row settles once its poster arrives',
  );
  assert.equal(retry.submissions[0].text, retryText);
  const context = posterConversationFor(
    retry.submissions[0].campaign,
    retryMessageId,
  );
  assert.ok(
    context.messages.some((message) => message.text === event.messages[0].text),
  );
  assert.ok(
    context.messages.some((message) => message.text === event.messages[1].text),
  );
  assert.ok(
    context.messages.some((message) => message.text === 'Generate now.'),
  );
  assert.deepEqual(retry.submissions[0].campaign.attachments, [attachment]);
  assert.deepEqual(retry.current().attachments, [laterAttachment]);
  assert.equal(retry.current().composerDraft, 'A newer unsent request');
});

test('a direct native generation pins the user message it saves instead of unrelated earlier history', async () => {
  const f = studioFixture({
    ...posterEvent(),
    document: blankCampaign().document,
    imageComments: [],
    composerDraft: 'Generate now.',
  });
  await f.generate('Generate now.');
  assert.equal(f.submissions.length, 1);
  const savedUser = f.saved[0].messages.at(-1);
  assert.equal(savedUser.role, 'user');
  assert.equal(savedUser.text, 'Generate now.');
  assert.notEqual(savedUser.id, messageId);
  assert.equal(f.submissions[0].options.userMessageId, savedUser.id);
});

for (const action of ['Stop', 'Event switch']) {
  test(`${action} while the native source save is pending preserves retry inputs and never submits`, async () => {
    const before = posterEvent();
    const f = studioFixture(before),
      controller = new AbortController();
    const gate = deferred();
    f.scope.saveGate = gate;
    const work = f.generate(
      before.composerDraft,
      false,
      f.execution(controller),
    );
    assert.deepEqual(f.current().imageComments, before.imageComments);
    assert.equal(f.current().composerDraft, before.composerDraft);
    controller.abort();
    const other = {
      ...posterEvent(),
      id: '22222222-2222-4222-8222-222222222222',
      composerDraft: 'Another Event draft',
    };
    if (action === 'Event switch') f.switchEvent(other);
    gate.resolve();
    await work;
    assert.equal(f.submissions.length, 0);
    assert.equal(f.results.at(-1).status, 'cancelled');
    assert.deepEqual(f.saved[0].imageComments, before.imageComments);
    assert.equal(f.saved[0].composerDraft, before.composerDraft);
    assert.equal(
      f.current().composerDraft,
      action === 'Stop' ? before.composerDraft : other.composerDraft,
    );
    assert.deepEqual(f.errors, []);
  });
}

test('Stop during source save retains newer draft, edited region and newly queued comments', async () => {
  const f = studioFixture(),
    controller = new AbortController(),
    gate = deferred();
  f.scope.saveGate = gate;
  const work = f.generate('Apply my comments.', false, f.execution(controller));
  f.scope.change((value) => ({
    ...value,
    composerDraft: 'A newer request',
    imageComments: [
      {
        ...value.imageComments[0],
        text: 'New wording',
        point: { x: 0.8, y: 0.9 },
      },
      { ...value.imageComments[0], id: 'new-comment', text: 'Keep the logo' },
    ],
  }));
  const newer = structuredClone(f.current());
  controller.abort();
  gate.resolve();
  await work;
  assert.equal(f.submissions.length, 0);
  assert.equal(f.current().composerDraft, newer.composerDraft);
  assert.deepEqual(f.current().imageComments, newer.imageComments);
});

for (const format of [false, true]) {
  test(`${format ? 'format' : 'design'} import cannot submit or mutate another Event after cancellation`, async () => {
    const f = studioFixture(),
      gate = deferred(),
      started = deferred();
    f.scope.importGate = gate;
    f.scope.importStarted = started;
    const work = format
      ? f.generateFormat('square', 'main')
      : f.generate('Apply my comments.');
    await started.promise;
    const other = {
      ...posterEvent(),
      id: '22222222-2222-4222-8222-222222222222',
    };
    f.switchEvent(other);
    gate.resolve();
    await work;
    assert.deepEqual(f.current(), other);
    assert.equal(f.submissions.length, 0);
    assert.deepEqual(f.errors, []);
  });
}

test('format Stop during save prevents adaptation and propagates cancellation before preparation', async () => {
  const f = studioFixture(),
    controller = new AbortController(),
    gate = deferred(),
    started = deferred();
  f.scope.saveGate = gate;
  f.scope.saveStarted = started;
  const before = structuredClone(f.current().imageComments);
  const work = f.generateFormat(
    'square',
    'main',
    undefined,
    undefined,
    undefined,
    f.execution(controller),
  );
  await started.promise;
  controller.abort();
  gate.resolve();
  await work;
  assert.equal(f.submissions.length, 0);
  assert.deepEqual(f.current().imageComments, before);
  assert.equal(f.current().composerDraft, 'Apply my comments.');
  assert.equal(f.results.at(-1).status, 'cancelled');
});

test('acceptance consumes only captured comments and references, leaving newer work queued', async () => {
  const f = studioFixture(),
    controller = new AbortController(),
    ready = deferred(),
    accepted = deferred(),
    finished = deferred();
  f.scope.pipeline.generateDesign = async (
    _campaign,
    _text,
    _new,
    _progress,
    _master,
    _retry,
    options,
  ) => {
    ready.resolve(options);
    await accepted.promise;
    options.onAccepted({
      id: operationId,
      status: 'queued',
      designId: eventId,
    });
    controller.abort();
    await finished.promise;
    return { job: { id: operationId } };
  };
  const work = f.generate('Apply my comments.', false, f.execution(controller));
  const options = await ready.promise;
  assert.equal(options.signal, controller.signal);
  assert.equal(options.userMessageId, messageId);
  f.scope.change((value) => ({
    ...value,
    composerDraft: 'New input',
    attachments: [...value.attachments, laterAttachment],
    imageComments: [
      ...value.imageComments,
      { ...value.imageComments[0], id: 'new-comment', text: 'Next change' },
    ],
  }));
  accepted.resolve();
  await tick();
  assert.deepEqual(f.current().attachments, [laterAttachment]);
  assert.equal(f.current().imageComments.length, 1);
  assert.equal(f.current().imageComments[0].id, 'new-comment');
  assert.equal(f.current().composerDraft, 'New input');
  assert.equal(f.accepted.length, 1);
  finished.resolve();
  await work;
  assert.equal(
    f.results[0].id,
    operationId,
    'accepted job is still reconciled after Stop',
  );
  assert.ok(!f.results.some((result) => result.status === 'cancelled'));
});

test('consumption preserves a modified comment with the same ID and another canvas draft', () => {
  const f = studioFixture(),
    before = posterEvent();
  const value = {
    ...before,
    activeCanvasId: 'other',
    imageComments: [{ ...before.imageComments[0], text: 'Edited after Send' }],
  };
  const after = f.consumeGenerationInputs(
    value,
    'main',
    before.imageComments,
    [attachment.url],
    before.composerDraft,
  );
  assert.deepEqual(after.imageComments, value.imageComments);
  assert.equal(after.composerDraft, before.composerDraft);
});

test('recovered completion consumes the accepted inputs before result selection and keeps later references', async () => {
  const event = posterEvent(),
    f = studioFixture(event);
  f.scope.change((value) => ({
    ...value,
    attachments: [...value.attachments, laterAttachment],
  }));
  const consume = (value) =>
    f.consumeGenerationInputs(
      value,
      'main',
      event.imageComments,
      [attachment.url],
      event.composerDraft,
    );
  const result = {
    event: event.event,
    document: structuredClone(event.document),
  };
  await f.storeDesignResult(
    event,
    result,
    (value) => ({
      ...value,
      document: result.document,
      generation: { pipeline: 'image-chat-v1', timings: {} },
    }),
    'recovered-result',
    consume,
  );
  assert.equal(f.current().activeCanvasId, 'recovered-result');
  assert.deepEqual(f.current().imageComments, []);
  assert.equal(f.current().composerDraft, '');
  assert.deepEqual(f.current().attachments, [laterAttachment]);
});

test('filling an earlier empty canvas records durable completion time for the Overview preview', async () => {
  const poster = posterEvent();
  const original = {
    ...poster,
    document: blankCampaign().document,
    generation: undefined,
    composerDraft: '',
    imageComments: [],
    attachments: [],
    activeCanvasId: 'main',
    canvases: [
      {
        id: 'main',
        name: 'Reserved earlier',
        format: 'portrait',
        document: blankCampaign().document,
      },
      {
        id: 'later',
        name: 'Generated earlier',
        format: 'portrait',
        document: poster.document,
        generation: {
          pipeline: 'image-chat-v1',
          timings: {},
          completedAt: '2026-10-13T12:00:00.000Z',
        },
      },
    ],
  };
  const f = studioFixture(original);
  const result = {
    event: poster.event,
    document: poster.document,
    job: {
      id: operationId,
      createdAt: '2026-10-13T13:00:00.000Z',
      totalMs: 1250,
    },
  };
  await f.storeDesignResult(original, result, (value) => ({
    ...value,
    document: result.document,
    generation: { pipeline: 'image-chat-v1', timings: {}, jobId: operationId },
  }));
  const saved = campaignSchema.parse(f.current());
  assert.equal(saved.generation.completedAt, '2026-10-13T13:00:01.250Z');
  assert.equal(eventPosterCanvas(saved).id, 'main');
  assert.deepEqual(
    saved.canvases.map((canvas) => canvas.id),
    ['main', 'later'],
  );
  assert.equal(saved.activeCanvasId, 'main');
});

test('completion after an Event switch updates only the original Event and preserves its newer work', async () => {
  const original = posterEvent(),
    f = studioFixture(original);
  const other = {
    ...posterEvent(),
    id: '22222222-2222-4222-8222-222222222222',
    composerDraft: 'Other Event input',
  };
  f.switchEvent(other);
  const latest = {
    ...original,
    composerDraft: 'New original Event input',
    attachments: [attachment, laterAttachment],
    imageComments: [
      ...original.imageComments,
      {
        ...original.imageComments[0],
        id: 'later-comment',
        text: 'Keep this later change',
      },
    ],
  };
  let saved;
  f.scope.api = async (url, init) => {
    assert.equal(url, '/api/designs/' + original.id);
    if (init?.method === 'PUT') {
      saved = JSON.parse(init.body);
      return saved;
    }
    return latest;
  };
  const consume = (value) =>
    f.consumeGenerationInputs(
      value,
      'main',
      original.imageComments,
      [attachment.url],
      original.composerDraft,
    );
  const result = { event: original.event, document: original.document };
  await f.storeDesignResult(
    original,
    result,
    (value) => ({
      ...value,
      document: result.document,
      generation: { pipeline: 'image-chat-v1', timings: {} },
    }),
    'recovered-result',
    consume,
  );
  assert.deepEqual(f.current(), other);
  assert.equal(saved.composerDraft, latest.composerDraft);
  assert.equal(saved.activeCanvasId, 'main');
  assert.deepEqual(saved.attachments, [laterAttachment]);
  assert.deepEqual(
    saved.imageComments.map((comment) => comment.id),
    ['later-comment'],
  );
});

test('format acceptance clears only the submitted draft and retains queued comments and attachments', async () => {
  const f = studioFixture();
  f.scope.pipeline.adaptDesign = async (
    _input,
    _format,
    _progress,
    _preview,
    _size,
    job,
  ) => {
    assert.equal(f.current().composerDraft, 'Apply my comments.');
    job.onAccepted({ id: operationId, designId: eventId, status: 'queued' });
    return { job: { id: operationId } };
  };
  await f.generateFormat(
    'square',
    'main',
    undefined,
    undefined,
    undefined,
    f.execution(),
  );
  assert.equal(f.current().composerDraft, '');
  assert.deepEqual(f.current().imageComments, posterEvent().imageComments);
  assert.deepEqual(f.current().attachments, [attachment]);
});

test('a failed native request keeps inputs after the assistant explanation for another retry', async () => {
  const f = studioFixture();
  f.scope.pipeline.generateDesign = async () => {
    throw new Error('Fixture provider error');
  };
  f.scope.agent.send = async (text, options) => {
    await f.scope.agentOptions.appendMessages([
      {
        id: options.messageId,
        role: 'user',
        text,
        attachments: options.attachments,
      },
    ]);
    const result = await f.executeStudioCommand(
      {
        eventId,
        operationId,
        userMessageId: options.messageId,
        tool: 'generate_poster',
        args: { mode: 'edit', sourceCanvasId: 'main', instruction: text },
      },
      { signal: new AbortController().signal, confirmed: false },
    );
    assert.equal(result.status, 'failed');
    return 'Your request could not finish.';
  };
  await f.sendAgentMessage();
  assert.equal(f.current().composerDraft, 'Apply my comments.');
  assert.deepEqual(f.current().imageComments, posterEvent().imageComments);
  assert.deepEqual(f.current().attachments, [attachment]);
});

for (const hasPoster of [false, true]) {
  test(`an independent new idea starts once with ${hasPoster ? 'existing' : 'no existing'} artwork and no source question`, async () => {
    const event = posterEvent();
    if (!hasPoster) event.document = blankCampaign().document;
    const text = 'No, just think of a whole new idea and make it';
    event.messages[0].text = text;
    const original = structuredClone(event.document);
    const f = studioFixture(event);
    const command = {
      eventId,
      operationId,
      userMessageId: messageId,
      tool: 'generate_poster',
      args: {
        mode: 'new_idea',
        sourceCanvasId: null,
        instruction: text,
        format: null,
      },
    };
    const context = { signal: new AbortController().signal, confirmed: false };
    assert.equal(
      (await f.executeStudioCommand(command, context)).status,
      'accepted',
    );
    assert.equal(
      (await f.executeStudioCommand(command, context)).status,
      'accepted',
    );
    assert.equal(f.submissions.length, 1);
    assert.equal(f.submissions[0].text, text);
    assert.equal(f.submissions[0].options.newIdea, true);
    assert.deepEqual(f.submissions[0].campaign.document, original);
    assert.equal(Boolean(f.submissions[0].options.resultCanvasId), hasPoster);
  });
}

test('a new poster from a blank retry target still resets the visual history of existing event posters', async () => {
  const event = posterEvent();
  const original = canvasesFor(event)[0];
  const empty = {
    ...structuredClone(original),
    id: 'blank-retry',
    document: blankCampaign().document,
  };
  event.canvases = [original, empty];
  event.activeCanvasId = empty.id;
  event.document = empty.document;
  event.imageComments = [];
  const f = studioFixture(event);
  const result = await f.executeStudioCommand(
    {
      eventId,
      operationId,
      userMessageId: messageId,
      tool: 'generate_poster',
      args: {
        mode: 'new',
        sourceCanvasId: null,
        instruction: event.messages[0].text,
        format: null,
      },
    },
    { signal: new AbortController().signal, confirmed: false },
  );
  assert.equal(result.status, 'accepted');
  assert.equal(f.submissions.length, 1);
  assert.equal(f.submissions[0].options.newIdea, true);
  assert.equal(f.submissions[0].campaign.activeCanvasId, empty.id);
  assert.deepEqual(
    canvasesFor(f.current()).find((poster) => poster.id === original.id)
      .document,
    original.document,
  );
});

for (const emptySelected of [false, true]) {
  test(`a new idea at the 12-poster limit ${emptySelected ? 'fills the selected empty poster' : 'cannot create a thirteenth poster'}`, async () => {
    const event = posterEvent();
    const source = canvasesFor(event)[0];
    event.canvases = Array.from({ length: 12 }, (_, index) => ({
      ...structuredClone(source),
      id: `poster-${index}`,
      document:
        index === 11
          ? blankCampaign().document
          : structuredClone(source.document),
    }));
    event.activeCanvasId = emptySelected ? 'poster-11' : 'poster-0';
    event.document = event.canvases[emptySelected ? 11 : 0].document;
    const f = studioFixture(event);
    const command = {
      eventId,
      operationId,
      userMessageId: messageId,
      tool: 'generate_poster',
      args: {
        mode: 'new_idea',
        sourceCanvasId: null,
        instruction: 'Make a whole new idea',
        format: null,
      },
    };
    if (emptySelected)
      assert.doesNotThrow(() => validateStudioCommand(command, event));
    else
      assert.throws(() => validateStudioCommand(command, event), /12 posters/);
    const result = await f.executeStudioCommand(command, {
      signal: new AbortController().signal,
      confirmed: false,
    });
    assert.equal(result.status, emptySelected ? 'accepted' : 'unavailable');
    assert.equal(f.submissions.length, emptySelected ? 1 : 0);
    assert.equal(canvasesFor(f.current()).length, 12);
    if (emptySelected)
      assert.equal(f.submissions[0].options.resultCanvasId, undefined);
  });
}

test('assistant generation uses saved user references without replacing later live attachments or input', async () => {
  const event = posterEvent();
  event.attachments = [attachment, laterAttachment];
  event.composerDraft = 'New text entered during the assistant turn';
  const f = studioFixture(event),
    controller = new AbortController();
  const result = await f.executeStudioCommand(
    {
      eventId,
      operationId,
      userMessageId: messageId,
      tool: 'generate_poster',
      args: {
        mode: 'edit',
        sourceCanvasId: 'main',
        instruction: event.messages[0].text,
      },
    },
    { signal: controller.signal, confirmed: false },
  );
  assert.equal(result.status, 'accepted');
  assert.equal(f.submissions.length, 1);
  assert.deepEqual(f.submissions[0].campaign.attachments, [attachment]);
  assert.equal(f.submissions[0].text, event.messages[0].text);
  assert.deepEqual(f.current().attachments, [laterAttachment]);
  assert.equal(f.current().composerDraft, event.composerDraft);
});

test('spoken delegation passes through shared dispatch with its ordered tray attachments', async () => {
  const event = posterEvent();
  event.attachments = [laterAttachment, attachment];
  event.composerDraft = '';
  const f = studioFixture(event),
    sent = [],
    appends = [],
    channel = {
      readyState: 'open',
      send: (raw) => appends.push(JSON.parse(raw)),
      close: () => {},
    };
  f.scope.agent.send = async (text, options) => {
    sent.push({ text, options });
    await f.scope.agentOptions.appendMessages([
      {
        id: options.messageId,
        role: 'user',
        text,
        source: options.source,
        attachments: options.attachments,
      },
    ]);
    f.scope.change((value) => ({
      ...value,
      attachments: [
        ...value.attachments,
        {
          name: 'Next',
          url: '/api/assets/33333333-3333-4333-8333-333333333333',
        },
      ],
    }));
    return 'Ready';
  };
  // Tray understanding stays offline: no provider, network or native dispatch.
  f.scope.voiceOptions.agent.describeImages = async () => 'Tray facts.';
  f.scope.voiceOptions.agent.recordMessages = async () => {};
  const track = { stop: () => {}, enabled: true };
  const voice = new StudioVoiceConnection(
    eventId,
    f.scope.voiceOptions.agent,
    () => {},
    {
      getSession: f.scope.voiceOptions.getSession,
      isEligible: f.scope.voiceOptions.isEligible,
      request: async (url) =>
        url === '/api/voice/session'
          ? Response.json({ sdp: 'mock-answer-sdp', model: 'gpt-live-1' })
          : new Response('mock-sdp'),
      getUserMedia: async () => ({
        getTracks: () => [track],
        getAudioTracks: () => [track],
      }),
      // Offline promise-based peer mock. The DOM type also contains deprecated callback overloads.
      peer: () => ({
        addTrack: () => {},
        createDataChannel: () => channel,
        // oxlint-disable-next-line typescript/no-deprecated -- Implements only the promise overload.
        createOffer: async () => ({ type: 'offer', sdp: 'mock' }),
        // oxlint-disable-next-line typescript/no-deprecated -- Implements only the promise overload.
        setLocalDescription: async () => {},
        // oxlint-disable-next-line typescript/no-deprecated -- Implements only the promise overload.
        setRemoteDescription: async () => {},
        close: () => {},
      }),
      audio: () => ({ play: async () => {}, pause: () => {} }),
    },
  );
  await voice.start();
  channel.onopen();
  channel.onmessage({ data: JSON.stringify({ type: 'session.started' }) });
  await tick();
  // Images are staged while talking; understanding never dispatches natively.
  assert.equal(await voice.sendImages([laterAttachment, attachment]), true);
  assert.equal(sent.length, 0);
  channel.onmessage({
    data: JSON.stringify({
      type: 'session.input_transcript.delta',
      event_id: crypto.randomUUID(),
      delta: 'Use the attached logo to make the poster.',
      start_ms: 0,
      end_ms: 800,
    }),
  });
  channel.onmessage({
    data: JSON.stringify({
      type: 'session.delegation.created',
      offset_ms: 800,
      delegation: { id: crypto.randomUUID(), target: 'client' },
    }),
  });
  // The acknowledgement speaks immediately; settlement waits for the complete
  // transcript before the shared dispatcher runs once.
  assert.ok(
    appends.some(
      (event) =>
        event.type === 'session.commentary.append' &&
        event.content === 'Got it — working on that now.',
    ),
  );
  await new Promise((resolve) => setTimeout(resolve, 1800));
  await tick();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].text, 'Use the attached logo to make the poster.');
  assert.equal(sent[0].options.source, 'voice');
  assert.deepEqual(sent[0].options.attachments, [laterAttachment, attachment]);
  assert.deepEqual(
    f.current().messages.at(-1).attachments,
    sent[0].options.attachments,
  );
  assert.ok(
    appends.some(
      (event) =>
        event.type === 'session.commentary.append' && event.content === 'Ready',
    ),
    'Delegation result returns as speakable commentary',
  );
  assert.ok(
    appends.every((event) => !('tools' in event)),
    'Live appends never carry executable tools',
  );
  voice.close();
});

test('pending-upload utterance is kept for retry without a partial user message or assistant request', async () => {
  const event = posterEvent();
  event.composerDraft = '';
  const f = studioFixture(event);
  let sent = 0;
  f.scope.agent.send = async () => {
    sent++;
    return 'Unexpected';
  };
  f.scope.uploadingSession.current = 1;
  assert.equal(
    await f.scope.voiceOptions.agent.send('Use my new logo.', {
      source: 'voice',
    }),
    null,
  );
  assert.equal(sent, 0);
  assert.equal(f.current().composerDraft, 'Use my new logo.');
  assert.deepEqual(f.current().attachments, [attachment]);
  assert.equal(f.current().messages.length, event.messages.length);
  f.scope.change((value) => ({
    ...value,
    composerDraft: 'Already typing something newer',
  }));
  await f.dispatchAgentMessage('Another spoken request', { source: 'voice' });
  assert.equal(f.current().composerDraft, 'Already typing something newer');
});

test('shared text dispatch retains exact user text, saves draft UUID, and keeps newer Event input on Stop', async () => {
  const event = posterEvent();
  event.id = 'draft';
  event.revision = 0;
  event.messages = [];
  event.composerDraft = '  Use this exact text\nWith its line break.  ';
  const f = studioFixture(event),
    requests = [];
  const session = new StudioAgentSession(
    { eventId: 'draft', ...f.scope.agentOptions },
    () => {},
    async (_url, init) => {
      requests.push(JSON.parse(init.body));
      return Response.json({
        status: 'completed',
        text: 'Saved.',
        canvasIds: [],
        backgroundWork: false,
      });
    },
  );
  f.scope.agent.send = (text, options) => session.send(text, options);
  await f.sendAgentMessage();
  assert.equal(requests[0].eventId, eventId);
  assert.equal(f.current().messages[0].text, event.composerDraft);
  assert.deepEqual(f.current().messages[0].attachments, [attachment]);
  assert.equal(f.current().composerDraft, '');
  const gate = deferred();
  f.scope.agent.send = () => gate.promise;
  const stopped = f.dispatchAgentMessage('Unfinished');
  const other = {
    ...posterEvent(),
    id: '22222222-2222-4222-8222-222222222222',
  };
  f.switchEvent(other);
  gate.resolve(null);
  await stopped;
  assert.deepEqual(f.current(), other);
});

test('a Create sentence marks only its own start request as the first Create turn', async () => {
  const event = posterEvent();
  event.messages = [];
  const f = studioFixture(event),
    requests = [];
  const session = new StudioAgentSession(
    { eventId: event.id, ...f.scope.agentOptions },
    () => {},
    async (_url, init) => {
      requests.push(JSON.parse(init.body));
      return Response.json({
        status: 'completed',
        text: 'Filled.',
        canvasIds: [],
        backgroundWork: false,
      });
    },
  );
  f.scope.agent.send = (text, options) => session.send(text, options);
  f.scope.createSend.current = true;
  await f.dispatchAgentMessage('Rooftop Jazz Night on Saturday at Skyline Terrace.');
  await f.dispatchAgentMessage('Add a coat check.');
  assert.deepEqual(
    requests.filter((request) => request.kind === 'start').map((request) => request.create),
    [true, undefined],
  );
});

test('asking for a couple of posters submits two fresh requests against one saved revision and stores each', async () => {
  const f = studioFixture();
  const before = canvasesFor(f.current()).map((canvas) => canvas.id);
  let saves = 0;
  const save = f.scope.save;
  f.scope.save = async () => {
    saves++;
    return save();
  };
  const result = await f.executeStudioCommand(
    {
      eventId,
      operationId,
      userMessageId: messageId,
      tool: 'generate_poster',
      args: { mode: 'new_idea', sourceCanvasId: null, instruction: 'generate a couple for me to choose from', choices: 2 },
    },
    { signal: new AbortController().signal, confirmed: false },
  );
  assert.equal(result.status, 'accepted');
  assert.equal(f.submissions.length, 2, 'one image request per poster');
  const [first, second] = f.submissions.map((submission) => submission.options);
  assert.equal(first.requestId, operationId);
  assert.notEqual(second.requestId, first.requestId);
  assert.notEqual(second.resultCanvasId, first.resultCanvasId);
  assert.deepEqual([first.choice, second.choice], [0, 1]);
  assert.ok(first.newIdea && second.newIdea, 'both are fresh concepts');
  assert.equal(
    f.submissions[0].campaign.revision,
    f.submissions[1].campaign.revision,
    'both are submitted against the same saved revision',
  );
  const choice = f.current().posterChoice;
  assert.deepEqual(choice.canvasIds, [first.resultCanvasId, second.resultCanvasId]);
  assert.ok(f.current().messages.some((message) => message.id === choice.id && message.posterChoice));
  for (let attempt = 0; attempt < 20 && f.results.length < 2; attempt++) await tick();
  assert.equal(f.results.length, 2, 'each finished job is stored');
  assert.deepEqual(canvasesFor(f.current()).map((canvas) => canvas.id), before, 'nothing is added before a job completes');
  assert.ok(saves >= 1);
});

test('choices that do not fit under the 12-poster limit are refused before any request', async () => {
  const event = posterEvent();
  const posters = Array.from({ length: 11 }, (_, index) => ({ ...canvasesFor(event)[0], id: 'p' + index }));
  const f = studioFixture({ ...event, canvases: posters, activeCanvasId: 'p0' });
  const result = await f.executeStudioCommand(
    {
      eventId,
      operationId,
      userMessageId: messageId,
      tool: 'generate_poster',
      args: { mode: 'new_idea', sourceCanvasId: null, instruction: 'show me three options', choices: 3 },
    },
    { signal: new AbortController().signal, confirmed: false },
  );
  assert.equal(result.status, 'unavailable');
  assert.match(result.summary, /room for 1 more poster/);
  assert.equal(f.submissions.length, 0);
});
