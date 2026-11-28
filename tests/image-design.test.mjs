import test from 'node:test';
import assert from 'node:assert/strict';
import {
  imageDocument,
  imageOutputSize,
  requestsNewPoster,
  imageDesignPrompt,
} from '../lib/image-design.ts';
import {
  canvasImageKey,
  commentsForCanvas,
  normalizedPoint,
  canSendImageRequest,
} from '../lib/image-comments.ts';
import { blankCampaign } from '../lib/document.ts';
import { campaignSchema } from '../lib/validation.ts';
import { canApplyDesignResult } from '../lib/design-recovery.ts';

const document = imageDocument(
  '/api/assets/aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
  'portrait',
);
const canvas = { id: 'main', name: 'Poster', format: 'portrait', document };
const comment = {
  id: 'dddddddd-dddd-4ddd-addd-dddddddddddd',
  canvasId: 'main',
  sourceKey: canvasImageKey(canvas),
  point: { x: 0.5, y: 0.3 },
  text: 'Make this orange',
};

test('new-image craft defaults follow references and precede exact lettering, while edits and formats preserve their scope', () => {
  const input = {
    brief: 'Print hello in lowercase on cream paper with a divider line.',
    editing: false,
    format: 'portrait',
    document,
    comments: [],
    annotated: false,
    hasSource: false,
    referenceDirection: 'CURATED TEST REFERENCE',
    lettering: ['hello'],
    craftPlan: {
      concept: 'A tactile paper composition for a single source word.',
      typeAndLayout:
        'An expressive small headline, with no invented supporting copy.',
      headlineTypography:
        'Fine modulated serif strokes echo the delicate paper texture.',
      paletteAndSurface:
        'Use the requested cream paper with visible fibers and dark ink.',
      readability:
        'Keep the lettering in a quiet area with strong immediate contrast.',
      referenceUse:
        'Borrow the material care, without importing any reference wording.',
      headlineCase: 'source',
      supportingMeasure: 'no-supporting-copy',
      textSeparation: 'user-requested-rule',
    },
  };
  const prompt = imageDesignPrompt(input);
  assert.ok(
    prompt.indexOf('POSTER CRAFT DEFAULTS') >
      prompt.indexOf('CURATED TEST REFERENCE'),
  );
  assert.ok(
    prompt.indexOf('FINAL LETTERING CONTRACT') >
      prompt.indexOf('RESOLVED CRAFT PLAN'),
  );
  assert.ok(
    prompt.indexOf('RESOLVED CRAFT PLAN') >
      prompt.indexOf('CURATED TEST REFERENCE'),
  );
  assert.match(
    prompt,
    /Include only the text-separation rule explicitly requested/,
  );
  assert.match(prompt, /There is no supporting copy to add/);
  assert.match(prompt, /explicit style, color, casing/);
  assert.match(prompt, /\["hello"\]/);
  for (const override of [
    { editing: true },
    { adapting: true, hasSource: true },
  ])
    assert.equal(
      imageDesignPrompt({ ...input, ...override }).includes(
        'POSTER CRAFT DEFAULTS',
      ),
      false,
    );
});

test('image output includes the whole poster with no native text reconstruction', () => {
  const saved = campaignSchema.parse({
    ...blankCampaign(),
    document,
    imageComments: [comment],
  });
  assert.equal(saved.document.renderMode, 'image');
  assert.equal(saved.document.layers.length, 1);
  assert.equal(saved.document.layers[0].type, 'image');
  assert.deepEqual(saved.document.preparedFormats, ['portrait']);
  assert.deepEqual(saved.imageComments, [comment]);
  assert.equal(
    canvasImageKey({ ...canvas, document: saved.document }),
    canvasImageKey(canvas),
  );
});

