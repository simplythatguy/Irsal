import test from 'node:test';
import assert from 'node:assert/strict';
import { blankCampaign } from '../lib/document.ts';
import {
  prepareDirectDesignEdit,
  directDesignEdit,
} from '../lib/direct-design-edit.ts';
import {
  reconcileEventContent,
  eventFingerprint,
} from '../lib/event-content.ts';

function fixture() {
  const campaign = blankCampaign();
  campaign.event.title = 'Evening Meetup';
  campaign.event.date = 'September 14';
  campaign.event.description = 'Join Evening Meetup on September 14.';
  const title = {
    id: 'title',
    type: 'text',
    role: 'title',
    name: 'Title',
    text: 'Evening Meetup',
    lineBreaks: [],
    color: '#111111',
    font: 'modern',
    fontSize: 0.075,
    minFontSize: 0.075,
    x: 0.1,
    y: 0.22,
    width: 0.8,
    height: 0.2,
  };
  campaign.document.layers = [
    title,
    {
      ...title,
      id: 'date',
      name: 'Date',
      role: 'details',
      text: 'September 14',
      fontSize: 0.04,
      minFontSize: 0.04,
      y: 0.55,
    },
  ];
  campaign.document.background = '#FFFFFF';
  campaign.document.overrides = Object.fromEntries(
    ['story', 'square', 'landscape', 'print'].map((format, i) => [
      format,
      campaign.document.layers.map((layer) => ({
        ...structuredClone(layer),
        x: 0.1 + i * 0.01,
      })),
    ]),
  );
  return campaign;
}
const measure = (text, _layer, size) => ({
  width: text.length * size * 0.5,
  ascent: size * 0.75,
  descent: size * 0.2,
});
const checks = { loadFonts: async () => {}, measure, contrast: async () => [] };

test('one prepared poster retains the native edit shortcut without generating unused sizes', async () => {
  const source = fixture();
  source.document.overrides = {};
  source.document.preparedFormats = ['portrait'];
  const visited = [];
  const result = await directDesignEdit(
    source,
    'Replace "September 14" with "September 21".',
    {
      ...checks,
      contrast: async (_doc, format) => {
        visited.push(format);
        return [];
      },
    },
  );
  assert.ok(result);
  assert.deepEqual(result.formats, ['portrait']);
  assert.deepEqual(visited, ['portrait']);
  assert.deepEqual(result.document.overrides, {});
});

test('precise corrections preserve all format geometry and update caption facts at the existing save boundary', async () => {
  const source = fixture(),
    before = structuredClone(source);
  const checked = [];
  const edit = await directDesignEdit(
    source,
    'Replace "September 14" with "September 21".',
    {
      ...checks,
      contrast: async (_doc, format) => {
        checked.push(format);
        return [];
      },
    },
  );
  assert.ok(edit);
  assert.equal(checked.length, 5);
  assert.deepEqual(source, before);
  const expected = structuredClone(source.document);
  for (const group of [expected.layers, ...Object.values(expected.overrides)])
    group.find((layer) => layer.id === 'date').text = 'September 21';
  assert.deepEqual(edit.document, expected);
  const saved = reconcileEventContent(source, {
    ...source,
    document: edit.document,
  });
  assert.equal(saved.event.date, 'September 21');
  assert.match(saved.event.description, /September 21/);
  assert.notEqual(eventFingerprint(saved), eventFingerprint(source));
});

test('explicit title wording and text colors target editable type with no creative reinterpretation', async () => {
  const source = fixture();
  assert.equal(
    prepareDirectDesignEdit(source, 'Change the title to “Morning Meetup”')
      .document.layers[0].text,
    'Morning Meetup',
  );
  for (const brief of [
    'Make the title black',
    'Set the headline color to #111111',
    'Change the title colour to #111111',
  ]) {
    const edit = await directDesignEdit(source, brief, checks);
    assert.ok(edit, brief);
    assert.equal(edit.document.layers[0].text, source.document.layers[0].text);
    assert.equal(
      edit.document.layers[0].color,
      brief.endsWith('black') ? '#000000' : '#111111',
    );
  }
});

test('compound, ambiguous, partial-word and unsupported requests always fall back', () => {
  const source = fixture();
  for (const brief of [
    'Replace "September 14" with "September 21" and make the image brighter',
    'Make the title black and move it left',
    'Do not make the title black',
    'Make it more premium',
    'Replace "Meet" with "Greet"',
    'Replace "September 14" with "Next Saturday morning"',
    'Change the title to "Morning Meetup" only in the story',
    'Replace "absent" with "different"',
  ])
    assert.equal(prepareDirectDesignEdit(source, brief), null, brief);
  source.document.layers.push({
    ...source.document.layers[0],
    id: 'second-title',
  });
  assert.equal(prepareDirectDesignEdit(source, 'Make the title black'), null);
  assert.equal(
    prepareDirectDesignEdit(source, 'Replace "Evening" with "Morning"'),
    null,
  );
});

test('locks, hidden layers, recovery, attachments and incomplete sizes cannot use the fast path', () => {
  for (const mutate of [
    (c) => {
      c.document.overrides.story[1].locked = true;
    },
    (c) => {
      c.document.overrides.square[1].hidden = true;
    },
    (c) => {
      c.document.overrides.square[1].text = 'Different authored wording';
    },
    (c) => {
      delete c.document.overrides.landscape;
    },
    (c) => {
      c.document.customSize = { width: 1200, height: 800 };
    },
    (c) => {
      c.generation = { recovery: { kind: 'completion' } };
    },
    (c) => {
      c.attachments = [{ url: '/api/assets/new-image' }];
    },
  ]) {
    const source = fixture();
    mutate(source);
    assert.equal(
      prepareDirectDesignEdit(
        source,
        'Replace "September 14" with "September 21"',
      ),
      null,
    );
  }
});

test('overflow, bad contrast, unavailable fonts and failed pixel checks cannot be marked ready', async () => {
  const source = fixture();
  assert.equal(
    await directDesignEdit(
      source,
      `Change the title to "${'W'.repeat(100)} Meetup"`,
      checks,
    ),
    null,
  );
  assert.equal(
    await directDesignEdit(source, 'Make the title white', {
      ...checks,
      contrast: async (_doc, format) =>
        format === 'landscape' ? ['Unreadable title'] : [],
    }),
    null,
  );
  assert.equal(
    await directDesignEdit(source, 'Make the title black', {
      ...checks,
      loadFonts: async () => {
        throw new Error('Font unavailable');
      },
    }),
    null,
  );
  assert.equal(
    await directDesignEdit(source, 'Make the title black', {
      ...checks,
      contrast: async () => {
        throw new Error('Image unavailable');
      },
    }),
    null,
  );
});
