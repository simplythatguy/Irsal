import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
registerHooks({
  resolve(specifier, context, next) {
    if (
      specifier.startsWith('.') &&
      !context.parentURL?.includes('/node_modules/') &&
      !extname(specifier)
    )
      return next(specifier + '.ts', context);
    return next(specifier, context);
  },
});
const { blankCampaign } = await import('../lib/document.ts');
const { canvasesFor } = await import('../lib/canvases.ts');
const { canvasFingerprint } = await import('../lib/social-client.ts');
const { createShareAgentAdapter } =
  await import('../lib/share-agent-adapter.ts');
const { shareReviewFrame } = await import('../lib/share-media.ts');
const { sharePostType, reviewDestinations, syncShareGroups } =
  await import('../lib/share-review.ts');
const {
  resolveShareAccountChoice,
  organizationAccountDefaultsUrl,
  resolvedShareAccounts,
} = await import('../lib/share-account-choice.ts');
const {
  studioNativeReview,
  studioReviewEvidence,
  studioReviewMediaKeys,
  studioReviewMediaUrl,
} = await import('../lib/studio-native-review.ts');
const displayed = (result) => {
  const review = studioNativeReview(result);
  return review && studioReviewEvidence(review, studioReviewMediaKeys(review));
};

function fixture() {
  const initial = blankCampaign(),
    canvas = {
      ...canvasesFor(initial)[0],
      id: 'poster',
      name: 'Invitation',
      format: 'square',
      document: {
        ...initial.document,
        layers: [
          {
            id: 'image',
            type: 'image',
            name: 'Poster',
            src: '/api/assets/owned',
          },
        ],
      },
    };
  let campaign = {
    ...initial,
    id: crypto.randomUUID(),
    revision: 1,
    campaignId: crypto.randomUUID(),
    document: canvas.document,
    format: canvas.format,
    activeCanvasId: canvas.id,
    canvases: [canvas],
    event: { ...initial.event, title: 'Library workshop' },
  };
  const accounts = [
    {
      id: 'owned-account',
      profileId: 'profile',
      groupId: 'group',
      name: 'Library account',
      platform: 'instagram',
      provider: 'zernio',
      status: 'active',
      placementId: null,
    },
  ];
  const storage = new Map(),
    calls = [];
  let lost = false,
    preflightError = false,
    receipt = null;
  const context = {
    getCampaign: () => campaign,
    getAccounts: () => accounts,
    getAccountChoice: () =>
      resolveShareAccountChoice(campaign, {
        url: organizationAccountDefaultsUrl(campaign.campaignId),
        data: {
          organizationId: campaign.campaignId,
          connectedAccountIds: [],
          revision: 0,
        },
        busy: false,
        error: '',
      }),
    services: { publishing: true, copywriting: true },
    change: (fn) => {
      campaign = fn(campaign);
    },
    save: async () => {
      campaign = { ...campaign, revision: campaign.revision + 1 };
      return campaign;
    },
    storage: {
      getItem: (k) => storage.get(k) ?? null,
      setItem: (k, v) => storage.set(k, v),
      removeItem: (k) => storage.delete(k),
    },
    prepareMedia: async (c, d, a) => {
      const sources = d.canvasIds.map((id) =>
        canvasesFor(c).find((p) => p.id === id),
      );
      return Promise.all(
        sources.map(async (source) => ({
          id: crypto.randomUUID(),
          canvasId: source.id,
          name: source.name,
          kind: 'image',
          contentType: 'image/jpeg',
          bytes: 1000,
          ...shareReviewFrame(sources[0], a, sharePostType(d)),
          presentation: d.placement === 'story' ? 'story' : 'feed',
          sourceFingerprint: await canvasFingerprint(source),
        })),
      );
    },
    request: async (url, init = {}) => {
      const body = init.body ? JSON.parse(init.body) : null;
      calls.push({ url, method: init.method ?? 'GET', body });
      if (url === '/api/captions')
        return { caption: 'Library workshop. Join us at the library.' };
      if (url === '/api/social/review') {
        if (preflightError) throw Error('Choose a valid destination');
        return { valid: true };
      }
      if (url === '/api/publish') {
        if (lost) {
          lost = false;
          throw Error('Response lost');
        }
        return {
          id: 'batch',
          requestId: body.requestId,
          deliveries: body.targets.map((t) => ({
            id: 'receipt',
            designId: campaign.id,
            account: accounts[0],
            status: body.schedules[0].at ? 'scheduled' : 'queued',
            caption: t.caption,
            options: t.options,
            media: t.media,
          })),
        };
      }
      if (url === '/api/publish/receipt')
        return {
          delivery:
            init.method === 'POST'
              ? {
                  ...receipt,
                  status: body.action === 'cancel' ? 'cancelled' : 'queued',
                }
              : receipt,
        };
      throw Error('Unexpected mock request: ' + url);
    },
  };
  const adapter = createShareAgentAdapter(context);
  const command = (tool, args) => ({
    tool,
    args,
    eventId: campaign.id,
    revision: campaign.revision,
    operationId: crypto.randomUUID(),
    userMessageId: 'message',
    requiresConfirmation: tool === 'submit_share',
  });
  const reviews = new Map();
  // Existing workflow tests simulate all images displaying. Failure cases below
  // bypass this helper or supply their own evidence explicitly.
  const execute = async (cmd, confirmed = false) => {
    const result = await adapter.execute(cmd, {
      confirmed,
      reviewEvidence: confirmed ? reviews.get(cmd.operationId) : undefined,
      signal: new AbortController().signal,
    });
    if (!confirmed) reviews.set(cmd.operationId, displayed(result));
    return result;
  };
  const prepare = () =>
    execute(
      command('prepare_share', {
        accountIds: [accounts[0].id],
        canvasIds: ['poster'],
        placement: accounts[0].platform === 'whatsapp' ? 'message' : 'post',
        instruction: '',
      }),
    );
  const submit = () =>
    command('submit_share', {
      draftId: campaign.id,
      action: 'publish',
      scheduledAt: null,
      timeZone: null,
    });
  return {
    adapter,
    context,
    calls,
    accounts,
    storage,
    command,
    execute,
    prepare,
    submit,
    get campaign() {
      return campaign;
    },
    edit: (fn) => {
      campaign = fn(campaign);
    },
    lose: () => {
      lost = true;
    },
    badPreflight: () => {
      preflightError = true;
    },
    receipt: (value) => {
      receipt = value;
    },
  };
}

