/** A stateful stand-in for https://zernio.com/api/v1 used only by the keyless
 * local runtime. Connections succeed instantly, posts publish instantly to
 * example.com permalinks and metrics are small deterministic numbers. */

export type OfflineStore = {
  read<T>(key: string): Promise<T | undefined>;
  write(key: string, value: unknown): Promise<void>;
};

const PLATFORM_NAMES = {
  instagram: 'Instagram',
  whatsapp: 'WhatsApp',
  twitter: 'X',
  youtube: 'YouTube',
  linkedin: 'LinkedIn',
  discord: 'Discord',
  slack: 'Slack',
  tiktok: 'TikTok',
} as const;
type Platform = keyof typeof PLATFORM_NAMES;

type Account = {
  _id: string;
  profileId: string;
  platform: Platform;
  displayName: string;
  username: string;
  isActive: true;
  needsReconnection: false;
  enabled: true;
  metadata: Record<string, never>;
};
type PostTarget = {
  accountId: string;
  platform: Platform;
  status: 'published' | 'cancelled';
  platformPostId: string;
  platformPostUrl: string;
  publishedAt: string;
  removedFromPlatformAt?: string;
};
type Post = {
  _id: string;
  content: string;
  mediaItems: { url: string; type: string }[];
  status: 'published';
  platforms: [PostTarget];
};
type Conversation = {
  id: string;
  accountId: string;
  platform: Platform;
  participantName: string;
  participantId: string;
  status: 'active' | 'archived';
  /** Sample threads: [direction, text, minutes ago]. */
  script?: [Message['direction'], string, number][];
  unread?: number;
};
type Message = {
  id: string;
  conversationId: string;
  accountId: string;
  direction: 'incoming' | 'outgoing';
  message: string;
  createdAt: string;
  deliveryStatus?: 'delivered';
  deliveredAt?: string;
  attachments: { type: string; url: string }[];
};
type State = {
  profiles: Record<string, { name: string }>;
  accounts: Account[];
  posts: Record<string, Post>;
  conversations: Record<string, Conversation>;
  messages: Message[];
  /** Responses to keyed writes, so an ambiguous client retry converges. */
  replies: Record<string, Result>;
};
type Result = [status: number, body: unknown];
type Context = {
  state: State;
  params: string[];
  query: URLSearchParams;
  body: Record<string, unknown>;
  now: number;
};
type Route = [
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  pattern: RegExp,
  handle: (context: Context) => Result,
];

const STATE_KEY = 'zernio/state';
const hex = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
const text = (value: unknown) => (typeof value === 'string' ? value : '');
const iso = (time: number) => new Date(time).toISOString();
const missing = (what: string): Result => [
  404,
  { error: `${what} not found.` },
];
const invalid = (error: string): Result => [400, { error }];
const listed = (key: string, items: unknown[]): Result => [
  200,
  { [key]: items, pagination: { hasMore: false, total: items.length } },
];
const isPlatform = (value: string): value is Platform =>
  Object.hasOwn(PLATFORM_NAMES, value);

function account(state: State, id: string) {
  return state.accounts.find((a) => a._id === id);
}

function removeAccounts(state: State, removed: (a: Account) => boolean) {
  const gone = new Set(state.accounts.filter(removed).map((a) => a._id));
  state.accounts = state.accounts.filter((a) => !gone.has(a._id));
  for (const c of Object.values(state.conversations))
    if (gone.has(c.accountId)) delete state.conversations[c.id];
}

function connect({ state, params, query }: Context): Result {
  const [platform] = params,
    profileId = query.get('profileId') ?? '',
    redirect = query.get('redirect_url') ?? '';
  if (!isPlatform(platform)) return invalid('Unsupported platform.');
  if (!state.profiles[profileId]) return missing('Profile');
  if (!URL.canParse(redirect)) return invalid('redirect_url is required.');
  // Reconnecting a platform refreshes its existing sandbox account.
  const existing = state.accounts.find(
    (a) => a.profileId === profileId && a.platform === platform,
  );
  if (!existing) {
    const created: Account = {
      _id: hex(),
      profileId,
      platform,
      displayName: `Sandbox ${PLATFORM_NAMES[platform]}`,
      username: `sandbox_${platform}`,
      isActive: true,
      needsReconnection: false,
      enabled: true,
      metadata: {},
    };
    state.accounts.push(created);
    const conversation = `sandbox-${created._id}`;
    state.conversations[conversation] = {
      id: conversation,
      accountId: created._id,
      platform,
      participantName: 'Sandbox contact',
      participantId: '15550100000',
      status: 'active',
    };
  }
  // Sample threads are added once per account, so reconnecting an account
  // created before a sample existed brings it in without duplicating any.
  const owner =
    existing ??
    state.accounts.find((a) => a.profileId === profileId && a.platform === platform)!;
  for (const [index, sample] of (SAMPLE_THREADS[platform] ?? []).entries()) {
    const id = `sample-${index}-${owner._id}`;
    state.conversations[id] ??= {
      id,
      accountId: owner._id,
      platform,
      status: 'active',
      ...sample,
    };
  }
  return [200, { authUrl: redirect }];
}

