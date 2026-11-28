import { ApiError, database, devOffline, runtimeEnv } from './server';
import { requestUser } from './request-user';
import { LEGACY_OWNER_ID } from './auth-policy';
import { zernio, zernioGroup, zernioProfile, ZernioError } from './zernio';
import { object, objects } from './social-state';
import {
  normalizePlatform,
  providerPlatform,
  safeWebUrl,
  type SocialAccount,
  type SocialAccountsResponse,
  type SocialPlatform,
} from './social-contract';

type Group = {
  id: string;
  provider_id: string | null;
  provision_started_at: string | null;
};
const text = (value: unknown) => (typeof value === 'string' ? value : '');
export const zernioId = (value: unknown) =>
  typeof value === 'string' ? value : text(object(value)._id);

export async function ownedZernioGroups(owner = requestUser().id) {
  const configured = runtimeEnv().ZERNIO_PROFILE_ID?.trim();
  if (configured && owner === LEGACY_OWNER_ID) {
    if (!/^[a-f0-9]{24}$/.test(configured))
      throw new ApiError('The configured social profile is invalid.', 503);
    await database()
      .prepare(`INSERT INTO social_groups(id,owner_id,provider_id,provider)
      VALUES(?,?,?,'zernio') ON CONFLICT(provider_id) DO NOTHING`)
      .bind(`configured-zernio-${configured}`, owner, zernioGroup(configured))
      .run();
  }
  return (
    await database()
      .prepare(`SELECT id,provider_id,provision_started_at::text
    FROM social_groups WHERE owner_id=? AND provider='zernio' ORDER BY created_at,id`)
      .bind(owner)
      .all<Group>()
  ).results;
}

export async function requireZernioAccount(id: string, force = false) {
  const account = (await listZernioAccounts(force)).accounts.find(
    (item) => item.id === id,
  );
  if (!account) throw new ApiError('Account not found in your workspace.', 404);
  return account;
}

export async function listZernioAccounts(
  force = true,
): Promise<SocialAccountsResponse> {
  const env = runtimeEnv();
  const response: SocialAccountsResponse = {
    provider: 'zernio',
    configured: !!env.ZERNIO_API_KEY?.trim(),
    publishing:
      !!env.ZERNIO_API_KEY?.trim() &&
      !!env.PUBLISH_QUEUE &&
      !!env.SOCIAL_MEDIA_SIGNING_KEY,
    sandbox: devOffline(),
    accounts: [],
    connections: [],
  };
  if (!response.configured) return response;
  const owner = requestUser().id;
  const groups = (await ownedZernioGroups()).filter((g) => g.provider_id);
  const db = database();
  for (const group of groups) {
    const groupId = group.provider_id!;
    let accounts: SocialAccount[] | null = null;
    if (!force) {
      const rows = await db
        .prepare(
          'SELECT payload,refreshed_at::text FROM social_accounts WHERE owner_id=? AND group_id=?',
        )
        .bind(owner, groupId)
        .all<{ payload: SocialAccount; refreshed_at: string }>();
      if (
        rows.results.length &&
        rows.results.every(
          (r) => Date.now() - Date.parse(r.refreshed_at) < 60_000,
        )
      )
        accounts = rows.results.map((r) => r.payload);
    }
    if (!accounts) {
      const remote = await zernio(
        `accounts?profileId=${encodeURIComponent(zernioProfile(groupId))}`,
      );
      if (!Array.isArray(remote.accounts))
        throw new ZernioError(
          'Accounts could not be read. Try refreshing again.',
          0,
        );
      accounts = objects(remote.accounts).flatMap((item): SocialAccount[] => {
        const platform = normalizePlatform(text(item.platform));
        const id = zernioId(item._id);
        if (
          !platform ||
          !/^[a-f0-9]{24}$/.test(id) ||
          zernioId(item.profileId) !== zernioProfile(groupId)
        )
          return [];
        const name = text(item.displayName) || text(item.username) || platform;
        const metadata = object(item.metadata);
        return [
          {
            id: `zernio:${id}`,
            profileId: id,
            provider: 'zernio',
            groupId,
            platform,
            name,
            connectionName: name,
            username: text(item.username) || undefined,
            status:
              item.isActive === true && item.needsReconnection !== true
                ? 'active'
                : 'inactive',
            placementId:
              platform === 'linkedin'
                ? text(metadata.organizationUrn) ||
                  text(metadata.organizationId) ||
                  null
                : platform === 'facebook'
                  ? text(metadata.pageId) || id
                  : null,
            avatarUrl: safeWebUrl(text(item.profilePicture)) ?? undefined,
            unavailable:
              item.enabled === false
                ? 'Activate this connection in Zernio before using it.'
                : undefined,
          },
        ];
      });
      await db.batch([
        db
          .prepare(
            'DELETE FROM social_accounts WHERE owner_id=? AND group_id=?',
          )
          .bind(owner, groupId),
        ...accounts.map((account) =>
          db
            .prepare(`INSERT INTO social_accounts(id,owner_id,group_id,payload)
          VALUES(?,?,?,?::jsonb)`)
            .bind(account.id, owner, groupId, JSON.stringify(account)),
        ),
      ]);
    }
    response.accounts.push(...accounts);
  }
  response.accounts.sort(
    (a, b) =>
      a.platform.localeCompare(b.platform) || a.name.localeCompare(b.name),
  );
  response.connections = response.accounts.map((a) => ({
    id: a.profileId,
    groupId: a.groupId,
    provider: 'zernio',
    platform: a.platform,
    name: a.connectionName,
    status: a.status,
  }));
  return response;
}