test('prepare_share saves native ordered destinations, bounded caption inputs and original poster media', async () => {
  const f = fixture(),
    result = await f.prepare();
  assert.equal(result.status, 'completed');
  assert.equal(result.data.draftId, f.campaign.id);
  assert.deepEqual(f.campaign.shareDraft.accountIds, ['owned-account']);
  assert.deepEqual(f.campaign.destinations.at(-1).canvasIds, ['poster']);
  assert.equal(f.campaign.shareDraft.uploads.length, 1);
  const caption = f.calls.find((c) => c.url === '/api/captions').body;
  assert.equal(caption.designId, f.campaign.id);
  assert.equal(caption.event.title, 'Library workshop');
  assert.equal(caption.document, undefined);
  assert.equal(caption.canvases, undefined);
  assert.equal(caption.freshness, false);
  assert.equal(
    f.calls.some((c) => c.url === '/api/publish'),
    false,
  );
});

test('submit_share preflight changes nothing, confirmed dispatch uses operationId and repeats return one receipt', async () => {
  const f = fixture();
  await f.prepare();
  const cmd = f.submit(),
    before = JSON.stringify(f.campaign);
  const reviewed = await f.execute(cmd);
  assert.equal(reviewed.status, 'needs_confirmation');
  assert.match(reviewed.summary, /Library workshop/);
  assert.match(reviewed.summary, /Invitation/);
  assert.equal(JSON.stringify(f.campaign), before);
  assert.equal(f.calls.filter((c) => c.url === '/api/publish').length, 0);
  assert.equal(f.storage.size, 0);
  assert.equal((await f.execute(cmd, true)).status, 'accepted');
  assert.equal((await f.execute(cmd, true)).status, 'accepted');
  const sends = f.calls.filter((c) => c.url === '/api/publish');
  assert.equal(sends.length, 1);
  assert.equal(sends[0].body.requestId, cmd.operationId);
  assert.equal(f.campaign.destinations.at(-1).enabled, false);
  assert.equal(f.storage.size, 0);
});

test('confirmed:true without a native preflight never publishes; changed content invalidates exact confirmation', async () => {
  const f = fixture();
  await f.prepare();
  const cmd = f.submit();
  assert.equal((await f.execute(cmd, true)).status, 'unavailable');
  assert.equal(
    f.calls.some((c) => c.url === '/api/publish'),
    false,
  );
  assert.equal((await f.execute(cmd)).status, 'needs_confirmation');
  f.edit((c) => ({
    ...c,
    destinations: c.destinations.map((d) => ({
      ...d,
      caption: 'Edited after review',
    })),
  }));
  assert.equal((await f.execute(cmd, true)).status, 'unavailable');
  assert.equal(
    f.calls.some((c) => c.url === '/api/publish'),
    false,
  );
});

test('lost response preserves exact request bytes across later draft edits; recovery never creates a new operation', async () => {
  const f = fixture();
  await f.prepare();
  const cmd = f.submit();
  await f.execute(cmd);
  f.lose();
  assert.equal((await f.execute(cmd, true)).status, 'failed');
  assert.equal(f.storage.size, 1);
  f.edit((c) => ({
    ...c,
    destinations: c.destinations.map((d) => ({
      ...d,
      caption: 'A newer manual draft',
    })),
  }));
  assert.equal((await f.execute(cmd, true)).status, 'accepted');
  const sends = f.calls.filter((c) => c.url === '/api/publish');
  assert.equal(sends.length, 2);
  assert.deepEqual(sends[0].body, sends[1].body);
  assert.equal(f.campaign.destinations.at(-1).caption, 'A newer manual draft');
  assert.equal(f.campaign.destinations.at(-1).enabled, true);
  assert.equal(f.storage.size, 0);
});

test('prepare_share never guesses WhatsApp recipients or adopts foreign accounts/posters', async () => {
  const f = fixture();
  f.accounts[0].platform = 'whatsapp';
  const ready = await f.prepare();
  assert.equal(ready.status, 'completed');
  assert.match(ready.summary, /contact or group/);
  assert.equal((await f.execute(f.submit())).status, 'failed');
  assert.equal(
    f.calls.some((c) => c.url === '/api/publish'),
    false,
  );
  const foreign = f.command('prepare_share', {
    accountIds: ['foreign'],
    canvasIds: ['poster'],
    placement: 'message',
    instruction: '',
  });
  assert.equal((await f.execute(foreign)).status, 'unavailable');
  const wrongPoster = f.command('prepare_share', {
    accountIds: ['owned-account'],
    canvasIds: ['foreign'],
    placement: 'message',
    instruction: '',
  });
  assert.equal((await f.execute(wrongPoster)).status, 'unavailable');
});

test('provider preflight failure and abort prevent confirmed side effects', async () => {
  const f = fixture();
  await f.prepare();
  f.badPreflight();
  const cmd = f.submit();
  assert.equal((await f.execute(cmd)).status, 'failed');
  assert.equal((await f.execute(cmd, true)).status, 'unavailable');
  const signal = AbortSignal.abort();
  assert.equal(
    (await f.adapter.execute(f.submit(), { confirmed: false, signal })).status,
    'cancelled',
  );
  assert.equal(
    f.calls.some((c) => c.url === '/api/publish'),
    false,
  );
});

