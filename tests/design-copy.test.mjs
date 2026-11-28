import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleDocument } from '../lib/document.ts';
import { applyEdit } from '../lib/design-engine.ts';
import { contentIssues } from '../lib/design-content.ts';
import { unsupportedCurrencyAmounts } from '../lib/currency-amounts.ts';
import {
  assemblePlan,
  assembleStudyPlan,
  assembleEdit,
  copyEditIssues,
  posterCopySchema,
  posterCopyIssues,
  directionPlanSchema,
  copyEditSchema,
  designEditSchema,
} from '../lib/design-copy.ts';

const event = {
  title: 'A new invitation',
  organizer: '',
  date: '',
  time: '',
  venue: '',
  description: 'Full schedule and qualified sponsorship for captions.',
  website: '',
};

test('copy cannot manufacture a prize total; ordinary currency formatting remains valid', () => {
  const brief =
    'Grand prize $10,000. AI $5,000. Innovation $3,000. Design $2,000. Audience $1,000.';
  assert.match(
    contentIssues(
      brief,
      [{ text: 'Win a share of $21,000 in prizes.' }],
      event,
    ).join(' '),
    /21,000.*not|not supplied.*21,000/,
  );
  assert.deepEqual(unsupportedCurrencyAmounts(brief, '$10k grand prize'), []);
  assert.deepEqual(unsupportedCurrencyAmounts('€1.200,50', '€1,200.50'), []);
  assert.deepEqual(
    unsupportedCurrencyAmounts(
      'Tickets £12.50 or €12,50.',
      'Entry £12.50 or €12.50.',
    ),
    [],
  );
  assert.deepEqual(unsupportedCurrencyAmounts('Tickets £12.', 'Tickets £20.'), [
    '£20',
  ]);
});

test('focused poster copy cannot bury the invitation in one paragraph, while explicit programmes keep their detail', () => {
  const copy = {
    event,
    copy: [
      {
        id: 'details',
        role: 'details',
        text: 'Form a team and choose a problem, then design, build, test and pitch a working product. The weekend includes workshops, mentor sessions and a final demo showcase.',
      },
    ],
  };
  assert.equal(posterCopyIssues('Make an event invitation.', copy).length, 1);
  assert.deepEqual(
    posterCopyIssues('Include all details on the poster.', copy),
    [],
  );
  assert.deepEqual(
    posterCopyIssues('Make an event invitation.', {
      ...copy,
      copy: [
        {
          id: 'details',
          role: 'details',
          text: 'A 36-hour hackathon. First-time builders welcome.',
        },
      ],
    }),
    [],
  );
});

test('copy and design schemas keep words and visual choices in separate model outputs', () => {
  assert.deepEqual(Object.keys(posterCopySchema.shape).sort(), [
    'copy',
    'event',
  ]);
  const copy = posterCopySchema.parse({
    event,
    copy: [{ id: 'title', role: 'title', text: event.title }],
    artDirection: { typography: 'Unapproved copywriter font choice' },
  });
  assert.equal(copy.artDirection, undefined);
  assert.equal(directionPlanSchema.shape.copy, undefined);
  assert.equal(directionPlanSchema.shape.event, undefined);
  assert.equal(directionPlanSchema.shape.artDirection, undefined);
  assert.equal(directionPlanSchema.shape.selectionReason, undefined);
  const direction = {
    communication: {
      audience: 'Builders',
      eventCategory: 'Workshop',
      firstRead: event.title,
      reasonToCare: 'Learn together',
      readingOrder: ['title', 'date'],
    },
    explorations: [],
    selectionReason: 'Do not choose before the pixels exist',
    artDirection: { name: 'Unapproved early winner' },
    copy: [{ id: 'title', role: 'title', text: 'Unapproved rewrite' }],
    event: { ...event, title: 'Unapproved rewrite' },
  };
  const study = assembleStudyPlan(copy, direction);
  assert.equal(study.artDirection, undefined);
  assert.equal(study.selectionReason, undefined);
  assert.deepEqual(study.copy, copy.copy);
  assert.deepEqual(study.event, copy.event);
  const plan = assemblePlan(copy, direction, {
    artDirection: { name: 'The actual selected image' },
    reason: 'A visual relationship visible in the selected pixels',
  });
  assert.equal(plan.artDirection.name, 'The actual selected image');
  assert.equal(
    plan.selectionReason,
    'A visual relationship visible in the selected pixels',
  );
  assert.deepEqual(plan.copy, copy.copy);
  assert.deepEqual(plan.event, event);
  assert.equal(plan.communication.captionDetails, event.description);
});

test('a combined wording and design edit preserves Luna words, Astra geometry and all format copies', () => {
  const doc = sampleDocument();
  doc.overrides.square = structuredClone(doc.layers);
  const copy = copyEditSchema.parse({
    event,
    changes: [{ id: 'title', text: event.title }],
    additions: [],
    background: '#123456',
  });
  assert.equal(copy.background, undefined);
  const visual = designEditSchema.parse({
    event: { ...event, title: 'Unapproved rewrite' },
    changes: [
      { id: 'title', patch: { text: 'Unapproved rewrite', color: '#123456' } },
    ],
    message: 'Updated the title and colour.',
  });
  assert.equal(visual.event, undefined);
  assert.equal(visual.changes[0].patch.text, undefined);
  const edit = assembleEdit(doc, copy, visual);
  const updated = applyEdit(doc, edit).document;
  for (const layers of [updated.layers, updated.overrides.square]) {
    assert.equal(layers.find((l) => l.id === 'title').text, event.title);
    assert.equal(layers.find((l) => l.id === 'title').color, '#123456');
  }
  assert.equal(edit.event.title, event.title);
});

test('new text requires copywriter approval and a corresponding native layout', () => {
  const doc = sampleDocument();
  const addition = {
    ...doc.layers.find((l) => l.id === 'title'),
    id: 'access',
    role: 'details',
    text: 'Unapproved words',
  };
  const copy = {
    event,
    changes: [],
    additions: [
      { id: 'access', role: 'details', text: 'Everyone is welcome.' },
    ],
  };
  const edit = assembleEdit(doc, copy, {
    changes: [],
    additions: [addition],
    message: 'Added the invitation.',
  });
  assert.equal(edit.additions[0].text, 'Everyone is welcome.');
  assert.throws(
    () =>
      assembleEdit(
        doc,
        { ...copy, additions: [] },
        { changes: [], additions: [addition], message: '' },
      ),
    /approved copy/,
  );
  assert.throws(
    () => assembleEdit(doc, copy, { changes: [], message: '' }),
    /omitted/,
  );
  assert.ok(
    copyEditIssues(doc, {
      event,
      changes: [{ id: 'unknown', text: 'New' }],
      additions: [],
    }).length,
  );
});

test('split copy/layout edits still honor locked text across formats', () => {
  const doc = sampleDocument();
  const original = doc.layers.find((l) => l.id === 'title').text;
  doc.overrides.square = structuredClone(doc.layers);
  doc.overrides.square.find((l) => l.id === 'title').locked = true;
  const edit = assembleEdit(
    doc,
    {
      event,
      changes: [{ id: 'title', text: 'Attempted change' }],
      additions: [],
    },
    {
      changes: [{ id: 'title', patch: { color: '#123456' } }],
      message: '',
    },
  );
  const updated = applyEdit(doc, edit).document;
  assert.equal(updated.layers.find((l) => l.id === 'title').text, original);
  assert.equal(
    updated.overrides.square.find((l) => l.id === 'title').text,
    original,
  );
});
