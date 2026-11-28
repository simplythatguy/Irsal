import { runtimeEnv, ApiError, database } from './server';
import { requestUser } from './request-user';
import { LEGACY_OWNER_ID } from './auth-policy';
import {
  normalizePlatform,
  providerPlatform,
  safeWebUrl,
  type SocialAccount,
  type SocialAccountsResponse,
  type SocialConnection,
  type SocialPlatform,
} from './social-contract';
export type { SocialAccount } from './social-contract';

export const socialConfigured = () => {
  const { POSTPROXY_API_KEY: key, POSTPROXY_ENVIRONMENT: mode } = runtimeEnv();
  return (
    !!key?.trim() &&
    (mode === 'sandbox'
      ? key.startsWith('t_')
      : mode === 'live' && !key.startsWith('t_'))
  );
};
export const socialSandbox = () =>
  runtimeEnv().POSTPROXY_ENVIRONMENT === 'sandbox';
export const publishingConfigured = () =>
  socialConfigured() &&
  !!runtimeEnv().PUBLISH_QUEUE &&
  !!runtimeEnv().SOCIAL_MEDIA_SIGNING_KEY;

export class PostproxyError extends ApiError {
  retryable: boolean;
  duplicateId: string | null;
  providerStatus: number;
  constructor(
    message: string,
    providerStatus: number,
    duplicateId: string | null = null,
  ) {
    super(
      message,
      providerStatus === 429
        ? 429
        : providerStatus >= 500 || providerStatus === 0
          ? 502
          : 400,
    );
    this.providerStatus = providerStatus;
    this.retryable =
      providerStatus === 0 ||
      providerStatus === 409 ||
      providerStatus === 429 ||
      providerStatus >= 500;
    this.duplicateId = duplicateId;
  }
}
export function safeProviderMessage(value: unknown) {
  const text = typeof value === 'string' ? value : '';
  return text
    .replace(
      /(?:Bearer\s+|(?:api[_ -]?key|token|secret|password)[=: ]+)[^\s,;]+/gi,
      '[redacted]',
    )
    .replace(/https?:\/\/[^\s]+/gi, '[provider link]')
    .slice(0, 600);
}

/** No implicit group, provider retry, or cross-owner profile-name resolution. */
export async function postproxy(path: string, init: RequestInit = {}) {
  const key = runtimeEnv().POSTPROXY_API_KEY;
  if (!socialConfigured())
    throw new ApiError(
      'Social connections need setup. You can still copy or download your work.',
      503,
    );
  if (!/^[a-z_]+(?:[/?].*)?$/.test(path))
    throw new ApiError('Invalid social request.');
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${key}`);
  headers.set('Content-Type', 'application/json');
  let response: Response;
  try {
    response = await fetch(`https://api.postproxy.dev/api/${path}`, {
      ...init,
      headers,
      signal: init.signal ?? AbortSignal.timeout(20_000),
    });
  } catch {
    throw new PostproxyError(
      'The connection timed out. Irsal will check the existing request before trying again.',
      0,
    );
  }
  const raw: unknown =
    response.status === 204 ? {} : await response.json().catch(() => null);
  const body =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  if (!response.ok) {
    const errors = Array.isArray(body.errors)
      ? body.errors.filter((x) => typeof x === 'string').join(' ')
      : '';
    const detail = safeProviderMessage(body.message || body.error || errors);
    throw new PostproxyError(
      response.status === 401 || response.status === 403
        ? 'The social connection needs to be reauthorized. Reconnect the account or check the service configuration.'
        : detail ||
            (response.status === 429
              ? 'The social service is busy. Your request will retry shortly.'
              : 'The social service could not complete this request.'),
      response.status,
      typeof body.duplicate_post_id === 'string'
        ? body.duplicate_post_id
        : null,
    );
  }
  if (raw === null)
    throw new PostproxyError(
      'The social service returned an unreadable response. Irsal will check delivery.',
      0,
    );
  return body;
}

export async function mapSocial<T, R>(
  items: T[],
  fn: (item: T, index: number) => Promise<R>,
  concurrency = 4,
) {
  const result: R[] = Array.from({ length: items.length });
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        result[i] = await fn(items[i], i);
      }
    }),
  );
  return result;
}