test('scheduled confirmation binds exact instant and timezone and rejects a reused operation with new timing', async () => {
  const f = fixture();
  await f.prepare();
  const args = {
    draftId: f.campaign.id,
    action: 'schedule',
    scheduledAt: new Date(Date.now() + 3600_000).toISOString(),
    timeZone: 'America/Edmonton',
  };
  const cmd = f.command('submit_share', args);
  assert.equal((await f.execute(cmd)).status, 'needs_confirmation');
  assert.equal(
    (
      await f.execute(
        {
          ...cmd,
          args: {
            ...args,
            scheduledAt: new Date(Date.now() + 7200_000).toISOString(),
          },
        },
        true,
      )
    ).status,
    'unavailable',
  );
  assert.equal((await f.execute(cmd, true)).status, 'accepted');
  const sent = f.calls.find((c) => c.url === '/api/publish').body;
  assert.equal(sent.schedules[0].at, args.scheduledAt);
  assert.match(sent.schedules[0].label, /America\/Edmonton/);
});

test('receipt actions require matching Event and native failed-only/cancellable capabilities', async () => {
  const f = fixture();
  const base = {
    id: 'receipt',
    designId: f.campaign.id,
    account: f.accounts[0],
    options: { postType: 'post' },
    format: 'post',
    caption: 'Reviewed text',
    media: [
      {
        id: crypto.randomUUID(),
        name: 'Poster',
        kind: 'image',
        contentType: 'image/jpeg',
        width: 1080,
        height: 1080,
        bytes: 1000,
      },
    ],
    canRetry: false,
    canCancel: false,
    status: 'unconfirmed',
  };
  f.receipt(base);
  const cmd = f.command('submit_share', {
    draftId: 'receipt',
    action: 'retry_failed',
    scheduledAt: null,
    timeZone: null,
  });
  assert.equal((await f.execute(cmd)).status, 'unavailable');
  f.receipt({ ...base, status: 'failed', canRetry: true });
  assert.equal((await f.execute(cmd)).status, 'needs_confirmation');
  assert.equal(f.calls.filter((c) => c.method === 'POST').length, 0);
  assert.equal((await f.execute(cmd, true)).status, 'accepted');
  assert.deepEqual(f.calls.find((c) => c.method === 'POST').body, {
    action: 'retry',
    requestId: cmd.operationId,
  });
  const other = f.command('submit_share', {
    draftId: 'receipt',
    action: 'cancel_schedule',
    scheduledAt: null,
    timeZone: null,
  });
  f.receipt({
    ...base,
    designId: 'foreign',
    status: 'scheduled',
    canCancel: true,
  });
  assert.equal((await f.execute(other)).status, 'unavailable');
});

test('TikTok Chat consent is native confirmation evidence and cannot be supplied by the model', async () => {
  const f = fixture();
  f.accounts[0].platform = 'tiktok';
  const args = {
    accountIds: ['owned-account'],
    canvasIds: ['poster'],
    placement: 'post',
    instruction: '',
    destinations: [
      {
        accountId: 'owned-account',
        caption: 'Library workshop.',
        options: {
          privacy: 'PUBLIC_TO_EVERYONE',
          commercialContentType: 'none',
          allowComment: false,
        },
      },
    ],
  };
  assert.equal(
    (await f.execute(f.command('prepare_share', args))).status,
    'completed',
  );
  assert.notEqual(
    f.campaign.destinations.at(-1).options.expressConsentGiven,
    true,
  );
  const cmd = f.submit();
  assert.equal((await f.execute(cmd)).status, 'needs_confirmation');
  assert.equal(
    f.calls.some((c) => c.url === '/api/publish'),
    false,
  );
  assert.notEqual(
    f.campaign.destinations.at(-1).options.expressConsentGiven,
    true,
  );
  assert.equal((await f.execute(cmd, true)).status, 'accepted');
  const target = f.calls.find((c) => c.url === '/api/publish').body.targets[0];
  assert.equal(f.campaign.destinations.at(-1).enabled, false);
  assert.equal(target.options.expressConsentGiven, true);
  assert.equal(target.options.contentPreviewConfirmed, true);
  assert.deepEqual(JSON.parse(target.options.previewBasis), {
    caption: target.caption,
    media: target.media.map((m) => m.id),
  });
  const bad = fixture();
  bad.accounts[0].platform = 'tiktok';
  const unsafe = structuredClone(args);
  unsafe.destinations[0].options.expressConsentGiven = true;
  assert.equal(
    (await bad.execute(bad.command('prepare_share', unsafe))).status,
    'failed',
  );
  assert.equal(
    bad.calls.some((c) => c.url === '/api/publish'),
    false,
  );
});

test('a reloaded ambiguous schedule shows and replays its original instant even after it becomes due', async () => {
  const f = fixture();
  await f.prepare();
  const at = new Date(Date.now() + 3600_000).toISOString();
  const cmd = f.command('submit_share', {
    draftId: f.campaign.id,
    action: 'schedule',
    scheduledAt: at,
    timeZone: 'America/Edmonton',
  });
  await f.execute(cmd);
  f.lose();
  assert.equal((await f.execute(cmd, true)).status, 'failed');
  const original = f.calls.find((c) => c.url === '/api/publish').body;
  const adapter = createShareAgentAdapter(f.context),
    priorNow = Date.now;
  try {
    Date.now = () => priorNow() + 7200_000;
    const reviewed = await adapter.execute(cmd, {
      confirmed: false,
      signal: new AbortController().signal,
    });
    assert.equal(reviewed.status, 'needs_confirmation');
    assert.ok(reviewed.summary.includes(at));
    assert.equal(
      (
        await adapter.execute(cmd, {
          confirmed: true,
          reviewEvidence: displayed(reviewed),
          signal: new AbortController().signal,
        })
      ).status,
      'accepted',
    );
    assert.deepEqual(
      f.calls.filter((c) => c.url === '/api/publish').at(-1).body,
      original,
    );
  } finally {
    Date.now = priorNow;
  }
});

