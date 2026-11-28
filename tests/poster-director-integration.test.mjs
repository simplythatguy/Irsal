import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { state, catalog } from './fixtures/poster-director-boundaries.mjs';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('.') && context.parentURL?.startsWith('file:')) {
      const url = new URL(
        specifier + (extname(specifier) ? '' : '.ts'),
        context.parentURL,
      );
      if (
        [
          'server',
          'asset-storage',
          'owned-assets',
          'request-user',
          'poster-taste-store',
        ].some((name) => url.pathname.endsWith('/lib/' + name + '.ts'))
      )
        return {
          url: new URL(
            './fixtures/poster-director-boundaries.mjs',
            import.meta.url,
          ).href,
          shortCircuit: true,
        };
      if (existsSync(fileURLToPath(url)))
        return { url: url.href, shortCircuit: true };
    }
    return next(specifier, context);
  },
});

// Keep generation, the director, image prompt, storage adapter and both provider
// transports real. Replace only account/catalog/storage boundaries and HTTP.
const { executePosterGeneration } = await import('../lib/poster-generation.ts');
const { posterOriginalityPlan } = await import('../lib/poster-originality.ts');
const { blankCampaign } = await import('../lib/document.ts');
const { imageDocument } = await import('../lib/image-design.ts');
const vars = ts.parseConfigFileTextToJson(
  'wrangler.local.jsonc',
  readFileSync(new URL('../wrangler.local.jsonc', import.meta.url), 'utf8'),
).config.vars;
const brief = '  MIDNIGHT MARKET\nFriday, 23 October\nDeep red, no sponsors.  ';
const requestId = '99999999-9999-4999-a999-999999999999';
const sourceUrl = '/api/assets/aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const attachmentUrl = '/api/assets/bbbbbbbb-bbbb-4bbb-abbb-bbbbbbbbbbbb';
const iconUrl = '/api/assets/cccccccc-cccc-4ccc-accc-cccccccccccc';
const logoUrl = '/api/assets/dddddddd-dddd-4ddd-addd-dddddddddddd';
const jpeg = Buffer.from([255, 216, 255, 224, 0, 16, 74, 70, 73, 70]);
const references = [sourceUrl, attachmentUrl, iconUrl, logoUrl].map(
  (url, i) => ({
    url,
    bytes: Buffer.concat([jpeg, Buffer.from('fixture-reference-' + i)]),
  }),
);
const houseReference = {
  mimeType: 'image/jpeg',
  data: btoa('house-reference-bytes'),
};
const craftPlan = {
  concept: 'A market canopy becomes one decisive nocturnal graphic symbol.',
  typeAndLayout:
    'Large slanted display lettering intersects the canopy with grouped details.',
  headlineTypography:
    'Condensed square terminals echo the angular silhouette of the market canopy.',
  paletteAndSurface:
    'Deep red field, pale lettering and clean solid black canopy shapes.',
  readability:
    'Keep pale headline and date in contrasting uninterrupted areas.',
  referenceUse:
    'Borrow confidence and finish only, preserving the original market subject.',
  headlineCase: 'source',
  supportingMeasure: 'asymmetric',
  textSeparation: 'space-and-scale',
};
const concepts = ['canopy', 'spotlight', 'basket', 'awning'].map((device) => ({
  visualDirection: `Make the ${device} the original central visual device for this midnight market. Interlock bold expressive lettering and the oversized image across a clean deep red field.`,
  craftPlan,
}));
const job = {
  requestId,
  designId: '11111111-1111-4111-a111-111111111111',
  sourceRevision: 1,
  inputCanvasId: 'main',
  targetCanvasId: 'main',
  kind: 'design',
};
const current = {
  ...blankCampaign(),
  id: job.designId,
  canvasFormat: 'portrait',
  activeCanvasId: 'main',
  document: imageDocument(sourceUrl, 'portrait'),
};
const brandContext = {
  name: 'Market organizer',
  brandBrief: 'Organizes local night markets.',
  revision: 1,
  brandKit: {
    primaryColor: '#FF4500',
    secondaryColors: [],
    icon: { url: iconUrl, name: 'Organizer icon' },
    logo: { url: logoUrl, name: 'Organizer logo' },
    sponsorLogos: [],
  },
  selection: { colors: false, icon: true, logo: true, sponsorLogos: false },
};

