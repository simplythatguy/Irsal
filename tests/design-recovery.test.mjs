import test from 'node:test';
import assert from 'node:assert/strict';
import { blankCampaign, sampleDocument, sampleEvent } from '../lib/document.ts';
import {
  canApplyDesignResult,
  appendDesignResult,
  canRecoverInPlace,
  interruptedDesignBrief,
  recoverDesignDraft,
  recoveryBrief,
} from '../lib/design-recovery.ts';
import { eventFingerprint } from '../lib/event-content.ts';
import { campaignSchema } from '../lib/validation.ts';
import { imageDocument } from '../lib/image-design.ts';
import { addCanvas, canvasesFor, selectCanvas } from '../lib/canvases.ts';
import { canvasImageKey, commentsForCanvas } from '../lib/image-comments.ts';

test('an arriving poster preserves event facts edited after its saved source revision', () => {
  const source = {
    ...blankCampaign(),
    id: 'design-a',
    event: {
      ...blankCampaign().event,
      title: 'RC Cars & Code',
      organizer: 'Calgary RC Club',
      description: 'A workshop for 50 students.',
      website: 'https://example.test/old-event',
    },
    document: imageDocument('/api/assets/original', 'portrait'),
  };
  const current = {
    ...source,
    event: {
      ...source.event,
      title: 'RC Coding Lab',
      organizer: '',
      date: 'November 1, 2026',
      time: '4–7 PM',
      venue: 'Downtown library in Calgary',
      description: 'A hands-on workshop for 50 students, with a course challenge.',
      website: '',
    },
  };
  const result = appendDesignResult(
    current,
    source,
    (value) => ({
      ...value,
      event: source.event,
      document: imageDocument('/api/assets/result', 'portrait'),
    }),
    'result',
  );
  assert.deepEqual(result.event, current.event);
  assert.equal(canvasesFor(result).length, 2);
});

test('each successive image edit retains every previous poster through save and reopen', () => {
  let current = {
    ...blankCampaign(),
    id: 'design-a',
    canvasFormat: 'custom',
    document: imageDocument('/api/assets/original', 'custom', {
      width: 1500,
      height: 1100,
    }),
    generation: { pipeline: 'image-chat-v1', timings: { total_ms: 10 } },
  };
  const originals = [];
  for (let i = 1; i <= 6; i++) {
    const source = structuredClone(current);
    originals.push(source.document);
    current = appendDesignResult(
      current,
      source,
      (value) => ({
        ...value,
        document: imageDocument('/api/assets/result-' + i, 'custom', {
          width: 1500,
          height: 1100,
        }),
        generation: {
          pipeline: 'image-chat-v1',
          timings: { total_ms: i * 100 },
        },
      }),
      'result-' + i,
    );
    current = campaignSchema.parse(JSON.parse(JSON.stringify(current)));
    assert.equal(current.activeCanvasId, 'result-' + i);
    const canvases = canvasesFor(current);
    assert.equal(canvases.length, i + 1);
    assert.deepEqual(
      canvases.slice(0, -1).map((canvas) => canvas.document),
      originals,
    );
    assert.equal(current.generation.timings.total_ms, i * 100);
    assert.equal(
      canvases.at(-1).sourceCanvasId,
      undefined,
      'versions are independent of format text synchronization',
    );
  }
});

test('metadata changes during an edit still select its arriving poster unless the organizer has newer work', () => {
  const source = {
    ...blankCampaign(),
    id: 'design-a',
    document: imageDocument('/api/assets/original', 'portrait'),
  };
  const updated = {
    ...source,
    event: { ...source.event, title: 'RC Cars & Code' },
  };
  const comment = {
    id: 'new-comment', canvasId: 'main',
    sourceKey: canvasImageKey(canvasesFor(updated)[0]),
    point: { x: 0.4, y: 0.5 }, text: 'Next change',
  };
  for (const [current, selected] of [
    [updated, 'result'],
    [{ ...updated, composerDraft: 'A newer edit' }, 'main'],
    [{ ...updated, imageComments: [comment] }, 'main'],
    [addCanvas(updated, 'main', 'square', false, 'other'), 'other'],
  ]) {
    const result = appendDesignResult(current, source, (value) => ({
      ...value,
      event: source.event,
      document: imageDocument('/api/assets/result', 'portrait'),
    }), 'result');
    assert.equal(result.activeCanvasId, selected);
    assert.equal(result.event.title, 'RC Cars & Code');
  }
});