test('a retry with a lost acknowledgement reuses its exact operation ID after the receipt advances', async () => {
  const f = fixture(),
    base = {
      id: 'receipt',
      designId: f.campaign.id,
      account: f.accounts[0],
      options: { postType: 'post' },
      format: 'post',
      caption: 'Reviewed text',
      media: [
        {
          id: crypto.randomUUID(),
          name: 'Poster',
          kind: 'image',
          contentType: 'image/jpeg',
          width: 1080,
          height: 1080,
          bytes: 1000,
        },
      ],
      canRetry: true,
      canCancel: false,
      status: 'failed',
    };
  f.receipt(base);
  const transport = f.context.request;
  let lose = true;
  f.context.request = async (url, init) => {
    const value = await transport(url, init);
    if (url === '/api/publish/receipt' && init?.method === 'POST' && lose) {
      lose = false;
      f.receipt({ ...value.delivery, canRetry: false });
      throw Error('Response lost');
    }
    return value;
  };
  const adapter = createShareAgentAdapter(f.context),
    cmd = f.command('submit_share', {
      draftId: 'receipt',
      action: 'retry_failed',
      scheduledAt: null,
      timeZone: null,
    });
  let evidence;
  const exec = async (confirmed) => {
    const result = await adapter.execute(cmd, {
      confirmed,
      reviewEvidence: evidence,
      signal: new AbortController().signal,
    });
    if (!confirmed) evidence = displayed(result);
    return result;
  };
  assert.equal((await exec(false)).status, 'needs_confirmation');
  assert.equal((await exec(true)).status, 'failed');
  assert.equal((await exec(true)).status, 'accepted');
  const writes = f.calls.filter((c) => c.method === 'POST');
  assert.equal(writes.length, 2);
  assert.deepEqual(writes[0].body, writes[1].body);
});

test('same-name posters retain reverse carousel order and destination-specific prepared frames in the immutable review and canonical send', async () => {
  const f = fixture();
  f.accounts.push({
    ...f.accounts[0],
    id: 'legacy-account',
    name: 'Second Library account',
    provider: 'postproxy',
  });
  f.edit((c) => {
    const first = { ...c.canvases[0], format: 'story' };
    const second = {
      ...first,
      id: 'poster-two',
      document: {
        ...first.document,
        layers: [
          {
            ...first.document.layers[0],
            src: '/api/assets/second-distinct-image',
          },
        ],
      },
    };
    return { ...c, canvases: [first, second] };
  });
  const prepared = await f.execute(
    f.command('prepare_share', {
      accountIds: f.accounts.map((a) => a.id),
      canvasIds: ['poster-two', 'poster'],
      placement: 'carousel',
      instruction: '',
      destinations: f.accounts.map((a) => ({
        accountId: a.id,
        caption: `Exact caption for ${a.name}.\nSecond line.`,
      })),
    }),
  );
  assert.equal(prepared.status, 'completed');
  const cmd = f.submit(),
    result = await f.execute(cmd),
    review = studioNativeReview(result);
  assert.equal(result.status, 'needs_confirmation');
  assert.equal(review.destinations.length, 2);
  assert.equal(Object.isFrozen(review.destinations[0].media[0]), true);
  for (const row of review.destinations) {
    assert.deepEqual(
      row.media.map((m) => m.canvasId),
      ['poster-two', 'poster'],
    );
    assert.deepEqual(
      row.media.map((m) => m.name),
      ['Invitation', 'Invitation'],
    );
    assert.notEqual(
      row.media[0].sourceFingerprint,
      row.media[1].sourceFingerprint,
    );
    assert.notEqual(
      studioReviewMediaUrl(row.media[0]),
      studioReviewMediaUrl(row.media[1]),
    );
  }
  assert.equal(review.destinations[0].media[0].height, 1920);
  assert.equal(review.destinations[1].media[0].height, 1350);
  assert.notEqual(
    review.destinations[0].media[0].id,
    review.destinations[1].media[0].id,
  );
  assert.throws(() => review.destinations[0].media.reverse(), TypeError);
  assert.equal(
    (
      await f.adapter.execute(cmd, {
        confirmed: true,
        signal: new AbortController().signal,
        reviewEvidence: {
          reviewId: review.id,
          mediaKeys: studioReviewMediaKeys(review).reverse(),
        },
      })
    ).status,
    'unavailable',
  );
  assert.equal(f.calls.filter((c) => c.url === '/api/publish').length, 0);
  assert.equal((await f.execute(cmd, true)).status, 'accepted');
  const body = f.calls.find((c) => c.url === '/api/publish').body;
  review.destinations.forEach((row, i) => {
    assert.deepEqual(body.targets[i].media, row.media);
    assert.equal(body.targets[i].caption, row.caption);
    assert.equal(body.targets[i].accountId, row.account.id);
    assert.equal(body.schedules[0].at, row.timing.at);
  });
});

