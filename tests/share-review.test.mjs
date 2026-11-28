import test from 'node:test';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
registerHooks({
  resolve(specifier, context, next) {
    if (
      specifier.startsWith('.') &&
      !context.parentURL?.includes('/node_modules/') &&
      !extname(specifier)
    ) {
      return next(specifier + '.ts', context);
    }
    return next(specifier, context);
  },
});
import assert from 'node:assert/strict';
import { shareAudioRows } from '../lib/share-audio.ts';

test('saved music remains removable when missing from a chart without becoming eligible for playback or publishing', () => {
  const rows = shareAudioRows({
    supported: true,
    tracks: [
      {
        id: '1',
        name: 'Evening',
        artist: 'A',
        duration: 60,
        preview: true,
        excerpt: { id: '2', duration: 15, preview: true },
      },
    ],
    favorites: ['2', '3'],
  });
  assert.deepEqual(
    rows.map(({ id, available, preview }) => ({ id, available, preview })),
    [
      { id: '1', available: true, preview: true },
      { id: '2', available: true, preview: true },
      { id: '3', available: false, preview: false },
    ],
  );
  assert.equal(rows[2].artist, 'Unavailable in this chart');
  assert.deepEqual(shareAudioRows(undefined), []);
});
import { blankCampaign } from '../lib/document.ts';
import { canvasesFor } from '../lib/canvases.ts';
import { eventFingerprint } from '../lib/event-content.ts';
const {
  shareAccounts,
  shareTypesFor,
  orderedShareAccounts,
  setShareAccount,
  setShareType,
  reviewDestinations,
  newestShareCanvas,
  shareCaptionScope,
  syncShareGroups,
  ShareWorkQueue,
  reviewIntentFor,
  applyShareReviewIntent,
  shareReceiptState,
  scheduleFromWallTime,
  zonedWallTime,
} = await import('../lib/share-review.ts');
import { shareReviewFrame } from '../lib/share-media.ts';
import { socialOptionsSchema, targetIssues } from '../lib/social-contract.ts';

const account = (id, platform = 'instagram', provider = 'zernio') => ({
  id,
  platform,
  provider,
  status: 'active',
  name: id,
  profileId: id,
  groupId: 'group',
  placementId: null,
});
function event() {
  const c = blankCampaign();
  const initial = canvasesFor(c)[0];
  const poster = (id, format) => ({
    ...initial,
    id,
    name: id,
    format,
    document: {
      ...initial.document,
      layers: [
        {
          id: `${id}-image`,
          type: 'image',
          src: `/api/assets/${id}`,
          name: id,
        },
      ],
    },
  });
  const canvases = [
    poster('old-square', 'square'),
    poster('new-story', 'story'),
    poster('newest-landscape', 'landscape'),
  ];
  return {
    ...c,
    id: crypto.randomUUID(),
    name: 'Event',
    event: { ...c.event, title: 'Library gathering' },
    canvases,
    activeCanvasId: canvases[0].id,
    document: canvases[0].document,
    format: canvases[0].format,
  };
}

test('new sharing scope is exactly eight networks with download-only YouTube and strict defaults', () => {
  const accounts = [
    'instagram',
    'whatsapp',
    'x',
    'youtube',
    'linkedin',
    'discord',
    'slack',
    'tiktok',
    'facebook',
    'threads',
  ].map((p) => account(p, p));
  assert.deepEqual(
    shareAccounts(accounts).map((a) => a.platform),
    accounts.slice(0, 8).map((a) => a.platform),
  );
  assert.deepEqual(shareTypesFor(account('yt', 'youtube')), ['thumbnail']);
  assert.deepEqual(shareTypesFor(account('old', 'facebook', 'postproxy')), []);
  assert.deepEqual(shareTypesFor(account('old', 'instagram', 'postproxy')), [
    'post',
    'carousel',
    'story',
  ]);
  assert.deepEqual(shareAccounts(accounts, []), []);
  assert.deepEqual(shareAccounts(accounts, ['unknown']), []);
  assert.deepEqual(
    shareAccounts(accounts, ['x', 'unknown']).map((a) => a.id),
    ['x'],
  );
});

test('account visual order and type order do not depend on click order; Back choices remain', () => {
  const accounts = [
    account('left'),
    account('middle', 'x'),
    account('right', 'tiktok'),
  ];
  let c = event();
  for (const i of [2, 0, 1]) c = setShareAccount(c, accounts[i], true);
  c = setShareType(c, accounts[0], 'story', true, 'story');
  c = setShareType(c, accounts[0], 'carousel', true, 'carousel');
  assert.deepEqual(
    orderedShareAccounts(accounts, c.shareDraft.accountIds).map((a) => a.id),
    ['left', 'middle', 'right'],
  );
  assert.deepEqual(
    reviewDestinations(c, accounts).map((d) => [
      d.accountId,
      d.options.postType,
    ]),
    [
      ['left', 'post'],
      ['left', 'carousel'],
      ['left', 'story'],
      ['middle', 'post'],
      ['right', 'post'],
    ],
  );
  const before = c.destinations[0];
  before.caption = 'My manual caption';
  c = setShareAccount(c, accounts[0], false);
  c = setShareAccount(c, accounts[0], true);
  assert.equal(c.destinations[0].id, before.id);
  assert.equal(c.destinations[0].caption, before.caption);
});

