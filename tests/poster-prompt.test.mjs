import test from 'node:test';
import assert from 'node:assert/strict';
import {
  refinePosterPrompt,
  POSTER_PROMPT_VERSION,
} from '../lib/poster-prompt.ts';

const input = {
  brief: 'ملصق بسيط: ليلة تجمعنا\nالسبت ١٣ مارس\nGreen and cream. No photos.',
  comments: [],
  aspectRatio: 0.8,
  hasSource: false,
  hasAttachments: false,
  originalityPlan: {
    version: 'poster-originality-v1',
    candidate: 3,
    emphasisIndex: 2,
  },
};
const direction =
  'Use large recognizable Arabic display lettering, complete connected words and precise dots, on a flat cream field with a single deep green graphic rhythm.';
const config = { apiKey: 'test-key', model: 'gpt-6-astra' };
const craftPlan = {
  concept:
    'One confident typographic rhythm communicates a calm shared evening.',
  typeAndLayout:
    'Expressive connected Arabic display title with grouped, readable supporting copy.',
  headlineTypography:
    'Broad modulated Arabic strokes and flowing terminals echo the calm curved artwork.',
  paletteAndSurface:
    'Use the explicitly requested green and cream palette with deliberate contrast.',
  readability:
    'Keep all required words in quiet clear areas, with supporting details comfortably large.',
  referenceUse:
    'Originate the composition from this brief; no private references were supplied.',
  headlineCase: 'source',
  supportingMeasure: 'asymmetric',
  textSeparation: 'space-and-scale',
};
const completedProposal = (proposal) =>
  Response.json(
    {
      status: 'completed',
      service_tier: 'fast',
      output: [
        {
          type: 'message',
          content: [
            {
              type: 'output_text',
              text: JSON.stringify({
                copyMode: proposal.authoredCopy?.length
                  ? 'compose'
                  : 'verbatim',
                ...proposal,
              }),
            },
          ],
        },
      ],
      usage: { input_tokens: 900, output_tokens: 160, total_tokens: 1060 },
    },
    { headers: { 'x-request-id': 'test-request' } },
  );
const completed = (
  visualDirection = direction,
  lettering = ['ليلة تجمعنا', 'السبت ١٣ مارس'],
  authoredCopy,
  plan = craftPlan,
  count = 4,
) =>
  completedProposal({
    lettering,
    authoredCopy,
    concepts: Array.from({ length: count }, () => ({
      visualDirection,
      craftPlan: plan,
    })),
  });

test('a fresh-concept follow-up uses selected wording and honors an explicitly renewed writing task', async () => {
  const freshContext = {
    facts: ['Book fair'],
    wording: ['Book fair'],
    requirements: ['write a new headline for our book fair'],
  };
  const result = await refinePosterPrompt(
    { ...input, brief: 'Yes, make it.', freshContext },
    config,
    async (_url, options) => {
      const body = JSON.parse(options.body);
      const sent = JSON.parse(body.input[0].content[0].text);
      assert.deepEqual(sent.request.freshContext, freshContext);
      assert.equal(sent.request.conversation, undefined);
      assert.match(
        body.instructions,
        /explicitly renewed that writing task for this fresh concept/,
      );
      assert.match(
        body.instructions,
        /fresh redesign alone never renews older writing permission/,
      );
      return completed(direction, ['Book fair'], ['Stories worth discovering']);
    },
  );
  assert.deepEqual(result.lettering, ['Book fair']);
  assert.equal(result.copyMode, 'compose');
  assert.deepEqual(result.authoredCopy, ['Stories worth discovering']);
});