test('TikTok emits no preview or consent assertion with absent, partial, stale, or failed preview evidence', async () => {
  const f = fixture();
  f.accounts[0].platform = 'tiktok';
  await f.execute(
    f.command('prepare_share', {
      accountIds: ['owned-account'],
      canvasIds: ['poster'],
      placement: 'post',
      instruction: '',
      destinations: [
        {
          accountId: 'owned-account',
          caption: 'Library workshop.',
          options: {
            privacy: 'PUBLIC_TO_EVERYONE',
            commercialContentType: 'none',
            allowComment: false,
          },
        },
      ],
    }),
  );
  const cmd = f.submit(),
    preview = await f.execute(cmd),
    review = studioNativeReview(preview);
  assert.equal(preview.status, 'needs_confirmation');
  const valid = displayed(preview);
  for (const evidence of [
    undefined,
    { ...valid, mediaKeys: [] },
    { ...valid, reviewId: crypto.randomUUID() },
    studioReviewEvidence(review, []),
    { ...valid, mediaKeys: ['failed-preview'] },
  ]) {
    const result = await f.adapter.execute(cmd, {
      confirmed: true,
      reviewEvidence: evidence,
      signal: new AbortController().signal,
    });
    assert.equal(result.status, 'unavailable');
  }
  assert.equal(f.calls.filter((c) => c.url === '/api/publish').length, 0);
  assert.equal(
    f.calls.some((c) =>
      c.body?.targets?.some(
        (t) =>
          t.options.contentPreviewConfirmed || t.options.expressConsentGiven,
      ),
    ),
    false,
  );
  assert.equal((await f.execute(cmd, true)).status, 'accepted');
  assert.equal(
    f.calls.find((c) => c.url === '/api/social/review').body.targets[0].options
      .contentPreviewConfirmed,
    true,
  );
});

test('changed source, prepared upload, account identity, or failed preview refresh invalidates a previously displayed snapshot', async () => {
  for (const change of ['source', 'upload', 'account', 'refresh']) {
    const f = fixture();
    await f.prepare();
    const cmd = f.submit(),
      preview = await f.execute(cmd);
    if (change === 'source')
      f.edit((c) => {
        const document = {
          ...c.document,
          layers: [{ ...c.document.layers[0], src: '/api/assets/replacement' }],
        };
        return {
          ...c,
          document,
          canvases: c.canvases.map((p) => ({ ...p, document })),
        };
      });
    if (change === 'upload')
      f.edit((c) => ({
        ...c,
        shareDraft: {
          ...c.shareDraft,
          uploads: c.shareDraft.uploads.map((m) => ({
            ...m,
            id: crypto.randomUUID(),
          })),
        },
      }));
    if (change === 'account') f.accounts[0].name = 'A changed account identity';
    if (change === 'refresh') {
      f.badPreflight();
      assert.equal((await f.execute(cmd)).status, 'failed');
    }
    const result = await f.adapter.execute(cmd, {
      confirmed: true,
      reviewEvidence: displayed(preview),
      signal: new AbortController().signal,
    });
    assert.equal(result.status, 'unavailable', change);
    assert.equal(
      f.calls.filter((c) => c.url === '/api/publish').length,
      0,
      change,
    );
  }
});

test('review carries exact recipient, caption and scheduled instant; missing prepared media is never confirmable', async () => {
  const f = fixture();
  f.accounts[0].platform = 'whatsapp';
  await f.execute(
    f.command('prepare_share', {
      accountIds: ['owned-account'],
      canvasIds: ['poster'],
      placement: 'message',
      instruction: '',
      destinations: [
        {
          accountId: 'owned-account',
          caption: 'Hi Amina.\nSee you at 6.',
          options: {
            conversationId: 'owned-recipient',
            recipientName: 'Amina',
          },
        },
      ],
    }),
  );
  const at = new Date(Date.now() + 3600_000).toISOString();
  const cmd = f.command('submit_share', {
    draftId: f.campaign.id,
    action: 'schedule',
    scheduledAt: at,
    timeZone: 'America/Edmonton',
  });
  const review = studioNativeReview(await f.execute(cmd));
  assert.deepEqual(review.destinations[0].recipient, {
    id: 'owned-recipient',
    name: 'Amina',
    kind: 'conversation',
  });
  assert.equal(review.destinations[0].caption, 'Hi Amina.\nSee you at 6.');
  assert.deepEqual(review.destinations[0].timing, {
    at,
    label: 'Scheduled · America/Edmonton',
    timeZone: 'America/Edmonton',
  });
  f.edit((c) => ({ ...c, shareDraft: { ...c.shareDraft, uploads: [] } }));
  assert.equal((await f.execute(f.submit())).status, 'failed');
  assert.equal((await f.execute(cmd, true)).status, 'unavailable');
  assert.equal(f.calls.filter((c) => c.url === '/api/publish').length, 0);
});

test('an ambiguous saved request cannot be swapped after its native media review', async () => {
  const f = fixture();
  await f.prepare();
  const cmd = f.submit();
  await f.execute(cmd);
  f.lose();
  assert.equal((await f.execute(cmd, true)).status, 'failed');
  const key = `irsal-send:${f.campaign.id}`,
    pending = JSON.parse(f.storage.get(key));
  pending.targets[0].caption = 'Unreviewed replacement';
  f.storage.set(key, JSON.stringify(pending));
  assert.equal((await f.execute(cmd, true)).status, 'unavailable');
  assert.equal(f.calls.filter((c) => c.url === '/api/publish').length, 1);
});