test.beforeEach(() => {
  state.puts.length = 0;
  catalog.calls.length = 0;
  catalog.prepared = undefined;
  state.env = {
    ...vars,
    OPENAI_API_KEY: 'fixture-openai',
    RUNWARE_API_KEY: 'fixture-runware',
    FILES: {
      async get(id) {
        const reference = references.find((item) => item.url.endsWith(id));
        assert.ok(reference, 'Only fixture-owned references may be read.');
        return {
          size: reference.bytes.byteLength,
          arrayBuffer: async () => Uint8Array.from(reference.bytes).buffer,
          httpMetadata: { contentType: 'image/jpeg' },
        };
      },
    },
  };
});

function completed(lettering) {
  return Response.json({
    status: 'completed',
    service_tier: 'fast',
    output: [
      {
        type: 'message',
        content: [
          {
            type: 'output_text',
            text: JSON.stringify({
              copyMode: 'verbatim',
              lettering,
              authoredCopy: [],
              concepts,
            }),
          },
        ],
      },
    ],
  });
}

function providers(
  t,
  director = () => completed(['MIDNIGHT MARKET', 'Friday, 23 October']),
) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body, signal: init.signal });
    if (url === 'https://api.openai.com/v1/responses') return director(body);
    assert.equal(url, 'https://api.runware.ai/v1');
    const [task] = body;
    assert.equal(task.taskType, 'imageInference');
    return Response.json({
      data: [
        {
          taskType: task.taskType,
          taskUUID: task.taskUUID,
          imageUUID: 'ffffffff-ffff-4fff-afff-ffffffffffff',
          imageBase64Data: jpeg.toString('base64'),
        },
      ],
    });
  });
  return calls;
}

test('the configured Astra medium/Fast director precedes one Sunburst call with the selected concept, original request and ordered logo/house bytes', async (t) => {
  catalog.prepared = {
    prompt: 'PRIVATE CRAFT REFERENCES: quality only, not subject or wording.',
    references: [houseReference],
    diagnostic: { conditioning: 'house' },
  };
  const deadlines = [];
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  t.mock.method(AbortSignal, 'timeout', (ms) => {
    deadlines.push(ms);
    return timeout(ms);
  });
  const calls = providers(t);
  const response = await executePosterGeneration(
    { brief, job },
    'https://fixture.invalid',
    undefined,
    brandContext,
  );
  assert.equal(response.status, 200, await response.clone().text());
  assert.deepEqual(
    calls.map((call) => call.url),
    ['https://api.openai.com/v1/responses', 'https://api.runware.ai/v1'],
  );
  const [director, image] = calls.map((call) => call.body);
  assert.equal(director.model, 'gpt-6-astra');
  assert.equal(director.reasoning.effort, 'medium');
  assert.equal(director.service_tier, 'fast');
  assert.equal(director.max_output_tokens, 6000);
  assert.equal(director.store, false);
  assert.deepEqual(
    director.input[0].content.map((part) => part.type),
    ['input_text'],
  );
  const commission = JSON.parse(director.input[0].content[0].text);
  assert.equal(commission.request.brief, brief);
  assert.equal(commission.request.hasAttachments, false);
  assert.match(commission.request.referenceGuidance, /quality bar/);
  assert.doesNotMatch(
    JSON.stringify(commission),
    /fixture-reference|house-reference-bytes|\/api\/assets\//,
  );
  assert.ok(deadlines[0] > 0 && deadlines[0] <= 180000);
  assert.equal(deadlines[1], 180000);
  const [task] = image;
  assert.equal(task.model, 'openai:gpt-image@2.5-sunburst');
  assert.equal(task.numberResults, 1);
  const selectedIndex = posterOriginalityPlan(requestId).candidate - 1;
  assert.ok(
    task.positivePrompt.includes(concepts[selectedIndex].visualDirection),
  );
  for (const [index, concept] of concepts.entries())
    if (index !== selectedIndex)
      assert.ok(!task.positivePrompt.includes(concept.visualDirection));
  assert.ok(
    Buffer.from(task.positivePrompt).includes(Buffer.from(brief.trim())),
    'The image prompt preserves request text with its existing outer-whitespace normalization.',
  );
  assert.deepEqual(task.inputs.referenceImages, [
    ...references
      .slice(2)
      .map((item) => `data:image/jpeg;base64,${item.bytes.toString('base64')}`),
    `data:image/jpeg;base64,${houseReference.data}`,
  ]);
  assert.deepEqual(
    catalog.calls.map((call) => call.stage),
    ['discover', 'prepare'],
  );
  assert.equal(catalog.calls[0].input.conditioning, 'house');
  assert.equal(catalog.calls[0].input.firstReference, 3);
  assert.equal(state.puts.length, 1);
  assert.deepEqual(Buffer.from(state.puts[0][1]), jpeg);
  const result = await response.json();
  assert.equal(result.diagnostics.prompt.model, 'gpt-6-astra');
  assert.equal(result.diagnostics.prompt.reasoningEffort, 'medium');
  assert.equal(result.diagnostics.prompt.requestedServiceTier, 'fast');
  assert.equal(result.diagnostics.prompt.version, 'poster-prompt-v12');
  assert.deepEqual(result.diagnostics.prompt.conceptSet, {
    count: 4,
    selectedIndex,
  });
});