async function provisionProfile(requestId: string) {
  const owner = requestUser().id,
    db = database(),
    id = `zernio-${requestId}`;
  const groups = await ownedZernioGroups();
  if (groups.length >= 50 && !groups.some((g) => g.id === id))
    throw new ApiError('This workspace has reached its connection limit.');
  await db
    .prepare(`INSERT INTO social_groups(id,owner_id,provider,provision_started_at)
    VALUES(?,?,'zernio',now()) ON CONFLICT(id) DO NOTHING`)
    .bind(id, owner)
    .run();
  const row = await db
    .prepare(`SELECT id,provider_id,provision_started_at::text FROM social_groups
    WHERE id=? AND owner_id=? AND provider='zernio'`)
    .bind(id, owner)
    .first<Group>();
  if (!row)
    throw new ApiError(
      'This connection request belongs to another workspace.',
      409,
    );
  if (row.provider_id) return row.provider_id;
  if (
    !row.provision_started_at ||
    Date.now() - Date.parse(row.provision_started_at) > 23 * 3600_000
  )
    throw new ApiError(
      'This connection setup needs a service check before it can be retried safely.',
      409,
    );
  const result = await zernio('profiles', {
    method: 'POST',
    headers: { 'Idempotency-Key': `irsal-profile-${owner}-${requestId}` },
    body: JSON.stringify({
      name: `Irsal ${requestId}`,
      description: 'Private Irsal workspace connection',
    }),
  });
  const providerId = zernioId(object(result.profile)._id);
  if (!/^[a-f0-9]{24}$/.test(providerId))
    throw new ZernioError(
      'Profile creation is unconfirmed. Try the same connection again.',
      0,
    );
  const group = zernioGroup(providerId);
  await db
    .prepare('UPDATE social_groups SET provider_id=? WHERE id=? AND owner_id=?')
    .bind(group, id, owner)
    .run();
  if (
    !(await db
      .prepare('SELECT id FROM studio_users WHERE id=? AND enabled=1')
      .bind(owner)
      .first())
  )
    throw new ApiError('Your account is closed.', 403);
  return group;
}