function addPosters(f) {
  f.edit((c) => ({
    ...c,
    canvases: [
      ...c.canvases,
      { ...structuredClone(c.canvases[0]), id: 'program', name: 'Design 2' },
      {
        ...structuredClone(c.canvases[0]),
        id: 'story',
        name: 'Design 3',
        format: 'story',
      },
    ],
  }));
}
function mixed(f, mode) {
  return f.command('prepare_share', {
    mode,
    instruction: '',
    destinations: [
      {
        accountId: f.accounts[0].id,
        placement: 'post',
        selection: { mode: 'custom', canvasIds: ['poster'] },
      },
      {
        accountId: f.accounts[0].id,
        placement: 'carousel',
        selection: { mode: 'custom', canvasIds: ['program', 'poster'] },
      },
      {
        accountId: f.accounts[0].id,
        placement: 'story',
        selection: { mode: 'custom', canvasIds: ['story'] },
      },
    ],
  });
}
test('native and Chat share loading/error/default-none/subset/override and refresh account resolution', async () => {
  for (const scenario of [
    'slow',
    'error',
    'none',
    'subset',
    'override',
    'refresh',
    'refresh-error',
    'unset',
  ]) {
    const f = fixture();
    f.accounts.push({ ...f.accounts[0], id: 'second-account' });
    const read = {
      url: organizationAccountDefaultsUrl(f.campaign.campaignId),
      data: ['slow', 'error'].includes(scenario)
        ? null
        : {
            organizationId: f.campaign.campaignId,
            revision: scenario === 'unset' ? 0 : 1,
            connectedAccountIds: scenario === 'none' ? [] : ['second-account'],
          },
      busy: ['slow', 'refresh'].includes(scenario),
      error: ['error', 'refresh-error'].includes(scenario) ? 'Offline' : '',
    };
    if (scenario === 'override')
      f.edit((c) => ({
        ...c,
        organizationOverrides: { connectedAccountIds: [f.accounts[0].id] },
      }));
    f.context.getAccountChoice = () =>
      resolveShareAccountChoice(f.campaign, read);
    const native = resolvedShareAccounts(
      f.campaign,
      f.accounts,
      f.context.getAccountChoice(),
    );
    const permitted = native.some((a) => a.id === f.accounts[0].id);
    const result = await f.prepare();
    assert.equal(result.status === 'completed', permitted, scenario);
    if (!permitted) {
      assert.equal(f.calls.length, 0, scenario);
      assert.equal(f.campaign.destinations.length, 0, scenario);
      assert.match(result.summary, /loading|Retry|event_accounts/);
    }
    if (scenario === 'refresh' || scenario === 'refresh-error') {
      const allowed = await f.execute(
        f.command('prepare_share', {
          accountIds: ['second-account'],
          placement: 'post',
          canvasIds: ['poster'],
          instruction: '',
        }),
      );
      assert.equal(allowed.status, 'completed', scenario);
    }
  }
});
test('late organization responses and changed choices invalidate Chat preparation/review without widening accounts', async () => {
  const f = fixture();
  await f.prepare();
  const cmd = f.submit();
  assert.equal((await f.execute(cmd)).status, 'needs_confirmation');
  f.edit((c) => ({ ...c, organizationOverrides: { connectedAccountIds: [] } }));
  assert.equal((await f.execute(cmd, true)).status, 'unavailable');
  assert.equal(f.calls.filter((c) => c.url === '/api/publish').length, 0);
  const oldChoice = {
    eventId: f.campaign.id,
    organizationId: f.campaign.campaignId,
    status: 'resolved',
    accountIds: null,
    source: 'unset',
    refreshing: false,
    error: '',
  };
  f.context.getAccountChoice = () => oldChoice;
  f.edit((c) => ({
    ...c,
    campaignId: crypto.randomUUID(),
    organizationOverrides: undefined,
  }));
  assert.match((await f.prepare()).summary, /account choices changed/);
});
test('merge adds multiple types/accounts and preserves unrelated captions/options/selection; replace and remove are explicit', async () => {
  const f = fixture();
  addPosters(f);
  assert.equal((await f.execute(mixed(f))).status, 'completed');
  assert.deepEqual(
    reviewDestinations(f.campaign, f.accounts).map(sharePostType),
    ['post', 'carousel', 'story'],
  );
  f.edit((c) => ({
    ...c,
    destinations: c.destinations.map((d) =>
      sharePostType(d) === 'post'
        ? {
            ...d,
            caption: 'Manually edited',
            options: { ...d.options, altText: 'My description' },
          }
        : d,
    ),
  }));
  const preserved = structuredClone(f.campaign.destinations);
  f.accounts.push({
    ...f.accounts[0],
    id: 'second-account',
    platform: 'linkedin',
  });
  assert.equal(
    (
      await f.execute(
        f.command('prepare_share', {
          instruction: '',
          destinations: [{ accountId: 'second-account', placement: 'post' }],
        }),
      )
    ).status,
    'completed',
  );
  assert.deepEqual(f.campaign.destinations.slice(0, 3), preserved);
  assert.deepEqual(f.campaign.shareDraft.accountIds, [
    'owned-account',
    'second-account',
  ]);
  const beforeRemoveCalls = f.calls.length;
  assert.equal(
    (
      await f.execute(
        f.command('prepare_share', {
          mode: 'remove',
          instruction: '',
          destinations: [{ accountId: 'owned-account', placement: 'story' }],
        }),
      )
    ).status,
    'completed',
  );
  assert.equal(f.calls.length, beforeRemoveCalls);
  assert.deepEqual(
    reviewDestinations(f.campaign, f.accounts).map(sharePostType),
    ['post', 'carousel', 'post'],
  );
  assert.equal(
    f.campaign.destinations.find((d) => sharePostType(d) === 'story')
      .canvasIds[0],
    'story',
  );
  assert.equal(
    (
      await f.execute(
        f.command('prepare_share', {
          mode: 'replace',
          accountIds: ['owned-account'],
          placement: 'story',
          canvasIds: ['story'],
          instruction: '',
        }),
      )
    ).status,
    'completed',
  );
  assert.deepEqual(
    reviewDestinations(f.campaign, f.accounts).map(sharePostType),
    ['story'],
  );
  assert.deepEqual(f.campaign.shareDraft.accountIds, ['owned-account']);
  assert.equal(
    f.campaign.destinations.find((d) => sharePostType(d) === 'post').caption,
    'Manually edited',
  );
});
test('saved carousel choice preserves exact order and binding; group edits synchronize and explicit custom selection detaches', async () => {
  const f = fixture();
  addPosters(f);
  f.edit((c) => ({
    ...c,
    carouselGroups: [
      {
        id: 'group-one',
        name: 'Program first',
        canvasIds: ['program', 'poster'],
      },
      {
        id: 'group-two',
        name: 'Announcement first',
        canvasIds: ['poster', 'program'],
      },
    ],
  }));
  const prepare = (selection) =>
    f.execute(
      f.command('prepare_share', {
        instruction: '',
        destinations: [
          { accountId: 'owned-account', placement: 'carousel', selection },
        ],
      }),
    );
  const ambiguous = await prepare();
  assert.equal(ambiguous.status, 'unavailable');
  assert.match(ambiguous.summary, /groupId/);
  assert.equal(
    (await prepare({ mode: 'group', groupId: 'group-one' })).status,
    'completed',
  );
  let d = reviewDestinations(f.campaign, f.accounts)[0];
  assert.deepEqual(d.canvasIds, ['program', 'poster']);
  assert.equal(d.options.carouselGroupId, 'group-one');
  assert.equal(
    reviewDestinations(f.campaign, f.accounts).length,
    1,
    'no implicit Post added',
  );
  assert.equal((await prepare()).status, 'completed');
  assert.equal(
    reviewDestinations(f.campaign, f.accounts)[0].options.carouselGroupId,
    'group-one',
  );
  f.edit((c) =>
    syncShareGroups({
      ...c,
      carouselGroups: c.carouselGroups.map((g) =>
        g.id === 'group-one' ? { ...g, canvasIds: ['poster', 'program'] } : g,
      ),
    }),
  );
  d = reviewDestinations(f.campaign, f.accounts)[0];
  assert.deepEqual(d.canvasIds, ['poster', 'program']);
  assert.equal(d.options.contentPreviewConfirmed, false);
  assert.equal(
    (await prepare({ mode: 'custom', canvasIds: ['program', 'poster'] }))
      .status,
    'completed',
  );
  assert.equal(
    reviewDestinations(f.campaign, f.accounts)[0].options.carouselGroupId,
    undefined,
  );
  assert.equal((await prepare()).status, 'completed');
  assert.equal(
    reviewDestinations(f.campaign, f.accounts)[0].options.carouselGroupId,
    undefined,
    'caption/options-only updates retain custom media',
  );
});
test('legacy exact group IDs retain binding, implicit detachment is rejected and nonexistent groups never save', async () => {
  const f = fixture();
  addPosters(f);
  f.edit((c) => ({
    ...c,
    carouselGroups: [
      { id: 'group', name: 'Saved', canvasIds: ['program', 'poster'] },
    ],
  }));
  const legacy = (canvasIds) =>
    f.execute(
      f.command('prepare_share', {
        instruction: '',
        accountIds: ['owned-account'],
        placement: 'carousel',
        canvasIds,
      }),
    );
  assert.equal((await legacy(['program', 'poster'])).status, 'completed');
  assert.equal(
    reviewDestinations(f.campaign, f.accounts)[0].options.carouselGroupId,
    'group',
  );
  assert.match(
    (await legacy(['poster', 'program'])).summary,
    /deliberately detach/,
  );
  const snapshot = structuredClone(f.campaign);
  const wrong = await f.execute(
    f.command('prepare_share', {
      instruction: '',
      destinations: [
        {
          accountId: 'owned-account',
          placement: 'carousel',
          selection: { mode: 'group', groupId: 'missing' },
        },
      ],
    }),
  );
  assert.equal(wrong.status, 'unavailable');
  assert.deepEqual(f.campaign, snapshot);
});
test('subset submission reviews/queues only requested combinations and requires its own exact subsequent review', async () => {
  const f = fixture();
  addPosters(f);
  await f.execute(mixed(f));
  const [post, carousel, story] = reviewDestinations(f.campaign, f.accounts);
  const cmd = {
    ...f.submit(),
    args: { ...f.submit().args, destinationIds: [carousel.id, story.id] },
  };
  const review = await f.execute(cmd);
  assert.equal(review.status, 'needs_confirmation');
  assert.deepEqual(
    studioNativeReview(review).destinations.map((d) => d.id),
    [carousel.id, story.id],
  );
  assert.deepEqual(
    studioNativeReview(review).destinations[0].media.map((m) => m.canvasId),
    ['program', 'poster'],
  );
  assert.equal((await f.execute(cmd, true)).status, 'accepted');
  assert.deepEqual(
    f.calls
      .filter((c) => c.url === '/api/publish')[0]
      .body.targets.map((t) => t.id),
    [carousel.id, story.id],
  );
  assert.equal(
    f.campaign.destinations.find((d) => d.id === post.id).enabled,
    true,
  );
  const second = {
    ...f.submit(),
    args: { ...f.submit().args, destinationIds: [post.id] },
  };
  assert.equal((await f.execute(second, true)).status, 'unavailable');
  assert.equal((await f.execute(second)).status, 'needs_confirmation');
  assert.equal((await f.execute(second, true)).status, 'accepted');
});
test('subset recovery preserves immutable recipients/timing and cannot silently drop a target', async () => {
  const f = fixture();
  addPosters(f);
  await f.execute(mixed(f));
  const ids = reviewDestinations(f.campaign, f.accounts)
    .slice(1)
    .map((d) => d.id);
  const cmd = {
    ...f.submit(),
    args: { ...f.submit().args, destinationIds: ids },
  };
  await f.execute(cmd);
  f.lose();
  assert.equal((await f.execute(cmd, true)).status, 'failed');
  const again = createShareAgentAdapter(f.context);
  const truncated = {
    ...cmd,
    args: { ...cmd.args, destinationIds: ids.slice(0, 1) },
  };
  const bad = await again.execute(truncated, {
    confirmed: false,
    signal: new AbortController().signal,
  });
  assert.equal(bad.status, 'unavailable');
  assert.match(bad.summary, /original destination set/);
  const third = createShareAgentAdapter(f.context);
  f.context.getAccountChoice = () => ({
    eventId: f.campaign.id,
    organizationId: f.campaign.campaignId,
    status: 'error',
    error: 'Offline',
  });
  const review = await third.execute(cmd, {
    confirmed: false,
    signal: new AbortController().signal,
  });
  assert.equal(
    review.status,
    'needs_confirmation',
    'already accepted request recovery is independent of a new default read',
  );
  assert.equal(
    (
      await third.execute(cmd, {
        confirmed: true,
        signal: new AbortController().signal,
        reviewEvidence: displayed(review),
      })
    ).status,
    'accepted',
  );
  const sends = f.calls.filter((c) => c.url === '/api/publish');
  assert.deepEqual(sends[0].body, sends[1].body);
});
test('invalid subsets and consent fields fail without publishing or mutating a draft', async () => {
  const f = fixture();
  await f.prepare();
  const id = f.campaign.destinations[0].id;
  for (const destinationIds of [[], ['missing'], [id, id]]) {
    const cmd = { ...f.submit(), args: { ...f.submit().args, destinationIds } };
    assert.notEqual((await f.execute(cmd)).status, 'needs_confirmation');
  }
  const before = structuredClone(f.campaign);
  const forged = await f.execute(
    f.command('prepare_share', {
      instruction: '',
      destinations: [
        {
          accountId: 'owned-account',
          placement: 'post',
          options: { previewBasis: 'forged', expressConsentGiven: true },
        },
      ],
    }),
  );
  assert.equal(forged.status, 'failed');
  assert.deepEqual(f.campaign, before);
  assert.equal(
    f.calls.some((c) => c.url === '/api/publish'),
    false,
  );
});