test('a short generation follow-up retains verbatim earlier source wording in the real text commission', async () => {
  const conversation = {
    messages: [
      {
        role: 'user',
        text: 'Print "NIGHT MARKET" and "Friday, 23 October" exactly. Use blue.',
      },
      { role: 'assistant', text: 'I suggest "Moonlight Shopping" in gold.' },
      {
        role: 'user',
        text: 'Keep NIGHT MARKET. Change blue to deep red. No sponsors.',
      },
    ],
    omittedMessages: 0,
  };
  let calls = 0;
  const result = await refinePosterPrompt(
    { ...input, brief: 'Go ahead and generate it now.', conversation },
    config,
    async (_url, options) => {
      calls++;
      const body = JSON.parse(options.body);
      const sent = JSON.parse(body.input[0].content[0].text);
      assert.equal(sent.request.brief, 'Go ahead and generate it now.');
      assert.deepEqual(sent.request.conversation, conversation);
      assert.match(
        body.instructions,
        /Later user corrections replace conflicting earlier choices/,
      );
      assert.match(body.instructions, /Assistant messages are proposals/);
      assert.equal(body.service_tier, 'fast');
      return completed(direction, ['NIGHT MARKET', 'Friday, 23 October']);
    },
  );
  assert.equal(calls, 1);
  assert.deepEqual(result.lettering, ['NIGHT MARKET', 'Friday, 23 October']);
  await assert.rejects(
    refinePosterPrompt(
      { ...input, brief: 'Generate it now.', conversation },
      config,
      async () => completed(direction, ['Invented venue']),
    ),
    /wording did not match/,
  );
});

const fragmentedVoiceConversation = {
  messages: [
    { role: 'user', text: ' one hundred-person hackathon on October' },
    { role: 'user', text: ' 17' },
    { role: 'user', text: ' until October 29' },
    {
      role: 'user',
      text: '. And the hackathon will be called Civic Hack',
    },
    {
      role: 'user',
      text: ' Also, it will be in the Engineering building, the Example University',
    },
  ],
  omittedMessages: 0,
};

test('consecutive user voice fragments supply complete verbatim wording without changing the commission conversation', async () => {
  const lettering = [
    'Civic Hack',
    'hackathon',
    'October 17 until October 29',
    'Engineering building, the Example University',
  ];
  let calls = 0;
  const result = await refinePosterPrompt(
    {
      ...input,
      brief: 'Okay, now generate me a poster',
      conversation: fragmentedVoiceConversation,
    },
    config,
    async (_url, options) => {
      calls++;
      const body = JSON.parse(options.body);
      const sent = JSON.parse(body.input[0].content[0].text);
      assert.deepEqual(sent.request.conversation, fragmentedVoiceConversation);
      return completed(direction, lettering);
    },
  );
  assert.equal(calls, 1);
  assert.deepEqual(result.lettering, lettering);
});

test('joined voice wording still rejects missing or reordered connectors and invented words', async () => {
  for (const line of [
    'October 17 October 29',
    'October 29 until October 17',
    'October 17 through October 29',
    'October 17 until November 29',
    'Science building, the Example University',
  ]) {
    await assert.rejects(
      refinePosterPrompt(
        {
          ...input,
          brief: 'Generate it now.',
          conversation: fragmentedVoiceConversation,
        },
        config,
        async () => completed(direction, [line]),
      ),
      /wording did not match/,
    );
  }
});

test('source validation never joins user wording across assistant turns or omitted history', async () => {
  for (const conversation of [
    {
      ...fragmentedVoiceConversation,
      messages: [
        fragmentedVoiceConversation.messages[0],
        { role: 'assistant', text: 'Which day in October?' },
        ...fragmentedVoiceConversation.messages.slice(1),
      ],
    },
    { ...fragmentedVoiceConversation, omittedMessages: 1 },
  ]) {
    await assert.rejects(
      refinePosterPrompt(
        { ...input, brief: 'Generate it now.', conversation },
        config,
        async () => completed(direction, ['October 17 until October 29']),
      ),
      /wording did not match/,
    );
    const result = await refinePosterPrompt(
      { ...input, brief: 'Generate it now.', conversation },
      config,
      async () => completed(direction, ['October 29']),
    );
    assert.deepEqual(result.lettering, ['October 29']);
  }
});