test('explicit attachment bytes precede opted-in logos and bypass the private catalog', async (t) => {
  const calls = providers(t, () => completed(null));
  const response = await executePosterGeneration(
    { brief, job, assets: [attachmentUrl] },
    'https://fixture.invalid',
    undefined,
    brandContext,
  );
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(calls.length, 2);
  const commission = JSON.parse(calls[0].body.input[0].content[0].text);
  assert.equal(commission.request.hasAttachments, true);
  assert.deepEqual(
    calls[1].body[0].inputs.referenceImages,
    references
      .slice(1)
      .map((item) => `data:image/jpeg;base64,${item.bytes.toString('base64')}`),
  );
  assert.deepEqual(catalog.calls, []);
});

for (const failure of ['invalid wording', 'incomplete response', 'timeout'])
  test(`Astra ${failure} fails closed without requesting or storing an image`, async (t) => {
    const calls = providers(t, () => {
      if (failure === 'timeout')
        throw new DOMException('fixture timeout', 'TimeoutError');
      if (failure === 'incomplete response')
        return Response.json({
          status: 'incomplete',
          incomplete_details: { reason: 'max_output_tokens' },
          output: [],
        });
      return completed(['Invented venue']);
    });
    const response = await executePosterGeneration(
      { brief, job },
      'https://fixture.invalid',
    );
    assert.equal(response.status, failure === 'timeout' ? 504 : 502);
    const result = await response.json();
    assert.equal(result.failedStage, 'prompt');
    assert.equal(result.diagnostic.phase, 'commission');
    assert.equal(result.diagnostic.version, 'poster-prompt-v12');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://api.openai.com/v1/responses');
    assert.equal(state.puts.length, 0);
  });

for (const kind of ['edit', 'format'])
  test(`an ordinary ${kind} bypasses Astra and makes one Sunburst request with only the saved source`, async (t) => {
    const calls = providers(t, () =>
      assert.fail('Edits and formats must not call Astra.'),
    );
    const response = await executePosterGeneration(
      {
        brief:
          kind === 'format'
            ? 'Adapt to the new size'
            : 'Make the background green',
        current,
        sourceUrl,
        newIdea: false,
        job: { ...job, kind: kind === 'format' ? 'format' : 'design' },
        format: kind === 'format' ? 'story' : 'portrait',
        ...(kind === 'format' ? { assets: [attachmentUrl] } : {}),
      },
      'https://fixture.invalid',
    );
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://api.runware.ai/v1');
    assert.equal(calls[0].body[0].model, 'openai:gpt-image@2.5-sunburst');
    assert.deepEqual(calls[0].body[0].inputs.referenceImages, [
      `data:image/jpeg;base64,${references[0].bytes.toString('base64')}`,
    ]);
    assert.deepEqual(catalog.calls, []);
    assert.equal(state.puts.length, 1);
  });

test('a new poster for a saved event prints its stated date, time and place in their saved form', async (t) => {
  const brief = "Zack & Ashley's Wedding Nove 10 6pm until 10pm @ Burj Khalifa";
  const clean = ["Zack & Ashley's Wedding", 'Tuesday 10 November', '6–10 PM', 'Burj Khalifa'];
  const saved = {
    ...current,
    event: { ...current.event, title: "Zack & Ashley's Wedding", venue: 'Burj Khalifa' },
    lifecycle: {
      settlement: 'auto',
      startsAt: '2026-11-10T18:00:00+04:00',
      endsAt: '2026-11-10T22:00:00+04:00',
      timeZone: 'Asia/Dubai',
    },
  };
  // A saved event first selects its fresh context; that pass answers with no extra wording.
  const freshContext = (body) =>
    'facts' in (body.text?.format?.schema?.properties ?? {})
      ? Response.json({
          status: 'completed',
          service_tier: 'fast',
          output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ facts: [], wording: [], requirements: [] }) }] }],
        })
      : undefined;
  let commission;
  const calls = providers(t, (body) => {
    const context = freshContext(body);
    if (context) return context;
    commission = JSON.parse(body.input[0].content[0].text);
    return completed(clean);
  });
  const response = await executePosterGeneration({ brief, current: saved, newIdea: true, job }, 'https://fixture.invalid');
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(commission.request.eventFacts.time, '6–10 PM');
  assert.equal(commission.request.eventFacts.place, 'Burj Khalifa');
  assert.match(commission.request.eventFacts.date, /^Tuesday 10 November( 2026)?$/);
  const prompt = calls.at(-1).body[0].positivePrompt;
  assert.ok(prompt.includes(JSON.stringify(clean)), 'the image request carries the clean lettering');

  const unstated = providers(t, (body) => {
    const context = freshContext(body);
    if (context) return context;
    commission = JSON.parse(body.input[0].content[0].text);
    return completed(["Zack & Ashley's Wedding"]);
  });
  const named = await executePosterGeneration({ brief: "Zack & Ashley's Wedding", current: saved, newIdea: true, job }, 'https://fixture.invalid');
  assert.equal(named.status, 200, await named.clone().text());
  assert.deepEqual(
    commission.request.eventFacts,
    { name: "Zack & Ashley's Wedding" },
    'only the saved name is offered when no date, time or place is stated',
  );
  assert.ok(unstated.length > 0);
});