test('Chat carousel inference uses the saved event revision, respects manual groups and keeps ambiguous legacy selection manual', async () => {
  const f = fixture();
  addPosters(f);
  let calls = 0,
    selection = ['program', 'poster'];
  const native = f.context.request;
  f.context.request = async (url, init) => {
    if (url !== '/api/social/carousel') return native(url, init);
    calls++;
    const body = JSON.parse(init.body);
    assert.equal(body.eventId, f.campaign.id);
    assert.equal(body.revision, f.campaign.revision);
    assert.equal(body.accountId, 'owned-account');
    return { canvasIds: selection };
  };
  const command = () =>
    f.command('prepare_share', {
      instruction: '',
      destinations: [{ accountId: 'owned-account', placement: 'carousel' }],
    });
  const exec = () =>
    createShareAgentAdapter(f.context).execute(command(), {
      confirmed: false,
      signal: new AbortController().signal,
    });
  assert.equal((await exec()).status, 'completed');
  assert.deepEqual(
    reviewDestinations(f.campaign, f.accounts)[0].canvasIds,
    selection,
  );
  assert.equal(calls, 1);
  f.edit((c) => ({ ...c, destinations: [], shareDraft: undefined }));
  selection = [];
  assert.equal((await exec()).status, 'unavailable');
  assert.equal(f.campaign.destinations.length, 0);
  f.edit((c) => ({
    ...c,
    carouselGroups: [
      { id: 'group', name: 'Manual', canvasIds: ['poster', 'program'] },
    ],
  }));
  assert.equal((await exec()).status, 'completed');
  assert.equal(calls, 2, 'manual group must skip inference');
  assert.equal(
    reviewDestinations(f.campaign, f.accounts)[0].options.carouselGroupId,
    'group',
  );
});
test('a late carousel response cannot overwrite an Event edit or use newly excluded accounts', async () => {
  for (const change of ['event', 'choices']) {
    const f = fixture();
    addPosters(f);
    let release;
    const waiting = new Promise((resolve) => {
      release = resolve;
    });
    const native = f.context.request;
    f.context.request = async (url, init) =>
      url === '/api/social/carousel' ? waiting : native(url, init);
    const adapter = createShareAgentAdapter(f.context);
    const task = adapter.execute(
      f.command('prepare_share', {
        instruction: '',
        destinations: [{ accountId: 'owned-account', placement: 'carousel' }],
      }),
      { confirmed: false, signal: new AbortController().signal },
    );
    if (change === 'event') f.edit((c) => ({ ...c, name: 'A later edit' }));
    else
      f.context.getAccountChoice = () => ({
        eventId: f.campaign.id,
        organizationId: f.campaign.campaignId,
        status: 'resolved',
        accountIds: [],
        source: 'organization',
        refreshing: false,
        error: '',
      });
    release({ canvasIds: ['poster', 'program'] });
    const result = await task;
    assert.equal(result.status, 'unavailable');
    assert.match(result.summary, /changed/);
    assert.equal(f.campaign.destinations.length, 0);
    assert.equal(f.calls.length, 0);
  }
});
test('known default refresh/error does not invalidate an unchanged exact review', async () => {
  const f = fixture();
  let read = {
    url: organizationAccountDefaultsUrl(f.campaign.campaignId),
    data: {
      organizationId: f.campaign.campaignId,
      revision: 1,
      connectedAccountIds: ['owned-account'],
    },
    busy: false,
    error: '',
  };
  f.context.getAccountChoice = () =>
    resolveShareAccountChoice(f.campaign, read);
  await f.prepare();
  const cmd = f.submit();
  assert.equal((await f.execute(cmd)).status, 'needs_confirmation');
  read = { ...read, busy: true };
  assert.equal(f.context.getAccountChoice().status, 'resolved');
  read = { ...read, busy: false, error: 'Refresh failed' };
  assert.equal((await f.execute(cmd, true)).status, 'accepted');
});