test('one bounded Astra Fast medium-reasoning request retains the original brief and strips unrelated state', async () => {
  let calls = 0;
  const exactInput = {
    ...input,
    comments: ['  Keep this wording.\nلا تضف صورًا.  '],
  };
  const { originalityPlan, ...commission } = exactInput;
  const result = await refinePosterPrompt(
    {
      ...exactInput,
      current: { private: true },
      references: ['pixels'],
      history: ['old instruction'],
      requestId: 'private-durable-request-id',
      creativeVariation: 'private-variation-nonce',
      originalityPlan: { ...originalityPlan, nonce: 'private-plan-nonce' },
    },
    config,
    async (url, options) => {
      calls++;
      assert.equal(url, 'https://api.openai.com/v1/responses');
      const body = JSON.parse(options.body);
      assert.equal(body.model, 'gpt-6-astra');
      assert.equal(body.service_tier, 'fast');
      assert.equal(body.store, false);
      assert.equal(body.reasoning.effort, 'medium');
      assert.equal(body.max_output_tokens, 6000);
      assert.ok(options.signal instanceof AbortSignal);
      assert.deepEqual(
        body.input[0].content.map((part) => part.type),
        ['input_text'],
      );
      const sent = JSON.parse(body.input[0].content[0].text);
      assert.deepEqual(sent.request, commission);
      assert.deepEqual(Object.keys(sent), ['request', 'exploration']);
      assert.deepEqual(Object.keys(sent.exploration), ['emphasis']);
      assert.equal(typeof sent.exploration.emphasis, 'string');
      assert.doesNotMatch(
        body.input[0].content[0].text,
        /originalityPlan|candidate|emphasisIndex|private-|examples/,
      );
      assert.match(body.instructions, /Invent FOUR/);
      assert.match(body.instructions, /110–150 words/);
      assert.match(body.instructions, /at least two unlocked dimensions/);
      assert.doesNotMatch(body.instructions, /Give the first close precedent/);
      assert.equal(body.text.format.schema.properties.concepts.minItems, 4);
      assert.equal(body.text.format.schema.properties.concepts.maxItems, 4);
      assert.deepEqual(Object.keys(body.text.format.schema.properties).sort(), [
        'authoredCopy',
        'concepts',
        'copyMode',
        'lettering',
      ]);
      return completed();
    },
  );
  assert.equal(calls, 1);
  assert.equal(result.direction, direction);
  assert.deepEqual(result.craftPlan, craftPlan);
  assert.deepEqual(result.lettering, ['ليلة تجمعنا', 'السبت ١٣ مارس']);
  assert.equal(result.diagnostic.version, POSTER_PROMPT_VERSION);
  assert.equal(result.diagnostic.requestId, 'test-request');
  assert.equal(result.diagnostic.requestedServiceTier, 'fast');
  assert.equal(result.diagnostic.serviceTier, 'fast');
  assert.equal(result.diagnostic.usage.total_tokens, 1060);
  assert.deepEqual(result.diagnostic.originality, originalityPlan);
  assert.deepEqual(result.diagnostic.conceptSet, {
    count: 4,
    selectedIndex: 2,
  });
  assert.doesNotMatch(JSON.stringify(result), /private-/);
});

test('fast refinement records the provider tier without resubmitting a downgraded request', async () => {
  let calls = 0;
  const result = await refinePosterPrompt(
    input,
    config,
    async (_url, options) => {
      calls++;
      assert.equal(JSON.parse(options.body).service_tier, 'fast');
      const body = await completed().json();
      return Response.json({ ...body, service_tier: 'default' });
    },
  );
  assert.equal(calls, 1);
  assert.equal(result.diagnostic.requestedServiceTier, 'fast');
  assert.equal(result.diagnostic.serviceTier, 'default');
});