type SampleThread = Pick<
  Conversation,
  'participantName' | 'participantId' | 'script' | 'unread'
>;
const HOUR = 60;
const DAY = 24 * HOUR;

/** Realistic threads spread over today, yesterday, this week and earlier, so
 * the local Inbox shows a lived-in list. WhatsApp sandboxes reach only their
 * activated phone, so they keep the single sandbox contact. */
const SAMPLE_THREADS: Partial<Record<Platform, SampleThread[]>> = {
  instagram: [
    {
      participantName: 'Sara Ahmed',
      participantId: 'sara.ahmed',
      unread: 1,
      script: [
        ['incoming', 'Hi! Is this open to non-students?', 26 * HOUR],
        ['outgoing', 'Yes, everyone is welcome. Registration is free.', 25 * HOUR],
        ['incoming', 'Is there parking near the venue?', 2],
      ],
    },
    {
      participantName: 'Jon Park',
      participantId: 'jonpark',
      unread: 2,
      script: [
        ['incoming', 'Just registered!', 75],
        ['incoming', 'Count me in, bringing two friends', 64],
      ],
    },
    {
      participantName: 'Lina Moreau',
      participantId: 'lina.m',
      script: [
        ['incoming', 'Do I need to print my ticket?', 30 * HOUR],
        ['outgoing', 'No, the code on your phone works at the door.', 29 * HOUR],
        ['incoming', 'Thank you! See you Friday', 28 * HOUR],
      ],
    },
    {
      participantName: 'Dev Kapoor',
      participantId: 'devkapoor',
      script: [['incoming', 'Do you need volunteers for setup?', 3 * DAY]],
    },
    {
      participantName: 'Maya Chen',
      participantId: 'maya.chen',
      script: [
        ['incoming', 'Loved last month’s night. When is the next one?', 12 * DAY],
        ['outgoing', 'Soon! We’ll post the date here first.', 12 * DAY - 30],
      ],
    },
  ],
  twitter: [
    {
      participantName: 'Omar Haddad',
      participantId: 'omarhaddad',
      unread: 1,
      script: [['incoming', 'Will there be a livestream for people abroad?', 40]],
    },
    {
      participantName: 'Priya Nair',
      participantId: 'priyanair',
      script: [
        ['incoming', 'Can I bring my own camera?', 27 * HOUR],
        ['outgoing', 'Of course, no flash during the sets please.', 26 * HOUR],
      ],
    },
    {
      participantName: 'Leo Martins',
      participantId: 'leomartins',
      script: [['incoming', 'Is the terrace covered if it rains?', 4 * DAY]],
    },
    {
      participantName: 'Hana Ito',
      participantId: 'hana_ito',
      script: [['incoming', 'Are tickets transferable?', 9 * DAY]],
    },
  ],
};

/** A sample contact list, filtered by name like the provider's search. */
const SAMPLE_CONTACTS = [
  ['Sara Ahmed', 'sara@example.com', ['Instagram', 'Regular'], 4],
  ['Jon Park', 'jon@example.com', ['Instagram', 'Volunteer'], 70],
  ['Lina Moreau', '', ['Instagram', 'Rooftop Jazz Night'], 20 * 60],
  ['Dev Kapoor', 'dev@example.com', ['Volunteer'], 3 * 24 * 60],
  ['Rania Taha', '', ['WhatsApp', 'Speaker'], 5 * 24 * 60],
] as const;
function sampleContacts(now: number) {
  return SAMPLE_CONTACTS.map(([name, email, tags, minutes], index) => ({
    id: `contact-${index}`,
    name,
    email,
    tags,
    isSubscribed: index !== 4,
    isBlocked: false,
    updatedAt: iso(now - minutes * 60_000),
  }));
}

