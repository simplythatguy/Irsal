import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseDateText,
  formatDateValue,
  dateFieldWithinBounds,
  dateFieldDay,
  nextDateFieldDay,
} from '../lib/studio-date-field.ts';

test('readable dates, relative days and AM/PM times retain local calendar values', () => {
  const today = new Date(2026, 9, 17, 12);
  assert.equal(parseDateText('Oct 24, 2026', 'date', today), '2026-10-24');
  assert.equal(parseDateText('Tomorrow', 'date', today), '2026-10-18');
  assert.equal(parseDateText('October 24, 2026 at 6:30 PM', 'datetime', today), '2026-10-24T18:30');
  assert.equal(parseDateText('Sat, Oct 24, 2026 · 6:30 PM', 'datetime', today), '2026-10-24T18:30');
  assert.equal(parseDateText('tomorrow 9am', 'datetime', today), '2026-10-18T09:00');
  assert.equal(parseDateText('12 AM', 'time'), '00:00');
  assert.equal(parseDateText('12 PM', 'time'), '12:00');
  assert.equal(parseDateText('18:07', 'time'), '18:07');
  assert.equal(parseDateText('2036-10-24T18:07:45', 'datetime'), '2036-10-24T18:07:45');
});

test('invalid dates and times are rejected instead of silently rolling forward', () => {
  for (const value of ['2026-02-29', '2026-02-30', '2026-04-31', '2026-13-01', 'February 30, 2026'])
    assert.equal(parseDateText(value, 'date'), null, value);
  assert.equal(parseDateText('2028-02-29', 'date'), '2028-02-29');
  for (const value of ['24:00', '12:60', '13 PM', '0 AM'])
    assert.equal(parseDateText(value, 'time'), null, value);
  assert.equal(parseDateText('2026-10-24T12:00:60', 'datetime'), null);
  assert.equal(parseDateText('2026-10-24', 'datetime'), null);
  assert.equal(parseDateText(' ', 'date'), '');
});

test('display text is readable and parses back to the same minute', () => {
  assert.equal(formatDateValue('2026-10-24', 'date'), 'Sat, Oct 24, 2026');
  assert.equal(formatDateValue('2026-10-24T18:07', 'datetime'), 'Sat, Oct 24, 2026 · 6:07 PM');
  assert.equal(formatDateValue('00:15', 'time'), '12:15 AM');
  for (const [value, mode] of [['2026-10-24', 'date'], ['2026-10-24T18:07', 'datetime'], ['00:15', 'time']])
    assert.equal(parseDateText(formatDateValue(value, mode), mode), value);
  assert.equal(formatDateValue('2026-02-30', 'date'), '');
  assert.equal(formatDateValue('24:00', 'time'), '');
});

test('all selection paths respect date and exact time bounds', () => {
  assert.equal(dateFieldWithinBounds('2026-10-24', 'date', '2026-10-24', '2026-10-24'), true);
  assert.equal(dateFieldWithinBounds('2026-10-23', 'date', '2026-10-24'), false);
  assert.equal(dateFieldWithinBounds('2026-10-25', 'date', undefined, '2026-10-24'), false);
  assert.equal(dateFieldWithinBounds('2026-10-24T18:00', 'datetime', '2026-10-24T18:30'), false);
  assert.equal(dateFieldWithinBounds('2026-10-24T18:30', 'datetime', '2026-10-24T18:30:00'), true);
  assert.equal(dateFieldWithinBounds('2026-10-24T23:59', 'datetime', undefined, '2026-10-24'), true);
  assert.equal(dateFieldWithinBounds('17:45', 'time', '18:00'), false);
  assert.equal(dateFieldWithinBounds('', 'date', '2026-10-24'), true);
});

test('Tomorrow advances a calendar day across daylight-saving changes', () => {
  const prior = process.env.TZ;
  process.env.TZ = 'America/Edmonton';
  try {
    assert.equal(dateFieldDay(nextDateFieldDay(new Date(2026, 9, 31, 23, 30))), '2026-11-01');
    assert.equal(dateFieldDay(nextDateFieldDay(new Date(2026, 10, 1, 0, 30))), '2026-11-02');
  } finally {
    if (prior === undefined) delete process.env.TZ;
    else process.env.TZ = prior;
  }
});
