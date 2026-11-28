import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';

const loaded = new Set();
registerHooks({
  resolve(specifier, context, next) {
    const result = next(
      specifier.startsWith('.') &&
        !context.parentURL?.includes('/node_modules/') &&
        !extname(specifier)
        ? specifier + '.ts'
        : specifier,
      context,
    );
    loaded.add(result.url);
    return result;
  },
});

const platforms = await import('../lib/social-platforms.ts');
const accounts = await import('../lib/share-accounts.ts');
const choices = await import('../lib/share-account-choice.ts');
const designs = await import('../lib/social-designs.ts');
const review = await import('../lib/share-review.ts');
const style = await import('../lib/social-caption-style.ts');
const { blankCampaign } = await import('../lib/document.ts');
const startupModules = [...loaded];
const captions = await import('../lib/social-captions.ts');
const contract = await import('../lib/social-contract.ts');

function account(platform, provider = 'zernio') {
  return {
    id: `${provider}:${platform}`,
    platform,
    provider,
    status: 'active',
    name: platform,
    connectionName: platform,
    profileId: platform,
    groupId: 'group',
    placementId: null,
  };
}

test('startup account, canvas and plain-text helpers load without schemas or the X parser', () => {
  assert.ok(
    startupModules.some((url) => url.endsWith('/lib/share-account-choice.ts')),
  );
  assert.ok(
    startupModules.some((url) => url.endsWith('/lib/social-designs.ts')),
  );
  assert.ok(startupModules.some((url) => url.endsWith('/lib/share-review.ts')));
  assert.deepEqual(
    startupModules.filter((url) =>
      /\/lib\/(?:social-contract|social-media-schema|social-captions)\.ts$|\/node_modules\/(?:zod|twitter-text)\//.test(
        url,
      ),
    ),
    [],
  );
});

test('lightweight platform membership exactly matches the boundary schema and normalization', () => {
  const values = [
    ...platforms.SOCIAL_PLATFORMS,
    'twitter',
    'Instagram',
    'unknown',
    '',
    null,
    undefined,
    1,
    ['instagram'],
    { platform: 'instagram' },
  ];
  for (const value of values)
    assert.equal(
      platforms.isSocialPlatform(value),
      contract.socialPlatformSchema.safeParse(value).success,
      JSON.stringify(value),
    );
  assert.equal(platforms.normalizePlatform('twitter'), 'x');
  assert.equal(platforms.normalizePlatform('x'), 'x');
  assert.equal(platforms.normalizePlatform('Instagram'), null);
  assert.equal(platforms.providerPlatform('x'), 'twitter');
});

test('account capabilities preserve exact new-network, provider and default choices', () => {
  const owned = platforms.SOCIAL_PLATFORMS.map((platform) => account(platform));
  assert.deepEqual(
    accounts.shareAccounts(owned).map((value) => value.platform),
    [
      'instagram',
      'linkedin',
      'x',
      'tiktok',
      'youtube',
      'discord',
      'slack',
      'whatsapp',
    ],
  );
  assert.deepEqual(
    accounts
      .shareAccounts(
        owned.map((value) => ({ ...value, provider: 'postproxy' })),
      )
      .map((value) => value.platform),
    ['instagram', 'linkedin', 'x'],
  );
  assert.deepEqual(accounts.shareAccounts(owned, []), []);
  assert.deepEqual(
    accounts
      .shareAccounts(owned, ['zernio:x', 'missing', 'zernio:instagram'])
      .map((value) => value.id),
    ['zernio:instagram', 'zernio:x'],
  );
  assert.deepEqual(accounts.shareTypesFor(account('instagram')), [
    'post',
    'carousel',
    'story',
  ]);
  assert.deepEqual(accounts.shareTypesFor(account('tiktok')), [
    'post',
    'carousel',
  ]);
  assert.deepEqual(accounts.shareTypesFor(account('youtube')), ['thumbnail']);
  assert.deepEqual(accounts.shareTypesFor(account('whatsapp')), ['message']);
  assert.equal(review.shareAccounts, accounts.shareAccounts);
  assert.equal(review.shareTypesFor, accounts.shareTypesFor);
  assert.equal(review.orderedShareAccounts, accounts.orderedShareAccounts);

  const event = { ...blankCampaign(), id: 'event', campaignId: 'organization' };
  const read = {
    url: choices.organizationAccountDefaultsUrl('organization'),
    data: {
      organizationId: 'organization',
      revision: 1,
      connectedAccountIds: ['zernio:x'],
    },
    busy: true,
    error: 'Refresh unavailable',
  };
  assert.deepEqual(
    choices
      .resolvedShareAccounts(
        event,
        owned,
        choices.resolveShareAccountChoice(event, read),
      )
      .map((value) => value.id),
    ['zernio:x'],
  );
});

