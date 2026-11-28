import { database } from './server';
import { postproxy, PostproxyError } from './social';
import { zernioId } from './zernio-accounts';
import { zernio, zernioProfile, zernioGroup } from './zernio';
import { readZernioPost } from './zernio-publishing';
import type { SocialAccount } from './social-contract';
import { object, objects } from './social-state';

/** Close provider schedules and connections before deleting their local ownership map.
 * Published network posts stay on the network; this removes only provider copies. */
export async function cleanupSocialOwner(owner: string) {
  const db = database();
  const active = await db
    .prepare(`SELECT 1 AS active WHERE EXISTS(SELECT 1 FROM social_deliveries WHERE owner_id=? AND lease_until>now())
    OR EXISTS(SELECT 1 FROM social_operations WHERE owner_id=? AND status='sending' AND attempted_at>now()-interval '2 minutes')
    OR EXISTS(SELECT 1 FROM social_groups WHERE owner_id=? AND provider_id IS NULL AND provision_started_at>now()-interval '2 minutes')`)
    .bind(owner, owner, owner)
    .first();
  if (active) return false;
  await db
    .prepare('DELETE FROM social_audio_favorites WHERE owner_id=?')
    .bind(owner)
    .run();
  const unknown = await db
    .prepare(`SELECT id FROM social_operations WHERE owner_id=?
    AND kind IN ('contacts.create','broadcasts.create','sequences.create','comment-automations.create','workflows.create')
    AND status IN ('sending','unconfirmed') AND response_payload->>'resourceId' IS NULL LIMIT 1`)
    .bind(owner)
    .first();
  if (unknown)
    throw Error(
      'An unconfirmed audience action needs reconciliation before account cleanup.',
    );
  const resources = await db
    .prepare(`SELECT DISTINCT r.kind,r.provider_id FROM social_resources r
    JOIN social_operations o ON o.owner_id=r.owner_id AND o.kind=r.kind||'.create' AND o.response_payload->>'resourceId'=r.provider_id
    WHERE r.owner_id=? LIMIT 40`)
    .bind(owner)
    .all<{ kind: string; provider_id: string }>();
  for (const resource of resources.results) {
    if (
      ![
        'contacts',
        'broadcasts',
        'sequences',
        'comment-automations',
        'workflows',
      ].includes(resource.kind)
    )
      throw Error('Unknown audience resource during cleanup.');
    const path = `${resource.kind}/${encodeURIComponent(resource.provider_id)}`;
    try {
      const response = await zernio(path),
        name =
          resource.kind === 'comment-automations'
            ? 'automation'
            : resource.kind.slice(0, -1),
        record = object(response[name]);
      if (
        resource.kind === 'broadcasts' &&
        ['scheduled', 'sending'].includes(String(record.status))
      ) {
        await zernio(path + '/cancel', { method: 'POST', body: '{}' });
        const checked = object((await zernio(path)).broadcast);
        if (
          !['cancelled', 'completed', 'failed'].includes(String(checked.status))
        )
          return false;
      }
      if (resource.kind === 'workflows' && record.status === 'active')
        await zernio(path + '/pause', { method: 'POST', body: '{}' });
      await zernio(path, { method: 'DELETE' });
    } catch (error) {
      if (!(error instanceof PostproxyError) || error.providerStatus !== 404)
        throw error;
    }
    await db
      .prepare(
        'DELETE FROM social_resources WHERE owner_id=? AND kind=? AND provider_id=?',
      )
      .bind(owner, resource.kind, resource.provider_id)
      .run();
  }
  if (resources.results.length === 40) return false;
  const rows = await db
    .prepare(
      `SELECT id,provider_post_id,payload#>>'{account,groupId}' AS group_id,payload->'account' AS account,attempt_history FROM social_deliveries WHERE owner_id=? ORDER BY id LIMIT 40`,
    )
    .bind(owner)
    .all<{
      id: string;
      provider_post_id: string | null;
      group_id: string;
      account: SocialAccount;
      attempt_history: unknown;
    }>();
  for (const row of rows.results) {
    const ids = [
      ...new Set(
        [
          row.provider_post_id,
          ...objects(row.attempt_history).map((a) => a.postId),
        ].filter((id): id is string => typeof id === 'string'),
      ),
    ];
    for (const id of ids) {
      // Message receipts are not Zernio posts. Closing an Irsal account never
      // attempts to delete already sent WhatsApp messages from recipients.
      if (
        row.account.provider === 'zernio' &&
        row.account.platform === 'whatsapp'
      )
        continue;
      try {
        if (row.account.provider === 'zernio') {
          const post = await readZernioPost(id, row.account);
          const status = objects(post.platforms)[0]?.status;
          if (
            ['pending', 'publishing', 'processing', 'scheduled'].includes(
              String(status),
            )
          )
            return false;
          if (
            !['published', 'deleted', 'cancelled', 'failed'].includes(
              String(status),
            )
          )
            throw Error(
              'Social delivery needs reconciliation before account cleanup.',
            );
          if (status !== 'published')
            await zernio(`posts/${encodeURIComponent(id)}`, {
              method: 'DELETE',
            });
        } else
          await postproxy(
            `posts/${encodeURIComponent(id)}?profile_group_id=${encodeURIComponent(row.group_id)}`,
            {
              method: 'DELETE',
              headers: {
                'Idempotency-Key': `irsal-purge-post-${row.id}-${id}`,
              },
            },
          );
      } catch (error) {
        if (!(error instanceof PostproxyError) || error.providerStatus !== 404)
          throw error;
      }
    }
    await db
      .prepare('DELETE FROM social_deliveries WHERE id=? AND owner_id=?')
      .bind(row.id, owner)
      .run();
  }
  if (
    await db
      .prepare('SELECT id FROM social_deliveries WHERE owner_id=? LIMIT 1')
      .bind(owner)
      .first()
  )
    return false;
  const groups = await db
    .prepare(
      'SELECT id,provider_id,provider,provision_started_at FROM social_groups WHERE owner_id=? ORDER BY id LIMIT 4',
    )
    .bind(owner)
    .all<{
      id: string;
      provider_id: string | null;
      provision_started_at: string | null;
      provider: 'postproxy' | 'zernio';
    }>();
  for (const group of groups.results) {
    let providerId = group.provider_id;
    if (!providerId && group.provision_started_at) {
      if (Date.now() - Date.parse(group.provision_started_at) > 23 * 3600000)
        throw Error(
          'Social group provisioning needs reconciliation before account cleanup.',
        );
      const modern = group.provider === 'zernio';
      const requestId = group.id.replace(/^zernio-/, '');
      const found = await (modern ? zernio : postproxy)(
        modern ? 'profiles' : 'profile_groups',
        {
          method: 'POST',
          headers: {
            'Idempotency-Key': modern
              ? `irsal-profile-${owner}-${requestId}`
              : `irsal-group-${group.id}`,
          },
          body: JSON.stringify(
            modern
              ? {
                  name: `Irsal ${requestId}`,
                  description: 'Private Irsal workspace connection',
                }
              : { name: `Irsal ${group.id.slice(0, 8)}` },
          ),
        },
      );
      const value = modern
        ? {
            ...object(found.profile),
            id: zernioGroup(zernioId(object(found.profile)._id)),
          }
        : found.data && typeof found.data === 'object'
          ? (found.data as Record<string, unknown>)
          : found;
      if (
        typeof value.id !== 'string' ||
        (modern && !/^zernio:[a-f0-9]{24}$/.test(value.id))
      )
        throw Error('Social group cleanup is awaiting confirmation.');
      providerId = value.id;
      await db
        .prepare(
          'UPDATE social_groups SET provider_id=? WHERE id=? AND owner_id=?',
        )
        .bind(providerId, group.id, owner)
        .run();
    }
    if (providerId) {
      try {
        if (group.provider === 'zernio') {
          const profile = zernioProfile(providerId);
          const listed = await zernio(
            `accounts?profileId=${encodeURIComponent(profile)}`,
          );
          if (!Array.isArray(listed.accounts))
            throw Error('Connected accounts could not be reconciled.');
          for (const account of objects(listed.accounts)) {
            const ownedProfile =
              typeof account.profileId === 'string'
                ? account.profileId
                : object(account.profileId)._id;
            if (ownedProfile !== profile || typeof account._id !== 'string')
              throw Error('Unexpected account ownership during cleanup.');
            await zernio(`accounts/${encodeURIComponent(account._id)}`, {
              method: 'DELETE',
            });
          }
          await zernio(`profiles/${encodeURIComponent(profile)}`, {
            method: 'DELETE',
          });
        } else
          await postproxy(`profile_groups/${encodeURIComponent(providerId)}`, {
            method: 'DELETE',
            headers: { 'Idempotency-Key': `irsal-purge-group-${group.id}` },
          });
      } catch (error) {
        if (!(error instanceof PostproxyError) || error.providerStatus !== 404)
          throw error;
      }
    }
    await db
      .prepare('DELETE FROM social_groups WHERE id=? AND owner_id=?')
      .bind(group.id, owner)
      .run();
  }
  return !(await db
    .prepare('SELECT id FROM social_groups WHERE owner_id=? LIMIT 1')
    .bind(owner)
    .first());
}
