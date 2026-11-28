import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { state } from './fixtures/image-design-transport.mjs';
registerHooks({
  resolve(specifier, context, next) {
    const normalized = specifier.startsWith('@/')
      ? new URL('../' + specifier.slice(2), import.meta.url)
      : specifier.startsWith('.')
        ? new URL(specifier, context.parentURL)
        : null;
    if (normalized) {
      if (!extname(normalized.pathname)) normalized.pathname += '.ts';
      if (
        [
          'auth',
          'owned-assets',
          'server',
          'design-assets',
          'copy-provider',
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
const { POST } = await import('../app/api/generate/route.ts');
const { blankCampaign } = await import('../lib/document.ts');
const { imageDocument } = await import('../lib/image-design.ts');
const { canvasImageKey } = await import('../lib/image-comments.ts');
const { OpenAIStructuredError } = await import('../lib/openai-structured.ts');
const { posterOriginalityPlan } = await import('../lib/poster-originality.ts');
const sourceUrl = '/api/assets/aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const annotatedUrl = '/api/assets/bbbbbbbb-bbbb-4bbb-abbb-bbbbbbbbbbbb';
const cropUrl = '/api/assets/cccccccc-cccc-4ccc-accc-cccccccccccc';
const iconUrl = '/api/assets/dddddddd-dddd-4ddd-addd-dddddddddddd';
const current = {
  ...blankCampaign(),
  id: '11111111-1111-4111-a111-111111111111',
  canvasFormat: 'portrait',
  activeCanvasId: 'main',
  document: imageDocument(sourceUrl, 'portrait'),
};
const comment = {
  id: 'dddddddd-dddd-4ddd-addd-dddddddddddd',
  canvasId: 'main',
  sourceKey: canvasImageKey({ document: current.document, format: 'portrait' }),
  point: { x: 0.3, y: 0.4 },
  text: 'Make this flower orange',
  points: [
    { x: 0.2, y: 0.3 },
    { x: 0.4, y: 0.3 },
    { x: 0.4, y: 0.5 },
  ],
  cropUrl,
};
async function request(body, headers = {}) {
  return POST(
    new Request('https://staging.irsal.ai/api/generate', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify({
        campaignId: '33333333-3333-4333-a333-333333333333',
        ...body,
      }),
    }),
  );
}
test.beforeEach(() => {
  state.calls = [];
  state.denied = false;
  state.failed = false;
  state.imageGate = null;
  state.taste = null;
  state.env = {};
  state.promptError = null;
  state.group = undefined;
  state.promptResults = [];
  state.promptHook = null;
  state.freshContext = { facts: [], wording: [], requirements: [] };
  state.freshContextError = null;
});
test.afterEach(() => {
  assert.equal(
    state.calls.some((call) => call.stage === 'metadata'),
    false,
  );
});

test('campaign direction and ordered logos reach Astra and Runware, with selected omissions honored', async () => {
  state.env = { POSTER_PROMPT_MODEL: 'gpt-6-astra' };
  state.group = {
    name: 'Shared identity',
    brand_brief: 'Warm, friendly community designs.',
    revision: 4,
    brand_kit: {
      primaryColor: '#FF4500',
      secondaryColors: ['#FFEEDD'],
      icon: { url: iconUrl, name: 'Company icon' },
      logo: { url: annotatedUrl, name: 'Main logo' },
      sponsorLogos: [{ url: cropUrl, name: 'Sponsor' }],
    },
  };
  const response = await request({
    brief: 'Community Dinner',
    assets: [sourceUrl],
    brandSelection: {
      colors: true,
      icon: true,
      logo: true,
      sponsorLogos: true,
    },
  });
  assert.equal(response.status, 200);
  const prompt = state.calls.find((call) => call.stage === 'prompt');
  assert.match(prompt.input.brandBrief, /FF4500/);
  assert.match(prompt.input.brandBrief, /company icon/);
  assert.match(prompt.input.brandBrief, /company logo/);
  assert.equal(prompt.input.brandBrief.includes('/api/assets/'), false);
  const image = state.calls.find((call) => call.stage === 'image');
  assert.deepEqual(
    image.references.map((ref) => ref.data),
    [sourceUrl, iconUrl, annotatedUrl, cropUrl],
  );
  assert.match(image.prompt, /Warm, friendly/);
  assert.match(
    image.prompt,
    /"role":"Company icon","reference":2.*"role":"Company logo","reference":3.*"role":"Sponsor logo","reference":4/,
  );
  assert.match(image.prompt, /authentic intrinsic lettering/);
  state.calls = [];
  const detached = await request({
    brief: 'Community Dinner',
    brandSelection: {
      colors: false,
      icon: false,
      logo: false,
      sponsorLogos: false,
    },
  });
  assert.equal(detached.status, 200);
  const withoutBrand = state.calls.find((call) => call.stage === 'image');
  assert.deepEqual(withoutBrand.references, []);
  assert.equal(withoutBrand.prompt.includes('#FF4500'), false);
  assert.match(withoutBrand.prompt, /Not attached/);
});

test('the synchronous transport rejects unassigned generation before any provider call', async () => {
  const response = await request({
    brief: 'A community poster',
    campaignId: null,
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /Choose an active project/);
  assert.deepEqual(state.calls, []);
});

test('a configured queue does not accept work when its image provider is unavailable', async () => {
  let sends = 0;
  state.env = {
    GENERATION_QUEUE: {
      async send() {
        sends++;
      },
    },
  };
  const response = await request({ brief: 'A community poster' });
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /not connected/);
  assert.equal(sends, 0);
});

test('disabled refinement preserves generation with one image call and no text-model dependency', async () => {
  const response = await request({
    brief: 'Create a poster for Community evening',
    format: 'story',
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.document.renderMode, 'image');
  assert.deepEqual(result.document.preparedFormats, ['story']);
  assert.equal(result.document.layers.length, 1);
  const images = state.calls.filter((call) => call.stage === 'image');
  assert.equal(images.length, 1);
  assert.equal(images[0].purpose, 'asset');
  assert.deepEqual(images[0].references, []);
  assert.deepEqual(
    state.calls.map((call) => call.stage),
    ['image'],
  );
  assert.equal(
    result.event.description,
    'Create a poster for Community evening',
  );
  assert.equal(result.event.date, '');
  assert.ok(result.timings.image_ms >= 0);
  assert.equal(result.timings.metadata_ms, undefined);
});

test('Sol Fast requests house-reference guidance and one exploration plan before the single image request', async () => {
  state.env = {
    POSTER_PROMPT_MODEL: 'gpt-6.1-sol',
    POSTER_PROMPT_SERVICE_TIER: 'fast',
    OPENAI_API_KEY: 'test-key',
  };
  state.taste = {
    prompt: '',
    references: [],
    diagnostic: { release: 'test' },
  };
  const brief =
    'ملصق بسيط\nليلة تجمعنا\nالسبت ١٣ مارس\nGreen and cream, no photography.';
  const result = await (await request({ brief, format: 'story' })).json();
  assert.deepEqual(
    state.calls.map((call) => call.stage),
    ['discovery', 'prompt', 'taste', 'image'],
  );
  const [discovery, prompt, taste, image] = state.calls;
  assert.equal(prompt.input.brief, brief);
  assert.equal(prompt.input.aspectRatio, 1080 / 1920);
  assert.equal(prompt.input.hasSource, false);
  assert.deepEqual(prompt.input.comments, []);
  assert.equal(prompt.config.apiKey, 'test-key');
  assert.equal(prompt.config.model, 'gpt-6.1-sol');
  assert.equal(prompt.config.serviceTier, 'fast');
  assert.ok(prompt.config.timeoutMs > 0 && prompt.config.timeoutMs <= 180000);
  assert.equal(taste.input.commissionDirection, false);
  assert.equal(taste.input.conditioning, 'house');
  assert.equal(discovery.input.conditioning, 'house');
  assert.deepEqual(
    prompt.input.originalityPlan,
    posterOriginalityPlan(discovery.input.variation),
  );
  assert.ok(taste.input.brief.startsWith(brief));
  assert.doesNotMatch(discovery.input.brief, /specific refined visual concept/);
  assert.match(prompt.input.referenceGuidance, /image and type/);
  assert.match(image.prompt, /REFINED VISUAL BRIEF/);
  assert.match(image.prompt, /specific refined visual concept/);
  assert.deepEqual(image.references, []);
  assert.doesNotMatch(image.prompt, /PRIVATE CRAFT REFERENCES/);
  assert.match(image.prompt, /Print nothing else/);
  assert.ok(
    image.prompt.includes(brief),
    'original wording is retained verbatim',
  );
  assert.equal(result.event.description, brief);
  assert.equal(result.event.date, '');
  assert.equal(result.diagnostics.prompt.version, 'test-prompt-v1');
  assert.ok(result.timings.prompt_ms >= 0);
  assert.ok(result.timings.image_ms >= 0);
  assert.ok(result.timings.server_total_ms >= result.timings.prompt_ms);
});

test('accepted job identity keeps concept selection stable without exposing it as image content', async () => {
  state.env = { POSTER_PROMPT_MODEL: 'gpt-6-astra' };
  const requestId = '99999999-9999-4999-a999-999999999999';
  const body = {
    brief: 'COFFEE & COMPANY',
    job: {
      requestId,
      designId: current.id,
      sourceRevision: 1,
      inputCanvasId: 'main',
      targetCanvasId: 'main',
      kind: 'design',
    },
  };
  const plans = [];
  for (let i = 0; i < 2; i++) {
    state.calls = [];
    assert.equal((await request(body)).status, 200);
    plans.push(
      state.calls.find((call) => call.stage === 'prompt').input.originalityPlan,
    );
    const image = state.calls.find((call) => call.stage === 'image');
    assert.equal(image.prompt.includes(requestId), false);
  }
  assert.deepEqual(plans[0], posterOriginalityPlan(requestId));
  assert.deepEqual(plans[1], plans[0]);
});

test('refinement works without a private corpus and respects user attachments', async () => {
  state.env = { POSTER_PROMPT_MODEL: 'gpt-6-astra' };
  for (const assets of [[], [sourceUrl]]) {
    state.calls = [];
    const response = await request({
      brief: 'An illustrated reading night',
      assets,
    });
    assert.equal(response.status, 200);
    const prompt = state.calls.find((call) => call.stage === 'prompt');
    assert.equal(prompt.input.hasAttachments, assets.length > 0);
    const image = state.calls.find((call) => call.stage === 'image');
    assert.deepEqual(
      image.references.map((ref) => ref.data),
      assets,
    );
    assert.equal(
      state.calls.filter((call) => call.stage === 'prompt').length,
      1,
    );
    assert.equal(
      state.calls.filter((call) => call.stage === 'image').length,
      1,
    );
    assert.equal(
      state.calls.some((call) => call.stage === 'taste'),
      false,
    );
  }
});

test('new ideas refine selected text and current comments without old poster references', async () => {
  state.env = { POSTER_PROMPT_MODEL: 'gpt-6-astra' };
  const response = await request({
    brief: 'A completely different poster idea: flat paper collage',
    current,
    sourceUrl,
    annotatedUrl,
    comments: [comment],
  });
  assert.equal(response.status, 200);
  const prompt = state.calls.find((call) => call.stage === 'prompt');
  assert.equal(prompt.input.hasSource, false);
  assert.deepEqual(prompt.input.comments, [comment.text]);
  assert.equal(prompt.input.existingEvent, undefined);
  assert.deepEqual(prompt.input.freshContext, state.freshContext);
  assert.equal(prompt.input.current, undefined);
  assert.equal(prompt.input.history, undefined);
  assert.equal(prompt.input.references, undefined);
  const image = state.calls.find((call) => call.stage === 'image');
  assert.equal(image.purpose, 'asset');
  assert.match(image.prompt, /FRESH CONCEPT CONTENT/);
  assert.deepEqual(
    image.references.map((ref) => ref.data),
    [],
  );
  assert.ok(image.prompt.includes(comment.text));
  assert.doesNotMatch(image.prompt, /normalizedLocation|detailReference/);
});

test('edits, comments-only edits and format adaptations never run prompt refinement', async () => {
  state.env = { POSTER_PROMPT_MODEL: 'gpt-6-astra' };
  state.promptError = new Error('Must not run');
  for (const body of [
    { brief: 'Make the title larger' },
    { brief: '', comments: [comment] },
    {
      brief: 'Adapt this poster to the requested proportions',
      format: 'square',
    },
  ]) {
    state.calls = [];
    assert.equal((await request({ ...body, current, sourceUrl })).status, 200);
    assert.equal(
      state.calls.some((call) => call.stage === 'prompt'),
      false,
    );
    assert.doesNotMatch(
      state.calls.find((call) => call.stage === 'image').prompt,
      /REFINED VISUAL BRIEF/,
    );
  }
});

test('prompt failures preserve provider status and timing, without submitting an image', async () => {
  state.env = { POSTER_PROMPT_MODEL: 'gpt-6-astra' };
  for (const status of [401, 402, 429, 502, 503, 504]) {
    state.calls = [];
    state.promptError = Object.assign(
      new OpenAIStructuredError('Unavailable', status),
      {
        diagnostics: {
          model: 'gpt-6-astra',
          httpStatus: status,
          requestId: 'test-request',
        },
      },
    );
    const response = await request({ brief: 'A concert poster' });
    assert.equal(response.status, status);
    const result = await response.json();
    assert.equal(result.failedStage, 'prompt');
    assert.equal(result.diagnostic.requestId, 'test-request');
    assert.equal(result.diagnostic.version, 'test-prompt-v1');
    assert.equal(result.document, undefined);
    assert.ok(result.timings.prompt_ms >= 0);
    assert.ok(result.timings.server_total_ms >= 0);
    assert.deepEqual(
      state.calls.map((call) => call.stage),
      ['prompt'],
    );
  }
});

test('a local prompt rejection retains its reason and validation paths without provider content', async () => {
  state.env = { POSTER_PROMPT_MODEL: 'gpt-6-astra' };
  state.promptError = Object.assign(
    new OpenAIStructuredError(
      'The OpenAI composition did not pass validation. Your poster has not been changed.',
    ),
    {
      diagnostics: {
        model: 'gpt-6-astra',
        httpStatus: 200,
        requestId: 'completed-but-invalid',
      },
      validationIssues: ['concepts.0.craftPlan: invalid_type'],
    },
  );
  const response = await request({ brief: 'A concert poster' });
  const result = await response.json();
  assert.equal(response.status, 502);
  assert.equal(result.diagnostic.reason, state.promptError.message);
  assert.deepEqual(
    result.diagnostic.validationIssues,
    state.promptError.validationIssues,
  );
  assert.equal(result.failedStage, 'prompt');
  assert.equal(
    state.calls.some((call) => call.stage === 'image'),
    false,
  );
});

test('new posters append private taste references and direction before one image call', async () => {
  state.taste = {
    prompt: '\nCURATED TEST DIRECTION',
    references: [{ mimeType: 'image/jpeg', data: 'curated' }],
    diagnostic: { release: 'test', referenceIds: ['a'] },
  };
  const response = await request({ brief: 'Create a community poster' });
  assert.equal(response.status, 200);
  const result = await response.json();
  const image = state.calls.find((call) => call.stage === 'image');
  assert.match(image.prompt, /CURATED TEST DIRECTION/);
  assert.deepEqual(image.references, state.taste.references);
  assert.deepEqual(
    state.calls.map((call) => call.stage),
    ['discovery', 'taste', 'image'],
  );
  assert.equal(result.diagnostics.taste.release, 'test');
  assert.ok(result.timings.reference_ms >= 0);
});

test('explicit attachments and edits retain their own direction without taste references', async () => {
  state.taste = {
    prompt: 'SHOULD NOT APPEAR',
    references: [{ mimeType: 'image/jpeg', data: 'curated' }],
    diagnostic: {},
  };
  for (const body of [
    { brief: 'A concert poster', assets: [sourceUrl] },
    { brief: 'Make the title larger', current, sourceUrl },
  ]) {
    state.calls = [];
    assert.equal((await request(body)).status, 200);
    assert.equal(
      state.calls.some((call) => call.stage === 'taste'),
      false,
    );
    assert.doesNotMatch(
      state.calls.find((call) => call.stage === 'image').prompt,
      /SHOULD NOT APPEAR/,
    );
  }
});

test('the generation stream ends as soon as the complete image is available', async () => {
  state.env = { POSTER_PROMPT_MODEL: 'gpt-6-astra' };
  const image = Promise.withResolvers();
  state.imageGate = image.promise;
  const response = await request(
    { brief: 'Community evening poster' },
    { accept: 'application/x-ndjson' },
  );
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let content = '';
  try {
    while (!content.includes('"type":"progress"')) {
      const { value, done } = await reader.read();
      assert.equal(done, false);
      content += decoder.decode(value, { stream: true });
    }
    assert.equal(content.includes('"type":"result"'), false);
    image.resolve();
    while (true) {
      const { value, done } = await reader.read();
      content += decoder.decode(value, { stream: !done });
      if (done) break;
    }
    const events = content
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    assert.deepEqual(
      events.map((event) => event.type),
      ['heartbeat', 'progress', 'progress', 'result'],
    );
    assert.equal(events.at(-1).status, 200);
    assert.equal(events.at(-1).body.document.layers[0].type, 'image');
    assert.deepEqual(
      state.calls.map((call) => call.stage),
      ['prompt', 'image'],
    );
  } finally {
    image.resolve();
    await reader.cancel();
    reader.releaseLock();
  }
});

test('a comments-only edit sends original, annotated overview and lasso crop in order to the Sunburst edit purpose', async () => {
  const response = await request({
    brief: '',
    current,
    sourceUrl,
    annotatedUrl,
    comments: [comment],
  });
  assert.equal(response.status, 200, await response.clone().text());
  const image = state.calls.find((call) => call.stage === 'image');
  assert.equal(image.purpose, 'edit');
  assert.deepEqual(
    image.references.map((ref) => ref.data),
    [sourceUrl, annotatedUrl, cropUrl],
  );
  assert.match(image.prompt, /Make this flower orange/);
  assert.match(image.prompt, /"detailReference":3/);
  const result = await response.json();
  assert.deepEqual(result.event, current.event);
});

test('a completely different poster idea starts without the previous poster pixels', async () => {
  state.env = { POSTER_PROMPT_MODEL: 'gpt-6.1-sol' };
  const response = await request({
    brief: 'Create a completely different poster idea',
    current,
    sourceUrl,
  });
  assert.equal(response.status, 200);
  const image = state.calls.find((call) => call.stage === 'image');
  assert.equal(image.purpose, 'asset');
  assert.deepEqual(image.references, []);
  assert.equal(
    state.calls.some((call) => call.stage === 'read' && call.url === sourceUrl),
    false,
  );
  assert.doesNotMatch(image.prompt, /FIRST reference is the previous poster/);
});

test('format jobs preserve source content and ignore pending edits, attachments, new branding and creative intent', async () => {
  state.env = {
    POSTER_PROMPT_MODEL: 'gpt-6-astra',
    TYPESAFE_API_KEY: 'fixture',
  };
  state.group = {
    name: 'Changed project',
    brand_brief: 'New wording that must not reach a resize',
    revision: 5,
    brand_kit: {
      logo: { url: iconUrl, name: 'Replacement logo' },
      secondaryColors: [],
      sponsorLogos: [],
    },
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw Error('A format job must not invoke text models');
  };
  try {
    const response = await request({
      brief: 'Create a completely different poster with a clever new headline',
      current,
      sourceUrl,
      newIdea: true,
      annotatedUrl,
      assets: [iconUrl],
      comments: [comment],
      format: 'story',
      job: {
        requestId: crypto.randomUUID(),
        designId: current.id,
        sourceRevision: 1,
        inputCanvasId: 'main',
        targetCanvasId: 'story',
        kind: 'format',
      },
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.deepEqual(body.event, current.event);
    const images = state.calls.filter((c) => c.stage === 'image');
    assert.equal(images.length, 1);
    assert.equal(images[0].purpose, 'edit');
    assert.deepEqual(
      images[0].references.map((r) => r.data),
      [sourceUrl],
    );
    assert.match(images[0].prompt, /layout-only size adaptation/);
    assert.match(images[0].prompt, /every word, letter, punctuation mark/);
    assert.doesNotMatch(
      images[0].prompt,
      /New wording that must not reach|clever new headline|Make this flower orange|Replacement logo/,
    );
    assert.equal(
      state.calls.some((c) => c.stage === 'prompt' || c.stage === 'taste'),
      false,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('format adaptation uses Sunburst and the requested canvas ratio', async () => {
  const response = await request({
    brief: 'Adapt this poster to the requested proportions',
    current,
    sourceUrl,
    format: 'custom',
    customSize: { width: 2100, height: 900 },
  });
  assert.equal(response.status, 200);
  const image = state.calls.find((call) => call.stage === 'image');
  assert.equal(image.purpose, 'edit');
  const [w, h] = image.outputSize.split('x').map(Number);
  assert.ok(Math.abs(w / h - 2100 / 900) < 0.01);
});

test('varied modifications reach the edit model verbatim and complete style changes use new-image routing', async () => {
  state.env = { POSTER_PROMPT_MODEL: 'gpt-6.1-sol' };
  for (const [brief, purpose] of [
    ['Change the typography to a handwritten script', 'edit'],
    ['Make the background cobalt blue', 'edit'],
    ['Shift the heading down below the photo', 'edit'],
    ['Replace this flower with a silver crescent', 'edit'],
    ['Remove the sponsor logo completely', 'edit'],
    ['Give the title a completely different style', 'edit'],
    ['Generate a completely different style: pastel paper cut', 'asset'],
    ['Change the overall style to an asymmetric Swiss poster', 'asset'],
  ]) {
    state.calls = [];
    assert.equal((await request({ brief, current, sourceUrl })).status, 200);
    const image = state.calls.find((call) => call.stage === 'image');
    assert.equal(image.purpose, purpose, brief);
    assert.ok(image.prompt.includes(brief));
    assert.deepEqual(
      image.references.map((ref) => ref.data),
      purpose === 'edit' ? [sourceUrl] : [],
    );
    assert.equal(
      state.calls.filter((call) => call.stage === 'image').length,
      1,
    );
  }
});

test('semantic fresh mode isolates earlier style before the complete commission and keeps current attachments', async () => {
  state.env = { POSTER_PROMPT_MODEL: 'gpt-6.1-sol' };
  state.freshContext = {
    facts: ['NIGHT MARKET', 'Friday, 23 October'],
    wording: ['NIGHT MARKET', 'Friday, 23 October'],
    requirements: [],
  };
  const brief = 'This is not working. Take it somewhere else and surprise me.';
  const response = await request({
    brief,
    newIdea: true,
    current: {
      ...current,
      event: {
        ...current.event,
        title: 'NIGHT MARKET',
        date: 'Friday, 23 October',
        description: 'OLD_STYLE: neon pink columns with a giant glass moon.',
      },
      messages: [
        { id: 'old-user', role: 'user', text: 'OLD_STYLE: neon pink columns.' },
      ],
    },
    sourceUrl,
    annotatedUrl,
    comments: [comment],
    conversation: {
      messages: [
        { role: 'user', text: 'Print NIGHT MARKET and Friday, 23 October.' },
        {
          role: 'user',
          text: 'OLD_STYLE: neon pink columns with a giant glass moon.',
        },
      ],
      omittedMessages: 0,
    },
    assets: [iconUrl],
  });
  assert.equal(response.status, 200);
  const selection = state.calls.find((call) => call.stage === 'fresh-context');
  assert.match(JSON.stringify(selection.input), /OLD_STYLE/);
  assert.equal(selection.input.existingEvent.date, 'Friday, 23 October');
  const commission = state.calls.find((call) => call.stage === 'prompt');
  assert.equal(commission.input.brief, brief);
  assert.equal(commission.input.hasSource, false);
  assert.equal(commission.input.hasAttachments, true);
  assert.doesNotMatch(
    JSON.stringify(commission.input),
    /OLD_STYLE|glass moon|api\/assets/,
  );
  assert.deepEqual(commission.input.freshContext, state.freshContext);
  const image = state.calls.find((call) => call.stage === 'image');
  assert.equal(image.purpose, 'asset');
  assert.deepEqual(
    image.references.map((ref) => ref.data),
    [iconUrl],
  );
  assert.doesNotMatch(image.prompt, /OLD_STYLE|glass moon|normalizedLocation/);
  assert.match(image.prompt, /Friday, 23 October/);
  assert.deepEqual(
    state.calls
      .filter((call) =>
        ['fresh-context', 'prompt', 'image'].includes(call.stage),
      )
      .map((call) => call.stage),
    ['fresh-context', 'prompt', 'image'],
  );
});

test('explicit edit intent remains authoritative over words that resemble fresh-design commands', async () => {
  state.env = { POSTER_PROMPT_MODEL: 'gpt-6.1-sol' };
  const response = await request({
    brief: 'Replace the heading with the words start over.',
    newIdea: false,
    current,
    sourceUrl,
  });
  assert.equal(response.status, 200);
  assert.equal(
    state.calls.some(
      (call) => call.stage === 'prompt' || call.stage === 'fresh-context',
    ),
    false,
  );
  const image = state.calls.find((call) => call.stage === 'image');
  assert.equal(image.purpose, 'edit');
  assert.deepEqual(
    image.references.map((ref) => ref.data),
    [sourceUrl],
  );
});

for (const status of [429, 502, 504])
  test(`fresh context failure preserves ${status} and cannot submit an image`, async () => {
    state.env = { POSTER_PROMPT_MODEL: 'gpt-6.1-sol' };
    state.freshContextError = new OpenAIStructuredError(
      'Could not select current poster facts.',
      status,
    );
    state.freshContextError.diagnostics = {
      requestId: 'fixture-context-failure',
    };
    const response = await request({
      brief: 'Take this in another direction.',
      newIdea: true,
      current,
      sourceUrl,
    });
    assert.equal(response.status, status);
    const body = await response.json();
    assert.equal(body.failedStage, 'prompt');
    assert.equal(body.diagnostic.phase, 'context');
    assert.equal(body.diagnostic.requestId, 'fixture-context-failure');
    assert.ok(Number.isFinite(body.timings.prompt_ms));
    assert.equal(
      state.calls.some(
        (call) =>
          call.stage === 'read' ||
          call.stage === 'prompt' ||
          call.stage === 'image',
      ),
      false,
    );
  });

test('stale comments, missing original, blank requests and foreign designs fail before paid calls', async () => {
  state.env = { POSTER_PROMPT_MODEL: 'gpt-6-astra' };
  for (const body of [
    { brief: ' ', comments: [] },
    { brief: 'Change it', current },
    {
      brief: '',
      current,
      sourceUrl,
      comments: [{ ...comment, sourceKey: 'old' }],
    },
    {
      brief: '',
      current,
      sourceUrl,
      comments: [{ ...comment, canvasId: 'other' }],
    },
  ]) {
    assert.ok((await request(body)).status >= 400);
    assert.equal(
      state.calls.some((call) =>
        ['image', 'metadata', 'prompt'].includes(call.stage),
      ),
      false,
    );
  }
  state.denied = true;
  assert.equal(
    (await request({ brief: 'Change the color', current, sourceUrl })).status,
    404,
  );
  assert.equal(
    state.calls.some((call) =>
      ['image', 'read', 'prompt'].includes(call.stage),
    ),
    false,
  );
});

test('provider failures retain error and timing evidence without pretending a poster completed', async () => {
  state.failed = true;
  const response = await request({
    brief: 'Make the border orange',
    current,
    sourceUrl,
  });
  assert.equal(response.status, 402);
  const result = await response.json();
  assert.equal(result.failedStage, 'image');
  assert.equal(result.document, undefined);
  assert.ok(result.timings.server_total_ms >= 0);
  assert.equal(state.calls.filter((call) => call.stage === 'image').length, 1);
});
