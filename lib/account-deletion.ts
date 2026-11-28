import type { StudioUser } from './auth-policy';
import type { PostgresDatabase } from './postgres';

/** The lock and outbox insertion commit together: access is closed even if
 * the worker dies before its first cleanup attempt. */
export async function queueAccountDeletion(
  db: PostgresDatabase,
  user: StudioUser,
  feedback: { reasons: string[]; other: string },
) {
  const result = await db
    .prepare(`
    WITH closed AS (
      UPDATE studio_users SET enabled=0 WHERE id=? AND workos_id=? AND email=? AND enabled=1 RETURNING id,workos_id
    ), queued AS (
      INSERT INTO account_deletion_jobs(owner_id,workos_id) SELECT id,workos_id FROM closed RETURNING owner_id
    ), feedback AS (
      INSERT INTO account_exit_feedback(id,reasons,other)
      SELECT ?,?::jsonb,? FROM queued
    ) SELECT owner_id FROM queued`)
    .bind(
      user.id,
      user.workosId,
      user.email,
      crypto.randomUUID(),
      JSON.stringify(feedback.reasons),
      feedback.other,
    )
    .first();
  return Boolean(result);
}

export type DeletionServices = {
  db: PostgresDatabase;
  files: Pick<R2Bucket, 'delete'>;
  deleteIdentity: (id: string) => Promise<unknown>;
  deleteSocialData?: (ownerId: string) => Promise<boolean>;
};

export async function processAccountDeletions({
  db,
  files,
  deleteIdentity,
  deleteSocialData,
}: DeletionServices) {
  const token = crypto.randomUUID();
  const jobs = await db
    .prepare(`
    UPDATE account_deletion_jobs SET lease_token=?,lease_until=now()+interval '5 minutes'
    WHERE owner_id IN (
      SELECT owner_id FROM account_deletion_jobs WHERE next_attempt_at<=now()
      AND (lease_until IS NULL OR lease_until<now())
      ORDER BY next_attempt_at LIMIT 2 FOR UPDATE SKIP LOCKED
    ) RETURNING owner_id,workos_id`)
    .bind(token)
    .all<{ owner_id: string; workos_id: string }>();
  for (const job of jobs.results) {
    try {
      if (deleteSocialData && !(await deleteSocialData(job.owner_id))) {
        await db
          .prepare(
            "UPDATE account_deletion_jobs SET lease_token=NULL,lease_until=NULL,next_attempt_at=now()+interval '1 minute' WHERE owner_id=? AND lease_token=?",
          )
          .bind(job.owner_id, token)
          .run();
        continue;
      }
      const assets = await db
        .prepare(`SELECT key FROM stored_assets WHERE owner_id=?
        AND (state='ready' OR lease_until<now()) ORDER BY key LIMIT 100`)
        .bind(job.owner_id)
        .all<{ key: string }>();
      if (assets.results.length) {
        const keys = assets.results.map((asset) => asset.key);
        await files.delete(keys);
        await db
          .prepare(
            'DELETE FROM stored_assets WHERE owner_id=? AND key=ANY(?::text[])',
          )
          .bind(job.owner_id, keys)
          .run();
      }
      // Delete bounded groups of designs; revision rows cascade with each one.
      // Closing the account cancels durable generation receipts first. A
      // running consumer then fails its enabled-owner asset registration.
      await db
        .prepare('DELETE FROM generation_jobs WHERE owner_id=?')
        .bind(job.owner_id)
        .run();
      await db
        .prepare(`DELETE FROM campaigns WHERE id IN (
        SELECT id FROM campaigns WHERE owner_id=? ORDER BY id LIMIT 20)`)
        .bind(job.owner_id)
        .run();
      const remaining = await db
        .prepare(`SELECT 1 AS present WHERE
        EXISTS(SELECT 1 FROM stored_assets WHERE owner_id=?) OR
        EXISTS(SELECT 1 FROM campaigns WHERE owner_id=?)`)
        .bind(job.owner_id, job.owner_id)
        .first();
      if (!remaining) {
        try {
          await deleteIdentity(job.workos_id);
        } catch (error) {
          if ((error as { status?: number }).status !== 404) throw error;
        }
        await db.batch([
          db
            .prepare('DELETE FROM campaign_groups WHERE owner_id=?')
            .bind(job.owner_id),
          db
            .prepare(
              'DELETE FROM account_deletion_jobs WHERE owner_id=? AND lease_token=?',
            )
            .bind(job.owner_id, token),
          db
            .prepare(
              'DELETE FROM studio_users WHERE id=? AND enabled=0 AND NOT EXISTS(SELECT 1 FROM account_deletion_jobs WHERE owner_id=?)',
            )
            .bind(job.owner_id, job.owner_id),
        ]);
      } else {
        await db
          .prepare(`UPDATE account_deletion_jobs SET lease_token=NULL,lease_until=NULL,next_attempt_at=now()+interval '1 minute'
          WHERE owner_id=? AND lease_token=?`)
          .bind(job.owner_id, token)
          .run();
      }
    } catch {
      // No user content, email, provider tokens, or SQL parameters in logs.
      console.error('Account deletion will retry.');
      await db
        .prepare(`UPDATE account_deletion_jobs SET attempts=attempts+1,lease_token=NULL,lease_until=NULL,
        next_attempt_at=now()+least(3600,60*power(2,least(attempts,6))) * interval '1 second'
        WHERE owner_id=? AND lease_token=?`)
        .bind(job.owner_id, token)
        .run();
    }
  }
  return jobs.results.length;
}