type GroupRow = {
  id: string;
  provider_id: string | null;
  created_at: string;
  provision_started_at: string | null;
};
export async function ownedSocialGroups(ownerId = requestUser().id) {
  const db = database();
  const configured = runtimeEnv().POSTPROXY_PROFILE_GROUP_ID;
  if (configured && ownerId === LEGACY_OWNER_ID) {
    await db
      .prepare(`INSERT INTO social_groups(id,owner_id,provider_id)
      VALUES(?,?,?) ON CONFLICT(provider_id) DO NOTHING`)
      .bind(`configured-${configured}`, ownerId, configured)
      .run();
  }
  return (
    await db
      .prepare(
        "SELECT id,provider_id,created_at::text,provision_started_at::text FROM social_groups WHERE owner_id=? AND provider='postproxy' ORDER BY created_at,id",
      )
      .bind(ownerId)
      .all<GroupRow>()
  ).results;
}

async function provisionSocialGroup(requestId: string) {
  const ownerId = requestUser().id;
  const groups = await ownedSocialGroups();
  const pending = groups.find((g) => g.id === requestId && !g.provider_id);
  if (!pending && groups.length >= 12)
    throw new ApiError(
      'This workspace has reached its connection group limit. Disconnect an unused account first.',
    );
  const id = pending?.id ?? requestId;
  await database()
    .prepare(
      `INSERT INTO social_groups(id,owner_id,provision_started_at) VALUES(?,?,now()) ON CONFLICT(id) DO NOTHING`,
    )
    .bind(id, ownerId)
    .run();
  const row = await database()
    .prepare(
      'SELECT id,provider_id,provision_started_at::text FROM social_groups WHERE id=? AND owner_id=?',
    )
    .bind(id, ownerId)
    .first<GroupRow>();
  if (!row)
    throw new ApiError(
      'This connection request belongs to another workspace.',
      409,
    );
  if (row.provider_id) return row.provider_id;
  if (
    row.provision_started_at &&
    Date.now() - Date.parse(row.provision_started_at) > 23 * 3600_000
  )
    throw new ApiError(
      'This connection setup needs a service check before it can be retried safely.',
      409,
    );
  const group = await postproxy('profile_groups', {
    method: 'POST',
    headers: { 'Idempotency-Key': `irsal-group-${id}` },
    body: JSON.stringify({ name: `Irsal ${id.slice(0, 8)}` }),
  });
  const data =
    group.data && typeof group.data === 'object'
      ? (group.data as Record<string, unknown>)
      : group;
  if (typeof data.id !== 'string' || !data.id)
    throw new PostproxyError(
      'The account group is still being created. Try the same connection again.',
      0,
    );
  await database()
    .prepare(`UPDATE social_groups SET provider_id=? WHERE id=? AND owner_id=?`)
    .bind(data.id, id, ownerId)
    .run();
  if (
    !(await database()
      .prepare('SELECT id FROM studio_users WHERE id=? AND enabled=1')
      .bind(ownerId)
      .first())
  )
    throw new ApiError('Your account is closed.', 403);
  return data.id;
}

function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? (value.filter((v) => !!v && typeof v === 'object') as Record<
        string,
        unknown
      >[])
    : [];
}
function text(value: unknown, max = 200) {
  return typeof value === 'string' ? value.slice(0, max) : '';
}
function accountKey(profileId: string, placementId: string | null) {
  return placementId === null
    ? profileId
    : `${profileId}:${encodeURIComponent(placementId)}`;
}