test('latest created compatible image wins across sizes, independent of active selection', () => {
  const c = event(),
    ig = account('ig');
  assert.equal(newestShareCanvas(c, ig, 'post').id, 'newest-landscape');
  assert.equal(newestShareCanvas(c, ig, 'story').id, 'new-story');
  c.canvases.pop();
  assert.equal(newestShareCanvas(c, ig, 'post').id, 'new-story');
  assert.equal(
    newestShareCanvas(c, account('legacy', 'instagram', 'postproxy'), 'post')
      .id,
    'old-square',
  );
  c.canvases = [c.canvases[0]];
  assert.equal(newestShareCanvas(c, ig, 'story'), undefined);
});

test('explicit poster fitting contains complete images and keeps supported native ratios', () => {
  const c = event();
  assert.deepEqual(shareReviewFrame(c.canvases[1], account('ig'), 'post'), {
    width: 1080,
    height: 1920,
  });
  assert.deepEqual(shareReviewFrame(c.canvases[0], account('ig'), 'post'), {
    width: 1080,
    height: 1080,
  });
  assert.deepEqual(shareReviewFrame(c.canvases[2], account('ig'), 'story'), {
    width: 1080,
    height: 1920,
  });
});

test('manual carousel exact membership/order wins and saved group edits update drafts only', () => {
  let c = event();
  const a = account('ig');
  c.carouselGroups = [
    {
      id: 'group',
      name: 'Manual order',
      canvasIds: ['new-story', 'old-square'],
    },
  ];
  c = setShareAccount(c, a, true);
  c = setShareType(c, a, 'carousel', true, 'carousel');
  assert.deepEqual(c.destinations.find((d) => d.id === 'carousel').canvasIds, [
    'new-story',
    'old-square',
  ]);
  const accepted = structuredClone(
    c.destinations.find((d) => d.id === 'carousel'),
  );
  c.carouselGroups[0].canvasIds = ['newest-landscape', 'old-square'];
  c = syncShareGroups(c);
  assert.deepEqual(c.destinations.find((d) => d.id === 'carousel').canvasIds, [
    'newest-landscape',
    'old-square',
  ]);
  assert.deepEqual(accepted.canvasIds, ['new-story', 'old-square']);
  c = setShareType(c, a, 'carousel', false);
  c.carouselGroups[0].canvasIds.reverse();
  assert.equal(syncShareGroups(c), c);
  const several = event();
  several.carouselGroups = [
    { id: 'a', name: 'A', canvasIds: ['old-square', 'new-story'] },
    { id: 'b', name: 'B', canvasIds: ['new-story', 'newest-landscape'] },
  ];
  assert.deepEqual(
    setShareType(several, a, 'carousel', true).destinations.at(-1).canvasIds,
    [],
  );
});

test('caption basis detects event amendments, reordering and changed poster bytes', () => {
  let c = setShareType(event(), account('ig'), 'post', true, 'post');
  const d = c.destinations.at(-1),
    scope = shareCaptionScope(c, d);
  const unrelated = structuredClone(c);
  unrelated.name = 'Renamed event';
  assert.equal(shareCaptionScope(unrelated, d), scope);
  c = structuredClone(c);
  c.canvases.at(-1).document.layers[0].src = '/api/assets/replacement';
  assert.notEqual(shareCaptionScope(c, d), scope);
  c = structuredClone(unrelated);
  c.event.date = 'October 10';
  assert.notEqual(shareCaptionScope(c, d), scope);
  c = structuredClone(unrelated);
  c.organizationOverrides = { brandBrief: 'Event voice' };
  assert.notEqual(shareCaptionScope(c, d), scope);
  assert.notEqual(
    shareCaptionScope(unrelated, {
      ...d,
      canvasIds: ['old-square', 'new-story'],
    }),
    shareCaptionScope(unrelated, {
      ...d,
      canvasIds: ['new-story', 'old-square'],
    }),
  );
});

