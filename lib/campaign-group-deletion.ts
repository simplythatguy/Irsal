import type { PostgresDatabase } from './postgres';

export type CampaignGroupDeletionResult =
  | { status: 'deleted'; designs: number }
  | { status: 'active-generation' }
  | { status: 'conflict' };

type CampaignGroupDeletionInput = {
  id: string;
  ownerId: string;
  revision: number;
};

export async function deleteCampaignGroup(
  db: PostgresDatabase,
  { id, ownerId, revision }: CampaignGroupDeletionInput,
): Promise<CampaignGroupDeletionResult> {
  const currentGroup =
    'EXISTS(SELECT 1 FROM campaign_groups WHERE id=? AND revision=? AND owner_id=?)';
  const activeGeneration = `EXISTS(
    SELECT 1 FROM generation_jobs j
    JOIN campaigns queued_design ON queued_design.id=j.design_id AND queued_design.owner_id=j.owner_id
    WHERE queued_design.group_id=? AND queued_design.owner_id=?
    AND j.owner_id=? AND j.consumed_at IS NULL
  )`;

  try {
    const results = await db.batch([
      db
        .prepare(
          'SELECT id FROM campaign_groups WHERE id=? AND revision=? AND owner_id=? FOR UPDATE',
        )
        .bind(id, revision, ownerId),
      db
        .prepare(`DELETE FROM generation_jobs j WHERE j.consumed_at IS NOT NULL
        AND j.owner_id=?
        AND EXISTS(SELECT 1 FROM campaigns c WHERE c.id=j.design_id
          AND c.group_id=? AND c.owner_id=?)
        AND ${currentGroup}`)
        .bind(ownerId, id, ownerId, id, revision, ownerId),
      db
        .prepare(`DELETE FROM campaigns WHERE group_id=? AND owner_id=?
        AND ${currentGroup} AND NOT ${activeGeneration}
        RETURNING id`)
        .bind(id, ownerId, id, revision, ownerId, id, ownerId, ownerId),
      db
        .prepare(`DELETE FROM campaign_groups WHERE id=? AND revision=? AND owner_id=?
        AND NOT ${activeGeneration}`)
        .bind(id, revision, ownerId, id, ownerId, ownerId),
    ]);

    if (results[3].meta.changes === 1)
      return { status: 'deleted', designs: results[2].results.length };
    return results[0].results.length === 1
      ? { status: 'active-generation' }
      : { status: 'conflict' };
  } catch (error) {
    // A generation job can be accepted while this transaction is waiting for
    // its campaign row. The foreign key fails closed; report the same guarded
    // conflict after the transaction rolls back.
    const code =
      typeof error === 'object' && error && 'code' in error
        ? error.code
        : undefined;
    if (code !== '23503') throw error;
    const active = await db
      .prepare(`SELECT j.id FROM generation_jobs j
      JOIN campaigns c ON c.id=j.design_id AND c.owner_id=j.owner_id
      WHERE c.group_id=? AND c.owner_id=? AND j.owner_id=?
      AND j.consumed_at IS NULL LIMIT 1`)
      .bind(id, ownerId, ownerId)
      .first();
    if (active) return { status: 'active-generation' };
    throw error;
  }
}