export async function listSocialAccounts(
  force = true,
): Promise<SocialAccountsResponse> {
  const response: SocialAccountsResponse = {
    configured: socialConfigured(),
    publishing: publishingConfigured(),
    sandbox: socialSandbox(),
    accounts: [],
    connections: [],
  };
  if (!response.configured) return response;
  const ownerId = requestUser().id;
  const groups = (await ownedSocialGroups()).filter(
    (g): g is GroupRow & { provider_id: string } => !!g.provider_id,
  );
  if (!force) {
    const cached = await database()
      .prepare(
        `SELECT payload,refreshed_at::text FROM social_accounts WHERE owner_id=? AND COALESCE(payload->>'provider','postproxy')='postproxy' ORDER BY id`,
      )
      .bind(ownerId)
      .all<{ payload: SocialAccount; refreshed_at: string }>();
    if (
      cached.results.length &&
      cached.results.every(
        (row) => Date.now() - Date.parse(row.refreshed_at) < 60_000,
      )
    ) {
      response.accounts = cached.results
        .map((row) => row.payload)
        .filter((account) => !!normalizePlatform(account.platform))
        .sort(
          (a, b) =>
            a.platform.localeCompare(b.platform) ||
            a.name.localeCompare(b.name),
        );
      response.connections = [
        ...new Map(
          response.accounts.map((a) => [
            a.profileId,
            {
              id: a.profileId,
              groupId: a.groupId,
              platform: a.platform,
              name: a.connectionName,
              status: a.status,
              syncStatus: a.syncStatus,
            },
          ]),
        ).values(),
      ];
      return response;
    }
  }
  const perGroup = await mapSocial(groups, async (group) => {
    const profiles: Record<string, unknown>[] = [];
    for (let page = 1; page <= 5; page++) {
      const result = await postproxy(
        `profiles?profile_group_id=${encodeURIComponent(group.provider_id)}&per_page=100&page=${page}`,
      );
      const data = records(result.data);
      profiles.push(...data);
      if (data.length < 100) break;
    }
    const connections: SocialConnection[] = [];
    const accounts = (
      await mapSocial(profiles, async (profile) => {
        // Missing scope is not ownership evidence.
        if (
          profile.profile_group_id !== group.provider_id ||
          typeof profile.id !== 'string'
        )
          return [];
        const platform = normalizePlatform(text(profile.platform));
        if (!platform) return [];
        if (
          response.sandbox &&
          !text(profile.platform_id).startsWith('sandbox_')
        )
          throw new ApiError(
            'Staging requires sandbox social accounts. Check the Postproxy sandbox key.',
            503,
          );
        const connection: SocialConnection = {
          id: profile.id,
          groupId: group.provider_id,
          platform,
          name: text(profile.name) || text(profile.username) || platform,
          status: text(profile.status) || 'inactive',
          syncStatus: text(profile.placements_sync_status) || undefined,
        };
        connections.push(connection);
        const base: SocialAccount = {
          id: profile.id,
          profileId: profile.id,
          groupId: group.provider_id,
          platform,
          name: connection.name,
          connectionName: connection.name,
          status: connection.status,
          placementId: null,
          username: text(profile.username) || undefined,
          avatarUrl: safeWebUrl(text(profile.avatar_url)) ?? undefined,
          expiresAt: text(profile.expires_at) || undefined,
          syncStatus: connection.syncStatus,
        };
        if (!['facebook', 'linkedin'].includes(platform)) return [base];
        const result = await postproxy(
          `profiles/${encodeURIComponent(profile.id)}/placements?profile_group_id=${encodeURIComponent(group.provider_id)}`,
        );
        const placements = records(result.data);
        if (!placements.length)
          return [
            {
              ...base,
              unavailable:
                connection.syncStatus === 'failed'
                  ? 'Destination sync failed. Refresh this connection.'
                  : 'Your pages and destinations are still syncing. Refresh in a moment.',
            },
          ];
        return placements.flatMap((placement) => {
          if (
            typeof placement.id !== 'string' &&
            !(placement.id === null && platform === 'linkedin')
          )
            return [];
          const placementId = placement.id as string | null;
          if (
            placement.profile_group_id &&
            placement.profile_group_id !== group.provider_id
          )
            return [];
          return [
            {
              ...base,
              id: accountKey(profile.id as string, placementId),
              placementId,
              name: text(placement.name) || connection.name,
            },
          ];
        });
      })
    ).flat();
    const statements = [
      database()
        .prepare('DELETE FROM social_accounts WHERE owner_id=? AND group_id=?')
        .bind(ownerId, group.provider_id),
      ...accounts.map((account) =>
        database()
          .prepare(
            'INSERT INTO social_accounts(id,owner_id,group_id,payload) VALUES(?,?,?,?::jsonb)',
          )
          .bind(
            account.id,
            ownerId,
            group.provider_id,
            JSON.stringify(account),
          ),
      ),
    ];
    await database().batch(statements);
    return { accounts, connections };
  });
  response.accounts = perGroup
    .flatMap((r) => r.accounts)
    .sort(
      (a, b) =>
        a.platform.localeCompare(b.platform) || a.name.localeCompare(b.name),
    );
  response.connections = perGroup.flatMap((r) => r.connections);
  return response;
}