test('review adapter is scoped and changes a draft without changing receipt snapshots', () => {
  const a = account('ig');
  const c = setShareType(event(), a, 'post', true, 'post');
  const intent = reviewIntentFor(c, c.destinations.at(-1));
  intent.caption = 'Reviewed words';
  intent.captionBasis = eventFingerprint(c);
  const next = applyShareReviewIntent(c, intent, [a]);
  assert.equal(next.destinations.at(-1).caption, 'Reviewed words');
  assert.equal(c.destinations.at(-1).caption, '');
  assert.equal(
    applyShareReviewIntent(c, { ...intent, eventId: 'foreign' }, [a]),
    c,
  );
  assert.equal(
    applyShareReviewIntent(c, { ...intent, canvasIds: ['foreign'] }, [a]),
    c,
  );
  assert.equal(applyShareReviewIntent(c, intent, []), c);
});

test('receipt indicators reserve green for confirmed publication and never offer semantic success for ambiguity', () => {
  for (const status of [
    'queued',
    'publishing',
    'submitting',
    'retrying',
    'unconfirmed',
    'cancelling',
    'deleting',
    'scheduled',
    'failed',
    'cancelled',
    'deleted',
  ])
    assert.notEqual(shareReceiptState({ status }), 'published');
  assert.equal(shareReceiptState({ status: 'published' }), 'published');
  assert.equal(shareReceiptState({ status: 'scheduled' }), 'scheduled');
  assert.equal(shareReceiptState({ status: 'unconfirmed' }), 'uncertain');
});

test('wall-time scheduling accounts for date, timezone, half-hour offsets and rejects DST folds/gaps', () => {
  assert.equal(
    scheduleFromWallTime('2026-10-03T12:00', 'America/Edmonton'),
    '2026-10-03T18:00:00.000Z',
  );
  assert.equal(
    scheduleFromWallTime('2026-10-03T12:00', 'Asia/Kolkata'),
    '2026-10-03T06:30:00.000Z',
  );
  assert.equal(
    scheduleFromWallTime('2026-03-08T02:30', 'America/Edmonton'),
    null,
  );
  assert.equal(
    scheduleFromWallTime('2025-11-02T01:30', 'America/New_York'),
    null,
  );
  assert.equal(scheduleFromWallTime('2026-02-30T12:00', 'UTC'), null);
  assert.equal(scheduleFromWallTime('2026-10-03T12:00', 'Invalid/Zone'), null);
  assert.equal(
    zonedWallTime('2026-10-03T18:00:00Z', 'America/Edmonton'),
    '2026-10-03T12:00',
  );
});

test('caption work is deduplicated and at most two requests run concurrently', async () => {
  const queue = new ShareWorkQueue();
  let active = 0,
    maximum = 0,
    calls = 0;
  const releases = [];
  const task = () => {
    calls++;
    active++;
    maximum = Math.max(active, maximum);
    return new Promise((resolve) =>
      releases.push(() => {
        active--;
        resolve(calls);
      }),
    );
  };
  const a = queue.run('a', task),
    same = queue.run('a', task),
    b = queue.run('b', task),
    c = queue.run('c', task);
  assert.equal(a, same);
  await Promise.resolve();
  assert.equal(calls, 2);
  releases.shift()();
  await a;
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls, 3);
  assert.equal(maximum, 2);
  for (const release of releases) release();
  await Promise.all([b, c]);
});

test('provider-only settings are validated and thumbnails never become a publish target', () => {
  assert.equal(
    socialOptionsSchema.safeParse({
      musicSoundId: '701',
      locationId: 'coordinates',
    }).success,
    false,
  );
  assert.equal(
    socialOptionsSchema.safeParse({ musicSoundId: 'https://audio' }).success,
    false,
  );
  assert.equal(
    socialOptionsSchema.safeParse({
      userTags: [{ username: 'valid', x: 2, y: 0.5, mediaIndex: 0 }],
    }).success,
    false,
  );
  const media = {
    id: crypto.randomUUID(),
    kind: 'image',
    contentType: 'image/jpeg',
    name: 'Poster',
    bytes: 1000,
    width: 1080,
    height: 1920,
  };
  const base = {
    id: 'post',
    accountId: 'ig',
    format: 'post',
    caption: 'Event at the library.',
    captionBasis: 'basis',
    media: [media],
    options: { postType: 'post' },
  };
  assert.deepEqual(targetIssues(base, account('ig'), false), []);
  assert.ok(
    targetIssues(base, account('old', 'instagram', 'postproxy'), false).some(
      (m) => m.includes('aspect'),
    ),
  );
  assert.ok(
    targetIssues(
      { ...base, options: { postType: 'thumbnail' } },
      account('yt', 'youtube'),
      false,
    ).some((m) => m.includes('downloaded only')),
  );
  assert.ok(
    targetIssues(
      { ...base, options: { autoAddMusic: true } },
      account('ig'),
      false,
    ).some((m) => m.includes('audio')),
  );
  assert.ok(
    targetIssues(
      { ...base, options: { postType: 'message' } },
      account('ig'),
      false,
    ).some((m) => m.includes('post type')),
  );
  assert.ok(
    targetIssues({ ...base, format: 'story' }, account('ig'), false).some((m) =>
      m.includes('post type'),
    ),
  );
});