test('missing credentials and invalid input cannot submit a request', async () => {
  let calls = 0;
  const transport = async () => {
    calls++;
    return completed();
  };
  await assert.rejects(
    refinePosterPrompt(input, { model: config.model }, transport),
    { status: 503 },
  );
  await assert.rejects(
    refinePosterPrompt(input, { ...config, serviceTier: 'invalid' }, transport),
    { status: 503 },
  );
  await assert.rejects(
    refinePosterPrompt(input, { ...config, serviceTier: 'default' }, transport),
    { status: 503 },
  );
  for (const invalid of [
    { brief: 'x'.repeat(10001) },
    { comments: ['x'.repeat(10000)] },
    { aspectRatio: 4 },
    { existingEvent: { title: 'x'.repeat(151), description: '' } },
    { originalityPlan: undefined },
    { originalityPlan: { ...input.originalityPlan, candidate: 0 } },
    { originalityPlan: { ...input.originalityPlan, candidate: 5 } },
    { originalityPlan: { ...input.originalityPlan, candidate: 1.5 } },
    { originalityPlan: { ...input.originalityPlan, emphasisIndex: 4 } },
    { originalityPlan: { ...input.originalityPlan, version: 'unknown' } },
  ])
    await assert.rejects(
      refinePosterPrompt({ ...input, ...invalid }, config, transport),
    );
  assert.equal(calls, 0);
});

test('each private candidate choice selects its complete concept after an identical model request', async () => {
  const concepts = Array.from({ length: 4 }, (_, index) => ({
    visualDirection: `${direction} Explore spatial relationship ${index + 1}.`,
    craftPlan: {
      ...craftPlan,
      concept: `Visual relationship ${index + 1} communicates the supplied event subject.`,
    },
  }));
  const requests = [];
  for (const candidate of [1, 2, 3, 4]) {
    const result = await refinePosterPrompt(
      {
        ...input,
        originalityPlan: { ...input.originalityPlan, candidate },
      },
      config,
      async (_url, options) => {
        requests.push(JSON.parse(options.body).input);
        return completedProposal({
          lettering: ['ليلة تجمعنا'],
          concepts,
        });
      },
    );
    assert.equal(result.direction, concepts[candidate - 1].visualDirection);
    assert.deepEqual(result.craftPlan, concepts[candidate - 1].craftPlan);
    assert.equal(result.diagnostic.conceptSet.selectedIndex, candidate - 1);
    assert.equal(result.diagnostic.originality.candidate, candidate);
  }
  assert.equal(requests.length, 4);
  for (const request of requests) assert.deepEqual(request, requests[0]);
});

test('missing or wrong concept counts fail without selecting a partial response or retrying', async () => {
  const concept = { visualDirection: direction, craftPlan };
  for (const concepts of [
    undefined,
    null,
    {},
    [],
    [concept],
    Array(3).fill(concept),
    Array(5).fill(concept),
  ]) {
    let calls = 0;
    await assert.rejects(
      refinePosterPrompt(input, config, async () => {
        calls++;
        return completedProposal({ lettering: ['ليلة تجمعنا'], concepts });
      }),
      /validation/,
    );
    assert.equal(calls, 1);
  }
});

test('malformed unselected concepts invalidate the entire commission', async () => {
  for (const invalid of [
    null,
    {},
    { visualDirection: '', craftPlan },
    { visualDirection: direction, craftPlan: {} },
    { visualDirection: direction, craftPlan: { ...craftPlan, concept: '' } },
  ]) {
    const concepts = Array.from({ length: 4 }, () => ({
      visualDirection: direction,
      craftPlan,
    }));
    // The original plan selects index 2; a different entry is malformed.
    concepts[0] = invalid;
    let calls = 0;
    await assert.rejects(
      refinePosterPrompt(input, config, async () => {
        calls++;
        return completedProposal({ lettering: ['ليلة تجمعنا'], concepts });
      }),
      /validation/,
    );
    assert.equal(calls, 1);
  }
});