test('canvas selection preserves other destinations, exact drafts and the original event', () => {
  const event = {
    ...blankCampaign(),
    shareDraft: {
      canvasIds: ['original'],
      accountIds: ['instagram'],
      frameFormat: 'square',
      uploads: [],
      mediaKind: 'image',
      schedules: [{ id: 'now', label: 'Announcement', at: null }],
    },
    destinations: [
      {
        id: 'selected',
        accountId: 'instagram',
        platform: 'instagram',
        caption: 'Keep caption',
        frameFormat: 'story',
        options: { postType: 'post' },
      },
      {
        id: 'other',
        accountId: 'x',
        platform: 'x',
        canvasIds: ['other'],
        caption: 'Keep other',
      },
    ],
  };
  const original = structuredClone(event);
  const perAccount = designs.selectShareCanvas(
    event,
    'replacement',
    'selected',
  );
  assert.deepEqual(perAccount.shareDraft, event.shareDraft);
  assert.deepEqual(perAccount.destinations[0], {
    ...event.destinations[0],
    canvasIds: ['replacement'],
    frameFormat: undefined,
  });
  assert.deepEqual(perAccount.destinations[1], event.destinations[1]);
  const wholeDraft = designs.selectShareCanvas(event, 'replacement');
  assert.deepEqual(wholeDraft.destinations, event.destinations);
  assert.deepEqual(wholeDraft.shareDraft, {
    ...event.shareDraft,
    canvasIds: ['replacement'],
    frameFormat: undefined,
  });
  assert.deepEqual(event, original);
  const empty = designs.selectShareCanvas(blankCampaign(), 'first');
  assert.deepEqual(empty.shareDraft, {
    canvasIds: ['first'],
    uploads: [],
    mediaKind: 'image',
    schedules: [{ id: 'announcement', label: 'Announcement', at: null }],
    frameFormat: undefined,
  });
});

test('active canvas destinations retain historical platforms and exact exclusions', () => {
  const event = {
    ...blankCampaign(),
    destinations: [
      { id: 'legacy', platform: 'facebook', accountId: 'legacy' },
      { id: 'active', platform: 'x', accountId: 'active' },
      {
        id: 'disabled',
        platform: 'instagram',
        accountId: 'disabled',
        enabled: false,
      },
      { id: 'unknown', platform: 'twitter', accountId: 'unknown' },
    ],
  };
  assert.deepEqual(
    designs.activeSocialDestinations(event).map((value) => value.id),
    ['legacy', 'active'],
  );
  assert.deepEqual(
    designs.activeSocialDestinations({
      ...event,
      shareDraft: { accountIds: [] },
    }),
    [],
  );
  assert.deepEqual(
    designs
      .activeSocialDestinations({
        ...event,
        shareDraft: { accountIds: ['active'] },
      })
      .map((value) => value.id),
    ['active'],
  );
});

test('X caption lengths retain URL weighting, CJK weights, joined emoji and normalization', () => {
  for (const [text, expected] of [
    ['Visit https://example.com/' + 'a'.repeat(150), 29],
    ['漢'.repeat(140), 280],
    ['A👨‍👩‍👧‍👦B', 4],
    ['🇨🇦', 2],
    ['e\u0301', 1],
    ['a'.repeat(281), 281],
  ]) {
    assert.equal(captions.captionLength(text, 'x'), expected);
    assert.equal(contract.captionLength(text, 'x'), expected);
  }
  assert.equal(captions.captionLength('漢', 'instagram'), 1);
  assert.equal(captions.captionLength('e\u0301', 'instagram'), 2);
  assert.deepEqual(captions.captionValidation('\ufffe', 'x', 'post'), [
    'This text contains characters X cannot publish.',
  ]);
  assert.deepEqual(captions.captionValidation('a'.repeat(281), 'x', 'post'), [
    'Shorten this caption by 1 characters (280 maximum).',
  ]);
  assert.deepEqual(
    captions.captionValidation('Caption', 'instagram', 'story'),
    ['This format does not support a separate caption.'],
  );
  assert.deepEqual(captions.captionValidation('  ', 'x', 'post'), []);
});

test('plain caption formatting and style restrictions remain available without weighted parsing', () => {
  assert.equal(
    style.plainCaption('Come along — everyone 👨‍👩‍👧‍👦'),
    'Come along , everyone',
  );
  assert.equal(style.emojiCount('One family 👨‍👩‍👧‍👦'), 1);
  assert.deepEqual(style.captionStyleIssues('Hello 🎉 🎈'), [
    'Use at most one helpful emoji.',
  ]);
  assert.deepEqual(style.captionStyleIssues('#fyp'), [
    'Remove generic viral hashtags.',
  ]);
  assert.equal(contract.plainCaption, style.plainCaption);
  assert.equal(contract.captionStyleIssues, style.captionStyleIssues);
});