test('portrait, wide and custom sizes meet Runware limits without changing requested proportions', () => {
  for (const [width, height] of [
    [1080, 1350],
    [1080, 1920],
    [1920, 1080],
    [1000, 1000],
    [3000, 1000],
    [1000, 3000],
    [223, 511],
  ]) {
    const [w, h] = imageOutputSize(width, height).split('x').map(Number);
    assert.ok(w % 16 === 0 && h % 16 === 0);
    assert.ok(w / h >= 1 / 3 && w / h <= 3);
    assert.ok(Math.max(w, h) <= 3840 && w * h <= 8294400 && w * h >= 655360);
    assert.ok(Math.abs(w / h - width / height) / (width / height) < 0.01);
  }
  for (const [w, h] of [
    [0, 1000],
    [4000, 1000],
    [1000, 4000],
    [NaN, 1000],
  ])
    assert.throws(() => imageOutputSize(w, h));
});

test('new-idea intent stays separate from ordinary edits', () => {
  for (const text of [
    'Create a completely different poster idea for this event.',
    'A new design please',
    'start from scratch',
    'start over',
    'Generate a completely different style: pastel paper-cut collage',
    'Give me a new visual style for the whole poster',
    'Switch the overall style to brutalist',
    'Reimagine this entire poster',
    'I want another style',
    'Something entirely different please',
    'تصميم جديد',
  ])
    assert.equal(requestsNewPoster(text), true, text);
  for (const text of [
    'Make the text bigger',
    'Give the background a different color',
    'Add a new date',
    "Don't create a new poster, just change the logo",
    'do not make a different design',
    'Change the title to a completely different style',
    'Try another style for the logo',
    'Use a different typography style',
    'Remove the words "a new design"',
  ])
    assert.equal(requestsNewPoster(text), false, text);
});

test('latest edit instructions override historical style and assistant status messages', () => {
  const brief =
    "Don't keep the old font. Change the title to a thin handwritten script.";
  const prompt = imageDesignPrompt({
    brief,
    editing: true,
    format: 'portrait',
    document,
    comments: [],
    annotated: false,
    hasSource: true,
    history: [
      { role: 'user', text: 'Use a heavy serif title' },
      {
        role: 'assistant',
        text: 'Provider timed out. Preserve the previous image.',
      },
      { role: 'user', text: brief },
    ],
  });
  assert.ok(prompt.includes(brief));
  assert.equal(prompt.split(brief).length, 2, 'current request appears once');
  assert.doesNotMatch(prompt, /Provider timed out/);
  assert.match(
    prompt,
    /preserving its words does not mean preserving its appearance/,
  );
  assert.match(prompt, /erase the entire named or selected item/);
  assert.match(prompt, /Ignore any old instruction that conflicts/);
});

test('a completely new style does not inherit historical art direction', () => {
  const prompt = imageDesignPrompt({
    brief: 'Generate a completely different style: a pastel collage',
    editing: false,
    format: 'portrait',
    document,
    comments: [],
    annotated: false,
    hasSource: true,
    history: [
      { role: 'user', text: 'Use a dark brown field and an orange sun' },
    ],
  });
  assert.doesNotMatch(prompt, /dark brown field/);
  assert.match(prompt, /NOT a style or layout reference/);
  assert.match(prompt, /pastel collage/);
});

test('refinement is subordinate to verbatim wording and never enters ordinary edits', () => {
  const brief =
    'Only print: ليلة تجمعنا / السبت ١٣ مارس. Green and cream, no photographs.';
  const refinedDirection =
    'A type-led composition with a legible headline and calm open space.';
  const input = {
    brief,
    refinedDirection,
    format: 'portrait',
    document,
    comments: [comment],
    annotated: false,
    hasSource: true,
  };
  const prompt = imageDesignPrompt({ ...input, editing: false });
  assert.ok(prompt.includes(brief));
  assert.equal(prompt.split(brief).length, 2);
  assert.ok(prompt.indexOf(refinedDirection) < prompt.indexOf(brief));
  assert.match(
    prompt,
    /original request, numbered comments and the user's own references take precedence/,
  );
  assert.match(prompt, /Make this orange/);
  assert.doesNotMatch(
    imageDesignPrompt({ ...input, editing: true }),
    /REFINED VISUAL BRIEF|type-led composition/,
  );
});