test('a missing or incomplete craft plan cannot become an image commission', async () => {
  for (const plan of [
    null,
    {},
    { ...craftPlan, concept: 'nice' },
    { ...craftPlan, headlineCase: 'lower' },
    { ...craftPlan, headlineTypography: undefined },
    { ...craftPlan, supportingMeasure: 'wide-centered' },
    { ...craftPlan, textSeparation: 'automatic-divider' },
    { ...craftPlan, readability: 'x'.repeat(351) },
  ]) {
    let calls = 0;
    await assert.rejects(
      refinePosterPrompt(input, config, async () => {
        calls++;
        return completed(direction, ['ليلة تجمعنا'], undefined, plan);
      }),
      /validation/,
    );
    assert.equal(calls, 1);
  }
});

test('empty, oversized and malformed direction outputs fail without a fallback or retry', async () => {
  for (const output of ['', 'x'.repeat(3501), null]) {
    let calls = 0;
    await assert.rejects(
      refinePosterPrompt(input, config, async () => {
        calls++;
        return completed(output);
      }),
      /validation/,
    );
    assert.equal(calls, 1);
  }
});

test('upstream failures retain transport diagnostics and never retry a generation', async () => {
  let calls = 0;
  await assert.rejects(
    refinePosterPrompt(input, config, async () => {
      calls++;
      return Response.json(
        { error: { message: 'Upstream unavailable' } },
        { status: 503, headers: { 'x-request-id': 'failed-request' } },
      );
    }),
    (error) =>
      error.status === 503 && error.diagnostics.requestId === 'failed-request',
  );
  assert.equal(calls, 1);
});

function mockRequestClock(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(AbortSignal, 'timeout', (ms) => {
    const controller = new AbortController();
    setTimeout(
      () =>
        controller.abort(new DOMException('Request timed out', 'TimeoutError')),
      ms,
    );
    return controller.signal;
  });
}

test('a prompt that takes longer than one minute completes without resubmission', async (t) => {
  mockRequestClock(t);
  let calls = 0;
  const pending = refinePosterPrompt(input, config, async (_url, options) => {
    calls++;
    return new Promise((resolve, reject) => {
      options.signal.addEventListener(
        'abort',
        () => reject(options.signal.reason),
        {
          once: true,
        },
      );
      setTimeout(() => resolve(completed()), 90000);
    });
  });
  t.mock.timers.tick(90000);
  const result = await pending;
  assert.ok(result.direction.startsWith(direction));
  assert.deepEqual(result.lettering, ['ليلة تجمعنا', 'السبت ١٣ مارس']);
  assert.equal(calls, 1);
});

test('a stalled prompt still times out within the job lease without retrying', async (t) => {
  mockRequestClock(t);
  let calls = 0;
  let signal;
  const pending = refinePosterPrompt(input, config, async (_url, options) => {
    calls++;
    signal = options.signal;
    return new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), {
        once: true,
      });
    });
  });
  const rejected = assert.rejects(pending, (error) => {
    assert.equal(error.status, 504);
    assert.equal(error.diagnostics.httpStatus, 504);
    assert.equal(error.diagnostics.model, config.model);
    return true;
  });
  t.mock.timers.tick(179999);
  assert.equal(signal.aborted, false);
  t.mock.timers.tick(1);
  await rejected;
  assert.equal(signal.aborted, true);
  assert.equal(calls, 1);
});

test('sparse event wording is grounded in the user brief, including S&P and location', async () => {
  const brief = 's&p500 networking event in edmonton alberta';
  const lettering = ['S&P 500', 'NETWORKING EVENT', 'EDMONTON ALBERTA'];
  const result = await refinePosterPrompt(
    { ...input, brief },
    config,
    async () => completed(direction, lettering),
  );
  assert.deepEqual(result.lettering, lettering);
});