function createPost({ state, body, now }: Context): Result {
  const [target, ...extra] = Array.isArray(body.platforms)
    ? (body.platforms as Record<string, unknown>[])
    : [];
  const owner = account(state, text(target?.accountId));
  if (!owner || extra.length || owner.platform !== target.platform)
    return invalid('Choose one connected account.');
  const id = hex();
  const post: Post = {
    _id: id,
    content: text(body.content),
    mediaItems: Array.isArray(body.mediaItems)
      ? (body.mediaItems as Record<string, unknown>[]).map((m) => ({
          url: text(m.url),
          type: text(m.type),
        }))
      : [],
    status: 'published',
    platforms: [
      {
        accountId: owner._id,
        platform: owner.platform,
        status: 'published',
        platformPostId: `sandbox-${id}`,
        platformPostUrl: `https://example.com/sandbox/${owner.platform}/${id}`,
        publishedAt: iso(now),
      },
    ],
  };
  state.posts[id] = post;
  return [201, { post }];
}

/** Small stable numbers derived from the post ID; never real engagement. */
function postAnalytics({ state, query }: Context): Result {
  const post = state.posts[query.get('postId') ?? ''];
  const target = post?.platforms[0];
  if (!target || target.accountId !== query.get('accountId'))
    return [200, { platformAnalytics: [] }];
  const seed = Number.parseInt(post._id.slice(-6), 16);
  const impressions = 120 + (seed % 380);
  return [
    200,
    {
      platformAnalytics: [
        {
          accountId: target.accountId,
          platform: target.platform,
          syncStatus: 'synced',
          analytics: {
            lastUpdated: target.publishedAt,
            impressions,
            reach: Math.round(impressions * 0.8),
            likes: 6 + (seed % 30),
            comments: seed % 6,
            shares: seed % 5,
            saves: seed % 7,
            clicks: seed % 12,
          },
        },
      ],
    },
  ];
}

function conversationView(state: State, c: Conversation, now: number) {
  const last = messagesOf(state, c, now).at(-1);
  return {
    ...c,
    lastMessage: last?.message ?? '',
    updatedTime: last?.createdAt ?? iso(now),
    unreadCount: c.unread ?? 0,
  };
}

/** The contact's greeting stays five minutes old so WhatsApp's 24-hour reply
 * window is always open locally. */