test('sparse supplied lettering closes the prompt after curated reference instructions', () => {
  const lettering = ['s&p500', 'networking event', 'in edmonton alberta'];
  const input = {
    brief: 's&p500 networking event in edmonton alberta',
    editing: false,
    format: 'portrait',
    document,
    comments: [],
    annotated: false,
    hasSource: false,
    refinedDirection:
      'Interlocking engraved paper bands frame the supplied lettering.',
    referenceDirection:
      'CURATED REFERENCES: a dense composition and calendar row.',
    lettering,
  };
  const prompt = imageDesignPrompt(input);
  assert.ok(prompt.includes(JSON.stringify(lettering)));
  assert.ok(
    prompt.indexOf('FINAL LETTERING CONTRACT') >
      prompt.indexOf(input.referenceDirection),
  );
  assert.match(
    prompt,
    /Use the actual references to ground its quality/,
  );
  assert.match(prompt, /Print nothing else/);
  assert.match(
    prompt,
    /Missing dates, times, venues, prices, websites, slogans, sponsors and CTAs are intentionally absent/,
  );
  assert.doesNotMatch(
    imageDesignPrompt({ ...input, editing: true }),
    /FINAL LETTERING CONTRACT/,
  );
});

test('text-free requests and unseen user images have distinct lettering contracts', () => {
  const input = {
    brief: 'Abstract art without lettering',
    editing: false,
    format: 'portrait',
    document,
    comments: [],
    annotated: false,
    hasSource: false,
  };
  assert.match(imageDesignPrompt({ ...input, lettering: [] }), /Print no text/);
  const source = imageDesignPrompt({
    ...input,
    hasSource: true,
    lettering: null,
  });
  assert.match(
    source,
    /source poster's wording and the current user's explicit text amendments/,
  );
  assert.match(
    source,
    /Never take wording, logos, dates, times or venues from CURATED craft references/,
  );
  assert.doesNotMatch(
    source,
    /complete supplied wording to print is this JSON list/,
  );
  assert.doesNotMatch(imageDesignPrompt(input), /FINAL LETTERING CONTRACT/);
});

test('comment positions are zoom independent, saved per image, and blank crops need a message', () => {
  assert.deepEqual(
    normalizedPoint(300, 350, { left: 100, top: 150, width: 400, height: 400 }),
    { x: 0.5, y: 0.5 },
  );
  assert.deepEqual(commentsForCanvas([comment], canvas), [comment]);
  assert.deepEqual(
    commentsForCanvas([comment], { ...canvas, id: 'second' }),
    [],
  );
  assert.deepEqual(
    commentsForCanvas([comment], {
      ...canvas,
      document: imageDocument(
        '/api/assets/bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb',
        'portrait',
      ),
    }),
    [],
  );
  assert.equal(canSendImageRequest('', [comment]), true);
  assert.equal(canSendImageRequest(' ', [{ ...comment, text: '' }]), false);
  assert.equal(
    canSendImageRequest('Fix the highlighted area', [{ ...comment, text: '' }]),
    true,
  );
  assert.equal(canSendImageRequest('a'.repeat(10000), [comment]), false);
});

test('editing prompt preserves lettering and binds numbered notes to original and cropped references', () => {
  const prompt = imageDesignPrompt({
    brief: 'Make these changes',
    editing: true,
    format: 'portrait',
    document,
    comments: [
      {
        ...comment,
        points: [
          { x: 0.1, y: 0.2 },
          { x: 0.3, y: 0.2 },
          { x: 0.3, y: 0.4 },
        ],
        cropUrl: '/api/assets/crop',
      },
    ],
    annotated: true,
    hasSource: true,
  });
  assert.match(prompt, /FIRST reference image/);
  assert.match(prompt, /Existing lettering is part of the image: keep it/);
  assert.match(prompt, /SECOND reference is an annotated guide/);
  assert.match(prompt, /"detailReference":3/);
  assert.match(prompt, /never just a crop/);
  assert.match(prompt, /Do not add comment pins/);
});