export async function connectZernioAccount(
  input: {
    platform: SocialPlatform;
    requestId: string;
    profileId?: string;
    returnTo: string;
  },
  origin: string,
) {
  const owner = requestUser().id,
    db = database();
  const current = await listZernioAccounts(true);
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
    throw new ApiError('Use a new request for another platform.', 409);
  let group = previous?.group_id;
  if (input.profileId) {
    const account = current.accounts.find(
      (a) => a.profileId === input.profileId && a.platform === input.platform,
    );
    if (!account)
      throw new ApiError('Account not found in your workspace.', 404);
    group = account.groupId;
  }
  // Reuse an owned profile only when this platform's slot is empty. An atomic
  // reservation keeps overlapping flows from replacing a same-platform account.
  if (!group) {
    for (const candidate of await ownedZernioGroups()) {
      if (
        !candidate.provider_id ||
        current.accounts.some(
          (a) =>
            a.groupId === candidate.provider_id &&
            a.platform === input.platform,
        )
      )
        continue;
      const reserved = await db
        .prepare(`INSERT INTO social_connection_intents(request_id,owner_id,group_id,platform)
        VALUES(?,?,?,?) ON CONFLICT DO NOTHING RETURNING group_id`)
        .bind(input.requestId, owner, candidate.provider_id, input.platform)
        .first<{ group_id: string }>();
      if (reserved) {
        group = reserved.group_id;
        break;
      }
    }
  }
  group ??= await provisionProfile(input.requestId);
  if (!(await ownedZernioGroups()).some((g) => g.provider_id === group))
    throw new ApiError('Social profile not found in your workspace.', 404);
  await db
    .prepare(`INSERT INTO social_connection_intents(request_id,owner_id,group_id,platform)
    VALUES(?,?,?,?) ON CONFLICT DO NOTHING`)
    .bind(input.requestId, owner, group, input.platform)
    .run();
  if (
    !(await db
      .prepare(`SELECT request_id FROM social_connection_intents
    WHERE request_id=? AND owner_id=? AND group_id=? AND platform=?`)
      .bind(input.requestId, owner, group, input.platform)
      .first())
  )
    throw new ApiError(
      'Another connection is in progress. Finish it before reconnecting.',
      409,
    );
  const redirect = new URL('/', origin);
  redirect.searchParams.set('social_connected', '1');
  redirect.searchParams.set('social_request', input.requestId);
  redirect.hash = input.returnTo;
  const q = new URLSearchParams({
    profileId: zernioProfile(group),
    redirect_url: redirect.href,
  });
  if (input.platform === 'whatsapp') {
    q.set('signup', 'hosted');
    q.set('brandName', 'Irsal');
    q.set('primaryColor', '#5266eb');
  }
  const result = await zernio(
    `connect/${providerPlatform(input.platform)}?${q}`,
  );
  // The offline fake connects instantly and sends the browser straight back.
  if (devOffline() && text(result.authUrl) === redirect.href)
    return { url: redirect.href, connected: false };
  const url = safeWebUrl(text(result.authUrl));
  if (
    !url ||
    new URL(url).protocol !== 'https:' ||
    new URL(url).username ||
    new URL(url).password
  )
    throw new ZernioError(
      'The service returned an invalid connection link.',
      0,
    );
  const host = new URL(url).hostname;
  if (
    ![
      'zernio.com',
      'www.facebook.com',
      'facebook.com',
      'www.instagram.com',
      'api.instagram.com',
      'www.linkedin.com',
      'linkedin.com',
      'twitter.com',
      'api.twitter.com',
      'x.com',
      'accounts.google.com',
      'www.tiktok.com',
      'business-api.tiktok.com',
      'www.pinterest.com',
      'www.reddit.com',
      'discord.com',
      'slack.com',
      'accounts.snapchat.com',
      'www.snapchat.com',
      'bsky.app',
      'oauth.telegram.org',
      'www.threads.net',
      'threads.net',
    ].includes(host)
  )
    throw new ZernioError(
      'The service returned an unsupported connection origin.',
      0,
    );
  return { url, connected: false };
}

export async function disconnectZernioAccount(
  profileId: string,
  requestId: string,
) {
  const owner = requestUser().id,
    db = database();
  const account = (await listZernioAccounts(true)).accounts.find(
    (a) => a.profileId === profileId,
  );
  if (!account) throw new ApiError('Account not found.', 404);
  if (
    await db
      .prepare(`SELECT id FROM social_deliveries WHERE owner_id=? AND payload#>>'{account,id}'=?
    AND status IN ('queued','submitting','scheduled','publishing','retrying','unconfirmed','cancelling','deleting') LIMIT 1`)
      .bind(owner, account.id)
      .first()
  )
    throw new ApiError(
      'Let current deliveries finish and cancel scheduled posts before disconnecting.',
      409,
    );
  if (
    await db
      .prepare(
        `SELECT id FROM social_operations WHERE owner_id=? AND account_id=? AND status IN ('queued','sending','unconfirmed') LIMIT 1`,
      )
      .bind(owner, profileId)
      .first()
  )
    throw new ApiError(
      'Resolve pending messaging actions before disconnecting this account.',
      409,
    );
  for (const [path, key] of [
    ['broadcasts', 'broadcasts'],
    ['sequences', 'sequences'],
    ['comment-automations', 'automations'],
    ['workflows', 'workflows'],
  ] as const) {
    const response = await zernio(
      `${path}?${new URLSearchParams({ profileId: zernioProfile(account.groupId), limit: '200' })}`,
    );
    if (!Array.isArray(response[key]))
      throw new ZernioError(
        'Automation status could not be verified before disconnecting.',
        0,
      );
    if (
      objects(response[key]).some(
        (r) =>
          r.accountId === profileId &&
          (r.isActive === true ||
            ['scheduled', 'sending', 'active'].includes(text(r.status))),
      ) ||
      object(response.pagination).hasMore === true
    )
      throw new ApiError(
        'Pause automations and cancel scheduled announcements before disconnecting this account.',
        409,
      );
  }
  await zernio(`accounts/${encodeURIComponent(profileId)}`, {
    method: 'DELETE',
    headers: { 'Idempotency-Key': `irsal-disconnect-${owner}-${requestId}` },
  });
  await db
    .prepare('DELETE FROM social_accounts WHERE owner_id=? AND id=?')
    .bind(owner, account.id)
    .run();
  await db
    .prepare(
      'DELETE FROM social_connection_intents WHERE owner_id=? AND group_id=? AND platform=?',
    )
    .bind(owner, account.groupId, account.platform)
    .run();
}