function messagesOf(state: State, c: Conversation, now: number): Message[] {
  const opening: Message[] = c.script?.map(([direction, message, minutes], index) => ({
    id: `${c.id}-${index}`,
    conversationId: c.id,
    accountId: c.accountId,
    direction,
    message,
    createdAt: iso(now - minutes * 60_000),
    ...(direction === 'outgoing' ? { deliveryStatus: 'delivered' as const } : {}),
    attachments: [],
  })) ?? [
    {
      id: `welcome-${c.id}`,
      conversationId: c.id,
      accountId: c.accountId,
      direction: 'incoming' as const,
      message: 'Hi! I am a sandbox contact for local testing.',
      createdAt: iso(now - 5 * 60_000),
      attachments: [],
    },
  ];
  return [
    ...opening,
    ...state.messages.filter((m) => m.conversationId === c.id),
  ].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

function ownedConversation(state: State, id: string, accountId: string | null) {
  const c = state.conversations[id];
  return c && (!accountId || c.accountId === accountId) ? c : undefined;
}

const routes: Route[] = [
  [
    'POST',
    /^profiles$/,
    ({ state, body }) => {
      const id = hex();
      state.profiles[id] = { name: text(body.name) };
      return [201, { profile: { _id: id, name: text(body.name) } }];
    },
  ],
  [
    'DELETE',
    /^profiles\/([a-f0-9]{24})$/,
    ({ state, params: [id] }) => {
      if (!state.profiles[id]) return missing('Profile');
      delete state.profiles[id];
      removeAccounts(state, (a) => a.profileId === id);
      return [200, { success: true }];
    },
  ],
  [
    'GET',
    /^accounts$/,
    ({ state, query }) =>
      listed(
        'accounts',
        state.accounts.filter((a) => a.profileId === query.get('profileId')),
      ),
  ],
  [
    'DELETE',
    /^accounts\/([a-f0-9]{24})$/,
    ({ state, params: [id] }) => {
      if (!account(state, id)) return missing('Account');
      removeAccounts(state, (a) => a._id === id);
      return [200, { success: true }];
    },
  ],
  ['GET', /^connect\/([a-z]+)$/, connect],
  [
    'GET',
    /^accounts\/follower-stats$/,
    () => [200, { accounts: [], stats: {} }],
  ],
  [
    'GET',
    /^accounts\/([a-f0-9]{24})\/discord-channels$/,
    ({ state, params: [id] }) =>
      account(state, id)?.platform === 'discord'
        ? listed('channels', [
            { id: 'sandbox-general', name: 'general', type: 0 },
          ])
        : missing('Account'),
  ],
  [
    'GET',
    /^accounts\/([a-f0-9]{24})\/tiktok\/creator-info$/,
    ({ state, params: [id] }) =>
      account(state, id)?.platform === 'tiktok'
        ? [
            200,
            {
              creator: { canPostMore: true },
              privacyLevels: [
                { value: 'PUBLIC_TO_EVERYONE', label: 'Everyone' },
                { value: 'SELF_ONLY', label: 'Only me' },
              ],
              commercialContentTypes: [{ value: 'none', label: 'None' }],
              postingLimits: {
                maxVideoDurationSec: 600,
                interactionSettings: { allow_comment: { enabled: true } },
              },
            },
          ]
        : missing('Account'),
  ],
  [
    'GET',
    /^accounts\/([a-f0-9]{24})\/tiktok\/commercial-music$/,
    ({ state, params: [id] }) =>
      account(state, id)?.platform === 'tiktok'
        ? listed('tracks', [])
        : missing('Account'),
  ],
  // Audience lists; also the pre-disconnect automation checks.
  [
    'GET',
    /^contacts$/,
    ({ state, query, now }) => {
      const search = (query.get('search') ?? '').toLowerCase();
      return listed(
        'contacts',
        state.accounts.some((a) => a.profileId === query.get('profileId'))
          ? sampleContacts(now).filter((c) =>
              c.name.toLowerCase().includes(search),
            )
          : [],
      );
    },
  ],
  [
    'GET',
    /^contacts\/(contact-\d+)$/,
    ({ params: [id], now }) => {
      const contact = sampleContacts(now).find((c) => c.id === id);
      return contact ? [200, { contact }] : missing('Contact');
    },
  ],
  ['GET', /^broadcasts$/, () => listed('broadcasts', [])],
  ['GET', /^sequences$/, () => listed('sequences', [])],
  ['GET', /^comment-automations$/, () => listed('automations', [])],
  ['GET', /^workflows$/, () => listed('workflows', [])],
  ['POST', /^posts$/, createPost],
  [
    'GET',
    /^posts\/([a-f0-9]{24})$/,
    ({ state, params: [id] }) =>
      state.posts[id] ? [200, { post: state.posts[id] }] : missing('Post'),
  ],
  [
    'DELETE',
    /^posts\/([a-f0-9]{24})$/,
    ({ state, params: [id] }) => {
      if (!state.posts[id]) return missing('Post');
      delete state.posts[id];
      return [200, { success: true }];
    },
  ],
  [
    'POST',
    /^posts\/([a-f0-9]{24})\/retry$/,
    ({ state, params: [id] }) =>
      state.posts[id] ? [200, { post: state.posts[id] }] : missing('Post'),
  ],
  [
    'POST',
    /^posts\/([a-f0-9]{24})\/unpublish$/,
    ({ state, params: [id], now }) => {
      const target = state.posts[id]?.platforms[0];
      if (!target) return missing('Post');
      target.status = 'cancelled';
      target.removedFromPlatformAt ??= iso(now);
      return [200, { success: true }];
    },
  ],
  ['GET', /^analytics$/, postAnalytics],
  // Account insights stay empty: the Studio does not label them as sandbox.
  ['GET', /^analytics\/daily-metrics$/, () => [200, { dailyData: [] }]],
  ['GET', /^analytics\/best-time$/, () => [200, { slots: [] }]],
  ['GET', /^analytics\/posting-frequency$/, () => [200, { frequency: [] }]],
  ['GET', /^analytics\/content-decay$/, () => [200, { buckets: [] }]],
  ['GET', /^analytics\/inbox\/volume$/, () => [200, { summary: {} }]],
  ['GET', /^analytics\/inbox\/response-time$/, () => [200, { summary: {} }]],
  [
    'GET',
    /^analytics\/instagram\/demographics$/,
    () => [200, { demographics: {} }],
  ],
  [
    'GET',
    /^inbox\/comments\/([^/]+)$/,
    ({ state, params: [id] }) =>
      state.posts[id] ? listed('comments', []) : missing('Post'),
  ],
  [
    'GET',
    /^inbox\/conversations$/,
    ({ state, query, now }) =>
      listed(
        'data',
        Object.values(state.conversations)
          .filter(
            (c) =>
              (!query.get('accountId') ||
                c.accountId === query.get('accountId')) &&
              (!query.get('platform') ||
                c.platform === query.get('platform')) &&
              (!query.get('status') || c.status === query.get('status')),
          )
          .map((c) => conversationView(state, c, now))
          .sort((a, b) => b.updatedTime.localeCompare(a.updatedTime)),
      ),
  ],
  [
    'GET',
    /^inbox\/conversations\/([^/]+)$/,
    ({ state, params: [id], query, now }) => {
      const c = ownedConversation(state, id, query.get('accountId'));
      return c
        ? [200, { data: conversationView(state, c, now) }]
        : missing('Conversation');
    },
  ],
  [
    'PUT',
    /^inbox\/conversations\/([^/]+)$/,
    ({ state, params: [id], body }) => {
      const c = ownedConversation(state, id, text(body.accountId));
      if (!c) return missing('Conversation');
      c.status = body.status === 'archived' ? 'archived' : 'active';
      return [200, { success: true }];
    },
  ],
  [
    'POST',
    /^inbox\/conversations\/([^/]+)\/read$/,
    ({ state, params: [id], body }) => {
      const c = ownedConversation(state, id, text(body.accountId));
      if (!c) return missing('Conversation');
      c.unread = 0;
      return [200, { success: true }];
    },
  ],
  [
    'GET',
    /^inbox\/conversations\/([^/]+)\/messages$/,
    ({ state, params: [id], query, now }) => {
      const c = ownedConversation(state, id, query.get('accountId'));
      if (!c) return missing('Conversation');
      const messages = messagesOf(state, c, now);
      return listed(
        'messages',
        query.get('sortOrder') === 'desc' ? messages.reverse() : messages,
      );
    },
  ],
  [
    'POST',
    /^inbox\/conversations\/([^/]+)\/messages$/,
    ({ state, params: [id], body, now }) => {
      const c = ownedConversation(state, id, text(body.accountId));
      if (!c) return missing('Conversation');
      const sent: Message = {
        id: hex(),
        conversationId: c.id,
        accountId: c.accountId,
        direction: 'outgoing',
        message: text(body.message),
        createdAt: iso(now),
        deliveryStatus: 'delivered',
        deliveredAt: iso(now),
        attachments: text(body.attachmentUrl)
          ? [
              {
                type: text(body.attachmentType),
                url: text(body.attachmentUrl),
              },
            ]
          : [],
      };
      state.messages.push(sent);
      return [
        200,
        { success: true, data: { messageId: sent.id, conversationId: c.id } },
      ];
    },
  ],
  ['GET', /^whatsapp\/templates$/, () => listed('templates', [])],
];

const empty = (): State => ({
  profiles: {},
  accounts: [],
  posts: {},
  conversations: {},
  messages: [],
  replies: {},
});

// One local writer: requests run one at a time so read-modify-write on the
// single state record never loses an update.
let tail: Promise<unknown> = Promise.resolve();

export function handleZernio(
  request: Request,
  store: OfflineStore,
): Promise<Response> {
  const run = tail.then(() => respond(request, store));
  tail = run.catch(() => {});
  return run;
}

async function respond(request: Request, store: OfflineStore) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1\//, '');
  const method = request.method.toUpperCase();
  const match = routes.flatMap(([m, pattern, handle]) => {
    const found = m === method && pattern.exec(path);
    return found ? [{ handle, params: found.slice(1) }] : [];
  })[0];
  if (!match)
    return Response.json(
      { error: `${method} ${path} is not available offline.` },
      { status: 404 },
    );
  const state = (await store.read<State>(STATE_KEY)) ?? empty();
  const key = method === 'GET' ? null : request.headers.get('Idempotency-Key');
  if (key && state.replies[key]) {
    const [status, body] = state.replies[key];
    return Response.json(body, { status });
  }
  const raw = method === 'GET' ? null : await request.text();
  const parsed: unknown = raw ? JSON.parse(raw) : {};
  const result = match.handle({
    state,
    params: match.params.map(decodeURIComponent),
    query: url.searchParams,
    body:
      parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {},
    now: Date.now(),
  });
  if (key && result[0] < 400) state.replies[key] = result;
  // Connecting is a GET that creates the account, so every request persists.
  await store.write(STATE_KEY, state);
  return Response.json(result[1], { status: result[0] });
}
