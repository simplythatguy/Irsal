import { ApiError, database, runtimeEnv } from './server';
import { LEGACY_OWNER_ID } from './auth-policy';
import { requestUser } from './request-user';

const ASSET_HEAD_CONCURRENCY = 4;

export async function requireDesign(id: string) {
  if (
    !(await database()
      .prepare('SELECT id FROM campaigns WHERE id=? AND owner_id=?')
      .bind(id, requestUser().id)
      .first())
  )
    throw new ApiError('Design not found.', 404);
}

export async function requireGroup(id: string) {
  const group = await database()
    .prepare(
      'SELECT id,name,brand_brief,brand_kit,revision FROM campaign_groups WHERE id=? AND owner_id=?',
    )
    .bind(id, requestUser().id)
    .first<{
      id: string;
      name: string;
      brand_brief: string;
      brand_kit: unknown;
      revision: number;
    }>();
  if (!group) throw new ApiError('Project not found.', 404);
  return group;
}

export async function requireActiveGroup(id: string | null | undefined) {
  if (
    !id ||
    !(await database()
      .prepare(
        'SELECT id FROM campaign_groups WHERE id=? AND archived=0 AND owner_id=?',
      )
      .bind(id, requestUser().id)
      .first())
  )
    throw new ApiError(
      'Choose an active project before creating a design.',
      400,
    );
}

export function assertAssetOwner(asset: Pick<R2Object, 'customMetadata'>) {
  // Assets written before authentication belong only to the migrated owner.
  const owner = asset.customMetadata?.ownerId ?? LEGACY_OWNER_ID;
  if (owner !== requestUser().id) throw new ApiError('Image not found.', 404);
}

export async function requireReadyAssets(ids: string[]) {
  if (!ids.length) return;
  const rows = await database()
    .prepare(
      "SELECT key FROM stored_assets WHERE key=ANY(?::text[]) AND owner_id=? AND state='ready'",
    )
    .bind(ids, requestUser().id)
    .all();
  if (rows.results.length !== new Set(ids).size)
    throw new ApiError('Image not found or still being saved.', 404);
}

/** Inspect every nested URL, including overrides, study previews, and recovery. */
export async function validateOwnedAssets(value: unknown) {
  const ids = new Set<string>();
  function collect(item: unknown) {
    if (typeof item === 'string') {
      const match = /^\/api\/assets\/([a-f0-9-]{36})$/.exec(item);
      if (match) ids.add(match[1]);
    } else if (Array.isArray(item)) item.forEach(collect);
    else if (item && typeof item === 'object')
      Object.values(item).forEach(collect);
  }
  collect(value);
  const keys = [...ids];
  await requireReadyAssets(keys);
  for (let offset = 0; offset < keys.length; offset += ASSET_HEAD_CONCURRENCY) {
    const results = await Promise.allSettled(
      keys.slice(offset, offset + ASSET_HEAD_CONCURRENCY).map(async (id) => {
        const asset = await runtimeEnv().FILES.head(id);
        if (!asset) throw new ApiError('Image not found.', 404);
        assertAssetOwner(asset);
      }),
    );
    const failure = results.find((result) => result.status === 'rejected');
    if (failure) throw failure.reason;
  }
}