test('an image edit preserves newer comments, drafts, other selections and source changes', () => {
  const source = {
    ...blankCampaign(),
    id: 'design-a',
    document: imageDocument('/api/assets/original', 'portrait'),
  };
  const sourceCanvas = canvasesFor(source)[0];
  const comment = {
    id: 'new-comment',
    canvasId: 'main',
    sourceKey: canvasImageKey(sourceCanvas),
    point: { x: 0.4, y: 0.5 },
    text: 'Next change',
  };
  for (const current of [
    { ...source, imageComments: [comment] },
    { ...source, composerDraft: 'Still typing' },
    { ...source, document: imageDocument('/api/assets/newer', 'portrait') },
    addCanvas(source, 'main', 'square', false, 'other'),
  ]) {
    const before = structuredClone(canvasesFor(current));
    const result = appendDesignResult(
      current,
      source,
      (value) => ({
        ...value,
        document: imageDocument('/api/assets/result', 'portrait'),
      }),
      'result',
    );
    assert.equal(
      result.activeCanvasId ?? 'main',
      current.activeCanvasId ?? 'main',
    );
    assert.deepEqual(canvasesFor(result).slice(0, -1), before);
    assert.equal(result.composerDraft, current.composerDraft);
    assert.deepEqual(result.imageComments, current.imageComments);
    if (current.imageComments)
      assert.deepEqual(commentsForCanvas(result.imageComments, sourceCanvas), [
        comment,
      ]);
    assert.equal(
      selectCanvas(result, 'result').document.layers[0].src,
      '/api/assets/result',
    );
  }
  assert.throws(
    () =>
      appendDesignResult(
        { ...source, id: 'other' },
        source,
        (x) => x,
        'result',
      ),
    /different design/,
  );
});

test('a completed design can update its reopened conversation without overwriting edits', () => {
  const source = {
    ...blankCampaign(),
    id: 'first',
    document: sampleDocument(),
  };
  const reopened = structuredClone(source);
  reopened.name = 'Renamed while generating';
  reopened.revision = 2;
  assert.notEqual(reopened.document, source.document);
  assert.equal(canApplyDesignResult(source, reopened), true);
  assert.equal(
    canApplyDesignResult(source, { ...reopened, id: 'second' }),
    false,
  );
  assert.equal(
    canApplyDesignResult(source, { ...reopened, activeCanvasId: 'other' }),
    false,
  );
  assert.equal(
    canApplyDesignResult(source, {
      ...reopened,
      event: { ...reopened.event, date: 'September 20' },
    }),
    false,
  );
  reopened.document.layers[0].text = 'An intentional edit';
  assert.equal(canApplyDesignResult(source, reopened), false);
});

test('an interrupted first request can be restored after reload using the latest prompt', () => {
  const source = {
    ...blankCampaign(),
    brief: 'The original request',
    composerDraft: '',
    messages: [
      { id: 'first', role: 'user', text: 'The original request' },
      { id: 'error', role: 'assistant', text: 'Please try again.' },
      { id: 'retry', role: 'user', text: 'The revised request' },
    ],
  };
  const reopened = campaignSchema.parse(JSON.parse(JSON.stringify(source)));
  assert.equal(interruptedDesignBrief(reopened), 'The revised request');
  assert.equal(recoveryBrief(reopened), 'The revised request');
  assert.equal(interruptedDesignBrief(blankCampaign()), '');
  assert.equal(
    interruptedDesignBrief({ ...blankCampaign(), messages: undefined }),
    '',
  );
  assert.equal(
    interruptedDesignBrief({ ...reopened, document: sampleDocument() }),
    '',
  );
  assert.equal(
    interruptedDesignBrief({
      ...reopened,
      canvases: [{ id: 'finished', document: sampleDocument() }],
    }),
    '',
  );
  reopened.messages.push({
    id: 'failure',
    role: 'assistant',
    text: 'A visible error',
  });
  assert.equal(interruptedDesignBrief(reopened), '');
});