test('late captions cannot overwrite manual text, even when cleared back to the original', async () => {
  const { applyShareCaption } = await import('../lib/share-review.ts');
  const c = setShareType(event(), account('ig'), 'post', true, 'post'),
    d = c.destinations.at(-1);
  const task = {
    eventId: c.id,
    destinationId: d.id,
    before: '',
    basis: eventFingerprint(c),
    scope: shareCaptionScope(c, d),
    editVersion: 0,
  };
  assert.equal(applyShareCaption(c, task, 'Late generated text', 1), c);
  const edited = structuredClone(c);
  edited.destinations.at(-1).caption = 'My words';
  assert.equal(
    applyShareCaption(edited, task, 'Late generated text', 0),
    edited,
  );
  const changed = structuredClone(c);
  changed.event.venue = 'New venue';
  assert.equal(
    applyShareCaption(changed, task, 'Late generated text', 0),
    changed,
  );
  assert.equal(
    applyShareCaption(c, task, 'Accepted generated text', 0).destinations.at(-1)
      .caption,
    'Accepted generated text',
  );
});

test('acceptance retires only the immutable reviewed draft and preserves edits made while response was lost', async () => {
  const { retireAcceptedShareDraft } = await import('../lib/share-review.ts');
  const { socialOptionsWithAltText } = await import('../lib/social-draft.ts');
  const c = setShareType(event(), account('ig'), 'post', true, 'post'),
    d = c.destinations.at(-1);
  d.caption = 'Reviewed caption';
  const request = {
    designId: c.id,
    targets: [
      {
        id: d.id,
        caption: d.caption,
        captionBasis: d.captionBasis,
        media: d.canvasIds.map((canvasId) => ({ canvasId })),
        options: socialOptionsWithAltText(c, d.options),
      },
    ],
  };
  assert.equal(
    retireAcceptedShareDraft(c, request).destinations.at(-1).enabled,
    false,
  );
  const edit = structuredClone(c);
  edit.destinations.at(-1).caption = 'Next post';
  assert.equal(
    retireAcceptedShareDraft(edit, request).destinations.at(-1).enabled,
    true,
  );
  const intent = reviewIntentFor(c, d);
  intent.options.userTags = [
    { username: 'new', x: 0.5, y: 0.5, mediaIndex: 0 },
  ];
  assert.equal(d.options.userTags, undefined);
  assert.equal(request.targets[0].caption, 'Reviewed caption');
  const story = structuredClone(c);
  story.destinations.at(-1).placement = 'story';
  story.destinations.at(-1).options.postType = 'story';
  const storyRequest = {
    designId: story.id,
    targets: [
      {
        ...request.targets[0],
        caption: '',
        options: socialOptionsWithAltText(
          story,
          story.destinations.at(-1).options,
        ),
      },
    ],
  };
  assert.equal(
    retireAcceptedShareDraft(story, storyRequest).destinations.at(-1).enabled,
    false,
  );
});

test('native prepared-intent and mixed Chat helper preserve unrelated types without adding implicit Post', async () => {
  const { prepareShareDestinations } =
    await import('../lib/share-preparation.ts');
  const c = event(),
    a = account('a');
  const prepared = prepareShareDestinations(
    c,
    [a],
    [
      {
        accountId: 'a',
        placement: 'story',
        selection: { mode: 'custom', canvasIds: ['new-story'] },
      },
    ],
  ).campaign;
  assert.deepEqual(
    reviewDestinations(prepared, [a]).map((d) => d.options.postType),
    ['story'],
  );
  const intent = reviewIntentFor(
    prepared,
    reviewDestinations(prepared, [a])[0],
  );
  const native = applyShareReviewIntent(c, intent, [a]);
  assert.deepEqual(
    reviewDestinations(native, [a]).map((d) => d.options.postType),
    ['story'],
  );
  assert.deepEqual(reviewDestinations(native, [a])[0].canvasIds, ['new-story']);
  const next = prepareShareDestinations(
    prepared,
    [a],
    [
      {
        accountId: 'a',
        placement: 'post',
        selection: { mode: 'custom', canvasIds: ['old-square'] },
      },
    ],
  ).campaign;
  assert.deepEqual(
    reviewDestinations(next, [a]).map((d) => d.options.postType),
    ['post', 'story'],
  );
  assert.deepEqual(next.destinations[0], prepared.destinations[0]);
  const forgedGroup = {
    ...intent,
    postType: 'carousel',
    canvasIds: ['old-square', 'newest-landscape'],
    options: { postType: 'carousel', carouselGroupId: 'missing' },
  };
  assert.strictEqual(applyShareReviewIntent(c, forgedGroup, [a]), c);
});