export async function connectSocialAccount(
  input: {
    platform: SocialPlatform;
    requestId: string;
    profileId?: string;
    returnTo: string;
  },
  origin: string,
) {
  if (!['instagram', 'facebook', 'linkedin', 'x'].includes(input.platform))
    throw new ApiError('This platform requires a Zernio connection.');
  const current = await listSocialAccounts(!!input.profileId),
    owner = requestUser().id,
    db = database();
  await db
    .prepare(
      'DELETE FROM social_connection_intents WHERE owner_id=? AND expires_at<now()',
    )
    .bind(owner)
    .run();
  const previous = await db
    .prepare(
      'SELECT group_id,platform FROM social_connection_intents WHERE request_id=? AND owner_id=?',
    )
    .bind(input.requestId, owner)
    .first<{ group_id: string; platform: string }>();
  if (previous && previous.platform !== input.platform)
    throw new ApiError(
      'Use a new connection request for another platform.',
      409,
    );
  let group: string | undefined = previous?.group_id;
  if (input.profileId) {
    const connection = current.connections.find(
      (c) => c.id === input.profileId && c.platform === input.platform,
    );
    if (!connection)
      throw new ApiError('This account is not in your workspace.', 404);
    const account = current.accounts.find(
      (a) => a.profileId === input.profileId,
    );
    if (
      connection.status === 'active' &&
      (!account?.expiresAt || Date.parse(account.expiresAt) > Date.now())
    )
      return { connected: true };
    group = connection.groupId;
  } else if (!group) {
    const groups = await ownedSocialGroups();
    for (const candidate of groups.filter(
      (g) =>
        g.provider_id &&
        !current.connections.some(
          (c) => c.groupId === g.provider_id && c.platform === input.platform,
        ),
    )) {
      const reserved = await db
        .prepare(
          'INSERT INTO social_connection_intents(request_id,owner_id,group_id,platform) VALUES(?,?,?,?) ON CONFLICT DO NOTHING RETURNING group_id',
        )
        .bind(input.requestId, owner, candidate.provider_id, input.platform)
        .first<{ group_id: string }>();
      if (reserved) {
        group = reserved.group_id;
        break;
      }
    }
    if (!group) {
      const raced = await db
        .prepare(
          'SELECT group_id FROM social_connection_intents WHERE request_id=? AND owner_id=?',
        )
        .bind(input.requestId, owner)
        .first<{ group_id: string }>();
      group = raced?.group_id;
    }
    if (!group) {
      group = await provisionSocialGroup(input.requestId);
      const reserved = await db
        .prepare(
          'INSERT INTO social_connection_intents(request_id,owner_id,group_id,platform) VALUES(?,?,?,?) ON CONFLICT DO NOTHING RETURNING group_id',
        )
        .bind(input.requestId, owner, group, input.platform)
        .first();
      if (!reserved) {
        const same = await db
          .prepare(
            'SELECT request_id FROM social_connection_intents WHERE request_id=? AND owner_id=? AND group_id=? AND platform=?',
          )
          .bind(input.requestId, owner, group, input.platform)
          .first();
        if (!same)
          throw new ApiError(
            'Another connection is using this platform slot. Finish it and try again.',
            409,
          );
      }
    }
  }
  const body: Record<string, unknown> = {
    platform: providerPlatform(input.platform),
    redirect_url: `${origin}/?social_connected=1&social_request=${encodeURIComponent(input.requestId)}#${input.returnTo}`,
  };
  const result = await postproxy(
    `profile_groups/${encodeURIComponent(group)}/initialize_connection`,
    {
      method: 'POST',
      headers: {
        'Idempotency-Key': `irsal-connect-${requestUser().id}-${input.requestId}`,
      },
      body: JSON.stringify(body),
    },
  );
  if (typeof result.url === 'string') {
    const url = new URL(result.url);
    if (
      url.protocol !== 'https:' ||
      url.hostname !== 'app.postproxy.dev' ||
      url.username ||
      url.password
    )
      throw new ApiError(
        'The social service returned an invalid connection link.',
        502,
      );
    return { url: url.href, connected: false };
  }
  if (
    result.success === true ||
    result.profile ||
    typeof result.id === 'string'
  )
    return { connected: true };
  throw new ApiError(
    'The connection was not completed. Refresh your accounts and try again.',
    502,
  );
}

export async function disconnectSocialAccount(
  profileId: string,
  requestId: string,
) {
  const current = await listSocialAccounts();
  const connection = current.connections.find((c) => c.id === profileId);
  if (!connection) throw new ApiError('Account not found.', 404);
  const pending = await database()
    .prepare(`SELECT id FROM social_deliveries WHERE owner_id=? AND payload#>>'{account,profileId}'=?
    AND status IN ('queued','submitting','scheduled','publishing','retrying','unconfirmed','cancelling','deleting') LIMIT 1`)
    .bind(requestUser().id, profileId)
    .first();
  if (pending)
    throw new ApiError(
      'Cancel scheduled posts and let current deliveries finish before disconnecting this account.',
      409,
    );
  await postproxy(
    `profiles/${encodeURIComponent(profileId)}?profile_group_id=${encodeURIComponent(connection.groupId)}`,
    {
      method: 'DELETE',
      headers: { 'Idempotency-Key': `irsal-disconnect-${requestId}` },
    },
  );
  await database()
    .prepare(
      'DELETE FROM social_connection_intents WHERE owner_id=? AND group_id=? AND platform=?',
    )
    .bind(requestUser().id, connection.groupId, connection.platform)
    .run();
  await database()
    .prepare(
      "DELETE FROM social_accounts WHERE owner_id=? AND payload->>'profileId'=?",
    )
    .bind(requestUser().id, profileId)
    .run();
}
