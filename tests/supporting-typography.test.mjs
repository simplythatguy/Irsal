import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SUPPORTING_FONT_IDS,
  supportingCopyIssues,
} from '../lib/supporting-typography.ts';

test('automatic supporting faces exclude the repeated terminal fonts without removing native Arabic options', () => {
  for (const font of [
    'geist-mono',
    'plex-mono',
    'space-mono',
    'pixel-grid',
    'archivo-black',
    'rakkas',
  ])
    assert.equal(SUPPORTING_FONT_IDS.includes(font), false);
  for (const font of [
    'modern',
    'inter',
    'instrument-sans',
    'source-serif',
    'plex-arabic',
    'arabic',
  ])
    assert.equal(SUPPORTING_FONT_IDS.includes(font), true);
});
test('supporting copy flags shouting prose without rewriting names, acronyms, titles or Arabic', () => {
  assert.equal(
    supportingCopyIssues([
      { id: 'subtitle', text: 'A VINYL LISTENING AFTERNOON.' },
    ]).length,
    1,
  );
  assert.equal(
    supportingCopyIssues([{ id: 'date', text: 'OCTOBER 23, 2026 / 7 PM' }])
      .length,
    1,
  );
  assert.deepEqual(
    supportingCopyIssues([
      { id: 'title', role: 'title', text: 'POUR YOUR HEART INTO IT' },
      { id: 'subtitle', text: 'A vinyl listening afternoon.' },
      { id: 'label', text: 'AI & ML' },
      { id: 'date', text: 'October 23, 2026 / 7 PM' },
      { id: 'arabic', text: 'جلسة تذوق للقهوة المختصة' },
      { id: 'cta', text: 'RSVP: BUILD.EXAMPLE' },
    ]),
    [],
  );
});
