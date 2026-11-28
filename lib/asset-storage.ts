import { ApiError, database, runtimeEnv } from './server';
import { requestUser } from './request-user';

/** Register before uploading so interrupted writes and account deletion can
 * find every object without scanning the shared bucket. */
export async function putOwnedAsset(
  key: string,
  bytes: Uint8Array,
  options: R2PutOptions,
) {
  const ownerId = requestUser().id;
  const registered = await database()
    .prepare(`
    INSERT INTO stored_assets(key,owner_id,bytes,state,lease_until)
    VALUES(?,?,?,'pending',now()+interval '1 hour')
    ON CONFLICT(key) DO NOTHING
    RETURNING key`)
    .bind(key, ownerId, bytes.byteLength)
    .first();
  if (!registered)
    throw new ApiError('This image is being saved. Please try again.', 409);
  try {
    await runtimeEnv().FILES.put(key, bytes, {
      ...options,
      customMetadata: { ...options.customMetadata, ownerId },
    });
    const ready = await database()
      .prepare(`
      UPDATE stored_assets SET state='ready',lease_until=now()
      WHERE key=? AND owner_id=? AND EXISTS(SELECT 1 FROM studio_users WHERE id=? AND enabled=1)
      RETURNING key`)
      .bind(key, ownerId, ownerId)
      .first();
    if (!ready) throw new ApiError('Your account is closed.', 403);
  } catch (error) {
    // Failed cleanup keeps its registry row for the scheduled retry.
    await discardOwnedAsset(key, ownerId).catch(() => {});
    throw error;
  }
}

export async function discardOwnedAsset(
  key: string,
  ownerId = requestUser().id,
) {
  const row = await database()
    .prepare(
      "UPDATE stored_assets SET state='pending',lease_until=now() WHERE key=? AND owner_id=? RETURNING key",
    )
    .bind(key, ownerId)
    .first();
  if (!row) return;
  await runtimeEnv().FILES.delete(key);
  await database()
    .prepare('DELETE FROM stored_assets WHERE key=? AND owner_id=?')
    .bind(key, ownerId)
    .run();
}