test('a follow-up with separately stated prayer times reaches exactly one image submission', async (t) => {
  const first =
    'Jummah Prayers this Friday at Education Gym, first at 1pm with Speaker One and second at 2pm with Speaker Two.';
  const lettering = [
    'Jummah Prayers',
    'Friday 6 November',
    '1 PM · 2 PM',
    'Education Gym',
  ];
  const calls = providers(t, () => completed(lettering));
  const response = await executePosterGeneration(
    {
      brief: 'Why not?',
      savedEvent: {
        ...blankCampaign().event,
        title: 'Jummah Prayers',
        venue: 'Education Gym',
      },
      savedLifecycle: {
        settlement: 'auto',
        startsAt: '2026-11-06T13:00:00-07:00',
        timeZone: 'America/Edmonton',
      },
      conversation: {
        messages: [{ role: 'user', text: first }],
        omittedMessages: 0,
      },
      job,
    },
    'https://fixture.invalid',
  );
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(
    calls.filter((call) => call.url === 'https://api.openai.com/v1/responses')
      .length,
    1,
  );
  assert.equal(
    calls.filter((call) => call.url === 'https://api.runware.ai/v1').length,
    1,
  );
  assert.ok(
    calls.at(-1).body[0].positivePrompt.includes(JSON.stringify(lettering)),
  );
  assert.equal(state.puts.length, 1);
});

test('a fresh concept from a sentence about the poster prints the saved name and the facts stated earlier', async (t) => {
  const first = 'A live music night at the warehouse, this Friday at 8.';
  const follow = 'I dont like the poster thats currently there, generate a couple for me to choose from';
  const lettering = ['Live Music Night', 'Friday 6 November', '8 PM', 'The Warehouse'];
  const saved = {
    ...current,
    name: 'Live Music Night',
    event: { ...current.event, title: 'Live Music Night', venue: 'The Warehouse' },
    lifecycle: { settlement: 'auto', startsAt: '2099-11-06T20:00:00+04:00', timeZone: 'Asia/Dubai' },
  };
  let commission;
  const calls = providers(t, (body) => {
    if ('facts' in (body.text?.format?.schema?.properties ?? {}))
      return Response.json({
        status: 'completed',
        service_tier: 'fast',
        output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ facts: [], wording: [], requirements: [] }) }] }],
      });
    commission = JSON.parse(body.input[0].content[0].text);
    return completed(lettering);
  });
  const response = await executePosterGeneration(
    {
      brief: follow,
      current: saved,
      newIdea: true,
      conversation: { messages: [{ role: 'user', text: first }], omittedMessages: 0 },
      job,
    },
    'https://fixture.invalid',
  );
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(commission.request.brief, follow, 'the organizer’s words reach the commission unchanged');
  assert.equal(commission.request.conversation, undefined, 'a fresh concept does not see the earlier poster talk');
  assert.equal(commission.request.eventFacts.name, 'Live Music Night');
  assert.equal(commission.request.eventFacts.time, '8 PM');
  assert.equal(commission.request.eventFacts.place, 'The Warehouse');
  assert.match(commission.request.eventFacts.date, /^Friday 6 November/);
  assert.ok(calls.at(-1).body[0].positivePrompt.includes(JSON.stringify(lettering)));
  await assert.rejects(
    executePosterGeneration(
      { brief: follow, current: saved, newIdea: true, job: { ...job, requestId: '99999999-9999-4999-8999-999999999999' } },
      'https://fixture.invalid',
    ).then(async (failed) => {
      if (failed.status !== 200) throw new Error(await failed.text());
    }),
    /could not be prepared/,
    'without the earlier message no date, time or place is a permitted source',
  );
});