test('a rejected first composition survives as a saved, explicitly unfinished draft', () => {
  const source = {
    ...blankCampaign(),
    id: 'local-test',
    brief: 'The complete event brief',
  };
  const recovery = {
    kind: 'concept',
    brief: source.brief,
    feedback: 'Replace an unrelated hero',
    reviewed: [],
    reflow: true,
  };
  const recovered = recoverDesignDraft(
    source,
    { event: sampleEvent, document: sampleDocument(), reflow: true },
    recovery,
  );
  assert.equal(canRecoverInPlace(source, source), true);
  assert.equal(recovered.settled, false);
  assert.equal(recovered.composerDraft, '');
  assert.equal(recovered.brief, source.brief);
  assert.ok(recovered.document.layers.length);
  assert.match(recovered.messages.at(-1).text, /needs more work/);
  assert.deepEqual(
    campaignSchema.parse(JSON.parse(JSON.stringify(recovered))).generation
      .recovery,
    recovery,
  );
});

test('an unfinished result names current event placeholders and preserves chosen names', () => {
  const recovery = {
    kind: 'concept',
    brief: 'Event brief',
    feedback: '',
    reviewed: [],
    reflow: false,
  };
  for (const name of [
    'Untitled event',
    'Untitled design',
    'New design',
    'My event',
  ]) {
    const recovered = recoverDesignDraft(
      blankCampaign(name),
      { event: sampleEvent, document: sampleDocument(), reflow: false },
      recovery,
    );
    assert.equal(recovered.name, name === 'My event' ? name : 'The Long Table');
  }
});

test('failed size work retains the reviewed master without claiming every size is ready', () => {
  const source = blankCampaign();
  const recovery = {
    kind: 'completion',
    brief: 'Event brief',
    feedback: 'Story review failed',
    reviewed: ['portrait'],
    reflow: false,
  };
  const recovered = recoverDesignDraft(
    source,
    { event: sampleEvent, document: sampleDocument(), reflow: false },
    recovery,
  );
  assert.match(
    recovered.messages.at(-1).text,
    /other sizes still need finishing/,
  );
  assert.deepEqual(recovered.generation.recovery.reviewed, ['portrait']);
  assert.equal(canRecoverInPlace(recovered, structuredClone(recovered)), true);
});

test('recovery cannot replace an approved poster, another design, or newer facts and edits', () => {
  const source = { ...blankCampaign(), id: 'first' };
  assert.equal(canRecoverInPlace(source, { ...source, id: 'second' }), false);
  assert.equal(
    canRecoverInPlace(source, { ...source, activeCanvasId: 'other' }),
    false,
  );
  assert.equal(
    canRecoverInPlace(source, { ...source, document: sampleDocument() }),
    false,
  );
  assert.equal(
    canRecoverInPlace(source, {
      ...source,
      event: { ...source.event, date: 'September 20' },
    }),
    false,
  );
  const approved = { ...source, document: sampleDocument() };
  assert.equal(canRecoverInPlace(approved, approved), false);
});

test('retry uses the unchanged original request, or current text facts after an event edit', () => {
  const source = {
    ...blankCampaign(),
    brief: 'Original event on September 14',
  };
  const draft = recoverDesignDraft(
    source,
    {
      event: { ...sampleEvent, date: 'September 14' },
      document: sampleDocument(),
      reflow: true,
    },
    {
      kind: 'concept',
      brief: source.brief,
      feedback: 'Concept',
      reviewed: [],
      reflow: true,
    },
  );
  draft.generation.recovery.eventBasis = eventFingerprint(draft);
  assert.equal(recoveryBrief(draft), source.brief);
  draft.event.date = 'September 20';
  const revised = recoveryBrief(draft);
  assert.match(revised, /September 20/);
  assert.doesNotMatch(
    revised,
    /September 14|artDirection|fontSize|\/api\/assets/,
  );
});
