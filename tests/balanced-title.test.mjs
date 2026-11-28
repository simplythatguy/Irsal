import test from 'node:test';
import assert from 'node:assert/strict';
import { balanceTitleLines } from '../lib/balanced-title.ts';

test('balances the observed climate-event title without shrinking it or changing its words', () => {
  const result = balanceTitleLines(
    'Code for a Cooler City',
    17,
    (text) => text.length,
    ['Code for a Cooler', 'City'],
  );
  assert.deepEqual(result, ['Code for a', 'Cooler City']);
  assert.equal(result.join(' '), 'Code for a Cooler City');
});

test('keeps a single authored line and retains an unbreakable word for overflow diagnosis', () => {
  assert.deepEqual(
    balanceTitleLines('Good Things', 20, (text) => text.length, [
      'Good Things',
    ]),
    ['Good Things'],
  );
  assert.deepEqual(
    balanceTitleLines('The Neighbourhood Table', 8, (text) => text.length, [
      'The',
      'Neighbourhood',
      'Table',
    ]),
    ['The', 'Neighbourhood', 'Table'],
  );
});

test('uses the supplied font measurements and preserves the number of lines', () => {
  const widths = (text) =>
    [...text].reduce((total, ch) => total + (ch === 'W' ? 3 : 1), 0);
  const result = balanceTitleLines('WW shapes and narrow lines', 17, widths, [
    'WW shapes and',
    'narrow lines',
  ]);
  assert.equal(result.length, 2);
  assert.equal(result.join(' '), 'WW shapes and narrow lines');
  assert.ok(result.every((line) => widths(line) <= 17));
});