test('a completed request cannot overwrite the image under newly queued comments', () => {
  const source = {
    ...blankCampaign(),
    id: 'design-1',
    document,
    activeCanvasId: 'main',
  };
  assert.equal(canApplyDesignResult(source, structuredClone(source)), true);
  assert.equal(
    canApplyDesignResult(source, { ...source, imageComments: [comment] }),
    false,
  );
  assert.equal(
    canApplyDesignResult(source, {
      ...source,
      imageComments: [{ ...comment, canvasId: 'other' }],
    }),
    true,
  );
});

test('the final lettering contract protects explicit and authentic casing before permitting unlocked variation', () => {
  for (const [brief, lettering] of [
    ['Print exactly "small wonders" in lowercase.', ['small wonders']],
    ['Keep the exact mixed case "eBay" and acronym "NASA".', ['eBay', 'NASA']],
    [
      'Print "Visit" and the supplied URL unchanged.',
      ['Visit', 'example.com/MixedCase'],
    ],
    ['An open house poster with expressive type.', ['Open House']],
  ]) {
    const prompt = imageDesignPrompt({
      brief,
      lettering,
      editing: false,
      format: 'portrait',
      document,
      comments: [],
      annotated: false,
      hasSource: false,
    });
    const final = prompt.slice(prompt.indexOf('FINAL LETTERING CONTRACT'));
    assert.ok(final.includes(JSON.stringify(lettering)));
    assert.match(
      final,
      /preserves casing required by explicit exact-case, lowercase or uppercase instructions, source-image wording, authentic brand names, acronyms and URLs/,
    );
    assert.match(
      final,
      /Print each entry with exactly the capitalization listed/,
    );
    assert.match(final, /Do not lowercase listed capitals/);
    assert.doesNotMatch(
      final,
      /Capitalization, line breaks and typographic spacing may adapt/,
    );
    assert.match(
      final,
      /Line breaks and typographic spacing may adapt without changing words/,
    );
    assert.match(final, /Print nothing else/);
  }
});

test('casing authority leaves source excerpts and delegated authored copy untouched', () => {
  const lettering = ['eBay', 'NASA', 'مرحبا', 'example.com/MixedCase'];
  const authoredCopy = ['Small ideas. Real impact.'];
  const prompt = imageDesignPrompt({
    brief:
      'Write a short headline while keeping the supplied names and URL exact.',
    lettering,
    authoredCopy,
    copyMode: 'compose',
    editing: false,
    format: 'portrait',
    document,
    comments: [],
    annotated: false,
    hasSource: false,
  });
  const final = prompt.slice(prompt.indexOf('FINAL LETTERING CONTRACT'));
  assert.ok(final.includes(JSON.stringify([...authoredCopy, ...lettering])));
  assert.match(
    final,
    /Print each entry with exactly the capitalization listed/,
  );
});

test('empty, source-image, edit and format contracts do not acquire permission to change casing', () => {
  const input = {
    brief: 'Preserve the source wording.',
    editing: false,
    format: 'portrait',
    document,
    comments: [],
    annotated: false,
    hasSource: false,
  };
  for (const overrides of [
    { brief: 'No text anywhere.', lettering: [] },
    { hasSource: true, lettering: null },
    {
      hasSource: true,
      lettering: null,
      authoredCopy: ['A delegated headline'],
      copyMode: 'compose',
    },
    { hasSource: true, editing: true, lettering: ['Existing Words'] },
    { hasSource: true, adapting: true, lettering: ['Existing Words'] },
  ]) {
    const prompt = imageDesignPrompt({ ...input, ...overrides });
    assert.doesNotMatch(prompt, /may capitalization adapt/);
    assert.doesNotMatch(
      prompt,
      /Capitalization, line breaks and typographic spacing may adapt/,
    );
  }
  assert.match(imageDesignPrompt({ ...input, lettering: [] }), /Print no text/);
});
