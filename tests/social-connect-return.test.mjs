import test from 'node:test';
import assert from 'node:assert/strict';
import {
  shareConnectReturnTo,
  socialConnectReturnToSchema,
} from '../lib/social-connect-return.ts';

const eventId = '10000000-0000-4000-8000-000000000010';

test('the connect route accepts the return hash the Share sheet sends', () => {
  const returnTo = shareConnectReturnTo(eventId);
  assert.equal(socialConnectReturnToSchema.parse(returnTo), returnTo);
});

test('the connect route keeps accepting saved return hashes from older clients', () => {
  for (const value of [
    'accounts',
    'settings/accounts',
    `publish/${eventId}`,
    `publish/${eventId}?view=compose&step=0`,
    `event/${eventId}/share`,
  ])
    assert.equal(socialConnectReturnToSchema.parse(value), value);
  assert.equal(socialConnectReturnToSchema.parse(undefined), 'accounts');
});

test('the connect route refuses return hashes outside Irsal destinations', () => {
  for (const value of [
    'https://example.test/',
    '//example.test',
    `event/${eventId}/share?step=0&next=https://example.test`,
    `publish/${eventId}?view=activity`,
    `event/${eventId}/manage`,
    'accounts\nevil',
  ])
    assert.equal(socialConnectReturnToSchema.safeParse(value).success, false, value);
});
