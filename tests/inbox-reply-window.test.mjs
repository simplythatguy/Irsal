import test from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { loadModule } from './fixtures/read-state-harness.mjs';

class ApiError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
const object = (value) =>
  value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const objects = (value) => (Array.isArray(value) ? value.map(object) : []);

function fixture() {
  const now = Date.now(),
    accountId = 'aaaaaaaaaaaaaaaaaaaaaaaa',
    profileId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
  const incoming = (id, hours) => ({
    id,
    direction: 'incoming',
    message: id,
    createdAt: new Date(now - hours * 3600000).toISOString(),
  });
  const state = {
    latest: [incoming('recent-incoming', 1)],
    older: [incoming('old-incoming', 72)],
    calls: [],
    writes: [],
  };
  const db = {
    prepare() {
      return {
        bind() {
          return this;
        },
        async run() {},
        async all() {
          return { results: [] };
        },
      };
    },
  };
  const inbox = loadModule('lib/social-inbox.ts', {
    zod: { z },
    './social-media': {
      verifiedSocialMedia() {
        throw Error('Not used');
      },
      signedInboxMediaUrl() {
        throw Error('Not used');
      },
    },
    './server': {
      ApiError,
      database: () => db,
      runtimeEnv: () => ({ ZERNIO_API_KEY: 'offline-fixture' }),
    },
    './request-user': { requestUser: () => ({ id: 'owner' }) },
    './zernio-accounts': {
      ownedZernioGroups: async () => [{ provider_id: profileId }],
      zernioId: (value) => value,
    },
    './zernio': {
      ZernioError: ApiError,
      zernioProfile: (value) => value,
      async zernio(path) {
        state.calls.push(path);
        if (path.startsWith('accounts?'))
          return {
            accounts: [
              {
                _id: accountId,
                profileId,
                isActive: true,
                platform: 'instagram',
              },
            ],
          };
        if (path.startsWith('inbox/conversations/conversation-a/messages?')) {
          const older = path.includes('cursor=older-page');
          return {
            messages: older ? state.older : state.latest,
            pagination: {
              hasMore: !older,
              ...(!older ? { nextCursor: 'older-page' } : {}),
            },
          };
        }
        if (path.startsWith('inbox/conversations/conversation-a?'))
          return {
            data: {
              id: 'conversation-a',
              accountId,
              platform: 'instagram',
              status: 'active',
              participantName: 'Attendee',
            },
          };
        throw Error('Unexpected provider path ' + path);
      },
    },
    './social-state': { object, objects },
    './social-contract': { safeWebUrl: (value) => value },
    './zernio-operation': {
      executeSocialOperation: async (input) => {
        state.writes.push(input);
        return { requestId: input.requestId, status: 'accepted' };
      },
      operationReceipt: (row) => row,
    },
    './social-inbox-contract': {
      inboxWriteSchema: z.object({
        requestId: z.string(),
        accountId: z.string(),
        conversationId: z.string(),
        message: z.string(),
      }),
    },
  });
  return { ...inbox, state, accountId, incoming };
}

test('older history retains current reply eligibility without replacing the requested message page', async () => {
  const f = fixture();
  const latest = await f.inboxThread(f.accountId, 'conversation-a');
  const earlier = await f.inboxThread(
    f.accountId,
    'conversation-a',
    latest.nextCursor,
  );
  assert.equal(latest.canReply, true);
  assert.equal(earlier.canReply, true);
  assert.equal(earlier.replyUnavailable, null);
  assert.deepEqual(
    earlier.messages.map((message) => message.id),
    ['old-incoming'],
  );
  assert.equal(earlier.nextCursor, null);
});

test('history requests use fresh latest evidence and fail closed when the real window expires', async () => {
  const f = fixture();
  assert.equal(
    (await f.inboxThread(f.accountId, 'conversation-a')).canReply,
    true,
  );
  f.state.latest = [f.incoming('expired-incoming', 25)];
  const earlier = await f.inboxThread(
    f.accountId,
    'conversation-a',
    'older-page',
  );
  assert.equal(earlier.canReply, false);
  assert.match(earlier.replyUnavailable, /reply window is closed/);
});

test('a missing or foreign newest incoming message cannot open the reply window', async () => {
  const f = fixture();
  f.state.latest = [
    { ...f.incoming('foreign-incoming', 1), accountId: 'other-account' },
  ];
  assert.equal(
    (await f.inboxThread(f.accountId, 'conversation-a', 'older-page')).canReply,
    false,
  );
  f.state.latest = [];
  assert.equal(
    (await f.inboxThread(f.accountId, 'conversation-a', 'older-page')).canReply,
    false,
  );
});

test('an unavailable newest page rejects the history read instead of inventing eligibility', async () => {
  const f = fixture();
  f.state.latest = null;
  await assert.rejects(
    f.inboxThread(f.accountId, 'conversation-a', 'older-page'),
    /Messages could not be read/,
  );
});

test('sending rechecks the latest reply window and does not dispatch a closed-window write', async () => {
  const f = fixture();
  assert.equal(
    (await f.inboxThread(f.accountId, 'conversation-a', 'older-page')).canReply,
    true,
  );
  f.state.latest = [f.incoming('expired-incoming', 25)];
  await assert.rejects(
    f.sendInboxMessage({
      requestId: 'request-a',
      accountId: f.accountId,
      conversationId: 'conversation-a',
      message: 'Hello',
    }),
    /reply window is closed/,
  );
  assert.equal(f.state.writes.length, 0);
});
