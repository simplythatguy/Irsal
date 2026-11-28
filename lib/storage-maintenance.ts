import { database, runtimeEnv } from './server';
import { workos } from './auth';
import { processAccountDeletions } from './account-deletion';
import { dispatchQueuedGenerations } from './generation-jobs';
import { cleanupSocialOwner } from './social-cleanup';
import { dispatchSocialJobs } from './social-publishing';

export async function maintainStorage() {
  const db = database();
  await dispatchQueuedGenerations();
  await dispatchSocialJobs();
  await processAccountDeletions({
    db,
    files: runtimeEnv().FILES,
    deleteSocialData: cleanupSocialOwner,
    deleteIdentity: (id) => workos().userManagement.deleteUser(id),
  });
  const abandoned = await db
    .prepare(`SELECT key FROM stored_assets
    WHERE state='pending' AND lease_until<now() ORDER BY lease_until LIMIT 100`)
    .all<{ key: string }>();
  if (abandoned.results.length) {
    const keys = abandoned.results.map((row) => row.key);
    await runtimeEnv().FILES.delete(keys);
    await db
      .prepare(
        "DELETE FROM stored_assets WHERE key=ANY(?::text[]) AND state='pending' AND lease_until<now()",
      )
      .bind(keys)
      .run();
  }
  await db
    .prepare(
      'DELETE FROM auth_rate_limits WHERE key IN (SELECT key FROM auth_rate_limits WHERE expires_at<? LIMIT 1000)',
    )
    .bind(Math.floor(Date.now() / 1000))
    .run();
}