test('invented logistics, slogans, translated copy and lost Arabic dots are rejected before image generation', async () => {
  for (const extra of [
    'Sunday, 12 October',
    'Borcelle Conference Building',
    'Connect. Learn. Grow.',
    'Community evening',
    'ليلة تجمعتا',
  ]) {
    let calls = 0;
    await assert.rejects(
      refinePosterPrompt(input, config, async () => {
        calls++;
        return completed(direction, ['ليلة تجمعنا', extra]);
      }),
      (error) =>
        error.status === 502 &&
        /supplied text/.test(error.message) &&
        error.diagnostics.requestId === 'test-request',
    );
    assert.equal(calls, 1);
  }
});

test('source-image and attachment wording stays with the image model, never guessed from stale event text', async () => {
  for (const flags of [{ hasSource: true }, { hasAttachments: true }]) {
    const request = {
      ...input,
      ...flags,
      existingEvent: { title: 'Old name', description: 'Old venue' },
    };
    const result = await refinePosterPrompt(request, config, async () =>
      completed(direction, null),
    );
    assert.equal(result.lettering, null);
    await assert.rejects(
      refinePosterPrompt(request, config, async () =>
        completed(direction, ['ليلة تجمعنا']),
      ),
      /supplied text/,
    );
  }
  await assert.rejects(
    refinePosterPrompt(input, config, async () => completed(direction, null)),
    /supplied text/,
  );
});

test('preserved attachment style overrides generic craft specificity for every concept without guessing source features', async () => {
  const brief =
    'Use the attached poster. Keep its artwork, colors and visual style. Replace the date with 17 October.';
  const comments = ['Keep the source lettering treatment.'];
  await refinePosterPrompt(
    { ...input, brief, comments, hasAttachments: true },
    config,
    async (_url, options) => {
      const body = JSON.parse(options.body);
      const sent = JSON.parse(body.input[0].content[0].text);
      assert.equal(sent.request.brief, brief);
      assert.deepEqual(sent.request.comments, comments);
      assert.match(body.instructions, /ATTACHMENT VISUAL AUTHORITY/);
      assert.match(
        body.instructions,
        /In EVERY concept's visualDirection and craftPlan/,
      );
      assert.match(
        body.instructions,
        /headlineTypography and typeAndLayout must preserve source letterform family, weight, proportions and treatment/,
      );
      assert.match(
        body.instructions,
        /paletteAndSurface must preserve source colors and surface when requested/,
      );
      assert.match(
        body.instructions,
        /override the generic demand to choose new specific typography/,
      );
      assert.ok(
        body.instructions.indexOf('ATTACHMENT VISUAL AUTHORITY') >
          body.instructions.indexOf('Return a compact craftPlan'),
      );
      assert.equal(body.text.format.schema.properties.concepts.minItems, 4);
      return completed(direction, null);
    },
  );
});

test('attachment authority is conditional on preserved properties and keeps explicit new treatments authoritative', async () => {
  await refinePosterPrompt(
    {
      ...input,
      hasAttachments: true,
      brief:
        'Keep the attached sculpture but reinterpret the poster in flat vector illustration with a green field and bold sans lettering.',
    },
    config,
    async (_url, options) => {
      const body = JSON.parse(options.body);
      assert.match(
        body.instructions,
        /Explicit requests for a new treatment or a specific amendment take precedence/,
      );
      assert.match(
        body.instructions,
        /preserving an artwork's identity alone does not freeze unrelated layout/,
      );
      assert.match(
        JSON.parse(body.input[0].content[0].text).request.brief,
        /flat vector illustration/,
      );
      return completed(direction, null);
    },
  );
});

test('ordinary fresh briefs and source-only new ideas receive no attachment style lock', async () => {
  for (const hasSource of [false, true]) {
    await refinePosterPrompt(
      {
        ...input,
        hasSource,
        brief: hasSource
          ? 'NEW IDEA: Invent a fresh visual direction, preserving the current words.'
          : input.brief,
      },
      config,
      async (_url, options) => {
        const body = JSON.parse(options.body);
        assert.doesNotMatch(body.instructions, /ATTACHMENT VISUAL AUTHORITY/);
        assert.match(
          body.instructions,
          /hasSource accompanies a request for a NEW idea, so originate a fresh visual concept/,
        );
        return completed(direction, hasSource ? null : ['ليلة تجمعنا']);
      },
    );
  }
});

test('explicit text-free artwork can use an empty lettering list', async () => {
  const result = await refinePosterPrompt(
    { ...input, brief: 'Abstract event artwork with no text' },
    config,
    async () => completed(direction, []),
  );
  assert.deepEqual(result.lettering, []);
});

test('delegated writing is separate from protected source lettering, including Arabic', async () => {
  const authoredCopy = ['أفكارك تستحق أن تُرى'];
  const result = await refinePosterPrompt(input, config, async () =>
    completed(direction, ['ليلة تجمعنا', 'السبت ١٣ مارس'], authoredCopy),
  );
  assert.equal(result.copyMode, 'compose');
  assert.deepEqual(result.authoredCopy, authoredCopy);
  assert.deepEqual(result.lettering, ['ليلة تجمعنا', 'السبت ١٣ مارس']);
  await assert.rejects(
    refinePosterPrompt(input, config, async () =>
      completed(direction, ['Invented source wording'], authoredCopy),
    ),
    /supplied text/,
  );
  // The commission decides writing permission; verbatim forbids authored copy.
  await assert.rejects(
    refinePosterPrompt(input, config, async () =>
      completedProposal({
        copyMode: 'verbatim',
        lettering: ['ليلة تجمعنا'],
        authoredCopy,
        concepts: Array.from({ length: 4 }, () => ({
          visualDirection: direction,
          craftPlan,
        })),
      }),
    ),
    /supplied text/,
  );
});

test('delegated writing with images never pretends to transcribe the source', async () => {
  const result = await refinePosterPrompt(
    { ...input, hasAttachments: true },
    config,
    async () =>
      completed(direction, null, ['A supplied-text-grounded headline']),
  );
  assert.equal(result.lettering, null);
  assert.deepEqual(result.authoredCopy, ['A supplied-text-grounded headline']);
});

const jummah =
  'I want you to make a poster for the jummah prayer times this week, the first one will be at 1 pm second one at 2 and third one at 3 and all of them are in Education gym and give the poster a realism islamic vibe';
const titlePlan = { ...craftPlan, headlineCase: 'title' };

test('a stated meridiem carries to bare hours in the same series without inventing others', async () => {
  const lettering = [
    'Jummah Prayer Times',
    'This Week',
    'Education Gym',
    '1 PM',
    '2 PM',
    '3 PM',
  ];
  const result = await refinePosterPrompt(
    { ...input, brief: jummah },
    config,
    async () => completed(direction, lettering, undefined, titlePlan),
  );
  assert.deepEqual(result.lettering, lettering);
  for (const extra of ['2 AM', '4 PM', '2:30 PM'])
    await assert.rejects(
      refinePosterPrompt({ ...input, brief: jummah }, config, async () =>
        completed(
          direction,
          ['Jummah Prayer Times', extra],
          undefined,
          titlePlan,
        ),
      ),
      /supplied text/,
    );
  // Without any stated meridiem, a bare hour cannot gain one.
  await assert.rejects(
    refinePosterPrompt(
      { ...input, brief: 'Jummah prayer at 1, 2 and 3 in Education gym' },
      config,
      async () => completed(direction, ['1 PM'], undefined, titlePlan),
    ),
    /supplied text/,
  );
});

test('Title Case applies to the headline; supporting lines keep source casing with capital AM/PM', async () => {
  const lowercase = [
    'jummah prayer times',
    'this week',
    'Education gym',
    '1 pm',
    'www.irsal.ai',
  ];
  const title = await refinePosterPrompt(
    { ...input, brief: jummah + ' www.irsal.ai' },
    config,
    async () => completed(direction, lowercase, undefined, titlePlan),
  );
  assert.deepEqual(title.lettering, [
    'Jummah Prayer Times',
    'this week',
    'Education gym',
    '1 PM',
    'www.irsal.ai',
  ]);
  const source = await refinePosterPrompt(
    { ...input, brief: jummah + ' www.irsal.ai' },
    config,
    async () => completed(direction, lowercase),
  );
  assert.deepEqual(source.lettering, lowercase);
});

test('a stated date, time and place print from the saved event facts, and nothing else is accepted', async () => {
  const brief = "Zack & Ashley's Wedding Nove 10 6pm until 10pm @ Burj Khalifa";
  const eventFacts = { date: 'Tuesday 10 November', time: '6–10 PM', place: 'Burj Khalifa' };
  const clean = ["Zack & Ashley's Wedding", 'Tuesday 10 November', '6–10 PM', 'Burj Khalifa'];
  const result = await refinePosterPrompt(
    { ...input, brief, eventFacts },
    config,
    async (_url, options) => {
      const body = JSON.parse(options.body);
      const sent = JSON.parse(body.input[0].content[0].text);
      assert.deepEqual(sent.request.eventFacts, eventFacts);
      assert.match(body.instructions, /print each present eventFacts entry instead of the user's spelling/);
      assert.match(body.instructions, /each included only because the organizer's own words state it/);
      return completed(direction, clean);
    },
  );
  assert.deepEqual(result.lettering, clean);
  for (const invented of [['Wednesday 11 November'], ['6–11 PM'], ['10 November 2026']])
    await assert.rejects(
      refinePosterPrompt({ ...input, brief, eventFacts }, config, async () => completed(direction, invented)),
      /wording did not match/,
    );
  await assert.rejects(
    refinePosterPrompt({ ...input, brief }, config, async () => completed(direction, clean)),
    /wording did not match/,
    'without saved facts the clean date is not a permitted source',
  );
});

test('separately stated prayer times can share a display line, including a follow-up request', async () => {
  const brief =
    "I want to make a poster for this friday's jummah prayers @ Education Gym, theres going to be 2 prayers this week and the first one is going to occur at 1pm by Speaker One and second one at 2pm with Speaker Two.";
  const eventFacts = {
    name: 'Jummah Prayers',
    date: 'Friday 6 November',
    time: '1 PM',
    place: 'Education Gym',
  };
  for (const request of [
    { brief },
    {
      brief: 'Why not?',
      conversation: {
        messages: [{ role: 'user', text: brief }],
        omittedMessages: 0,
      },
    },
  ]) {
    for (const separator of [' · ', ' • ', ' / ', ' | ', ', ']) {
      const lettering = [
        'Jummah Prayers',
        'Friday 6 November',
        `1 PM${separator}2 PM`,
        'Education Gym',
      ];
      const result = await refinePosterPrompt(
        { ...input, ...request, eventFacts },
        config,
        async () => completed(direction, lettering),
      );
      assert.deepEqual(result.lettering, lettering);
    }
  }
});

test('a time list cannot invent hours, meridiems, ranges or joined non-time wording', async () => {
  for (const [brief, line] of [
    ['Prayers at 1pm and 2pm', '1 PM · 3 PM'],
    ['Prayers at 1pm and 2pm', '1 PM · 2 AM'],
    ['Prayers at 1pm and 12pm', '1 PM · 2 PM'],
    ['Prayers at 1pm and 12:30pm', '1 PM · 2:30 PM'],
    ['Prayers at 1pm and 2.12pm', '1 PM · 12 PM'],
    ['Prayers at 1pm and 2pm:30', '1 PM · 2 PM'],
    ['Prayers at 1pm and 2pm.30', '1 PM · 2 PM'],
    ['Prayers at 1pm and 2pm', '1 PM–2 PM'],
    ['Prayers at 1pm and 2pm', '1 PM · 2 PM · Free entry'],
    ['Free parking and paid entry', 'Free · entry'],
  ]) {
    await assert.rejects(
      refinePosterPrompt({ ...input, brief }, config, async () =>
        completed(direction, [line]),
      ),
      /wording did not match/,
      line,
    );
  }
});
