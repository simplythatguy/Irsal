import { requestUser } from '@/lib/request-user';
import { withAuth } from '@/lib/auth';
import { campaignSchema, validateAssets } from '@/lib/validation';
import { database, readJson, failure, ApiError } from '@/lib/server';
import { designFromRow } from '@/lib/workspace';
import { syncCanvases } from '@/lib/canvases';
import { mirrorEventConversation } from '@/lib/event-conversation-store';
import {
  preserveEventWorkspaceFields,
  validateEventWorkspaceReferences,
} from '@/lib/event-workspace-store';
type Context = { params: Promise<{ id: string }> };
async function handleGET(_request: Request, context: Context) {
  try {
    const { id } = await context.params;
    const r = await database()
      .prepare(
        'SELECT payload::text,group_id FROM campaigns WHERE id=? AND owner_id=?',
      )
      .bind(id, requestUser().id)
      .first<{ payload: string; group_id: string | null }>();
    if (!r) throw new ApiError('Design not found.', 404);
    return Response.json(designFromRow(r), {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (e) {
    return failure(e);
  }
}
async function handlePUT(request: Request, context: Context) {
  try {
    const { id } = await context.params;
    let input = campaignSchema.parse(await readJson(request));
    if (input.id !== id) throw new ApiError('Design ID mismatch.');
    validateAssets(input.document);
    input.canvases?.forEach((canvas) => validateAssets(canvas.document));
    const db = database();
    const stored = await db
      .prepare(
        'SELECT payload::text,group_id FROM campaigns WHERE id=? AND owner_id=?',
      )
      .bind(id, requestUser().id)
      .first<{ payload: string; group_id: string | null }>();
    if (!stored) throw new ApiError('Design not found.', 404);
    const previous = designFromRow(stored);
    input = campaignSchema.parse(preserveEventWorkspaceFields(input, previous));
    const campaign = {
      ...syncCanvases(input),
      campaignId:
        input.campaignId === undefined ? stored.group_id : input.campaignId,
      revision: input.revision + 1,
      updatedAt: new Date().toISOString(),
    };
    await validateEventWorkspaceReferences(campaign, previous);
    const savedPayload = JSON.stringify(campaign);
    const r = await db.batch([
      db
        .prepare(
          'SELECT id FROM campaign_groups WHERE id=? AND owner_id=? AND archived=0 FOR SHARE',
        )
        .bind(campaign.campaignId, requestUser().id),
      db
        .prepare(
          'UPDATE campaigns SET name=?,payload=?,revision=?,updated_at=?,group_id=? WHERE id=? AND revision=? AND owner_id=? AND EXISTS(SELECT 1 FROM campaign_groups WHERE id=? AND owner_id=? AND archived=0)',
        )
        .bind(
          campaign.name,
          savedPayload,
          campaign.revision,
          campaign.updatedAt,
          campaign.campaignId,
          id,
          input.revision,
          requestUser().id,
          campaign.campaignId,
          requestUser().id,
        ),
      db
        .prepare(
          'INSERT INTO revisions(id,campaign_id,revision,payload,created_at) SELECT ?,id,revision,payload,updated_at FROM campaigns WHERE id=? AND owner_id=? AND payload=?::jsonb ON CONFLICT(campaign_id,revision) DO NOTHING',
        )
        .bind(crypto.randomUUID(), id, requestUser().id, savedPayload),
      mirrorEventConversation(db, campaign, savedPayload),
    ]);
    if (r[1].meta.changes !== 1)
      throw new ApiError(
        'This design changed in another tab. Export your edits, then reopen the latest saved version.',
        409,
      );
    return Response.json(campaign);
  } catch (e) {
    return failure(e);
  }
}
async function handleDELETE(request: Request, context: Context) {
  try {
    const { id } = await context.params;
    const input = (await readJson(request)) as { revision?: number };
    if (
      !Number.isInteger(input.revision) ||
      !input.revision ||
      input.revision < 1
    )
      throw new ApiError('Reopen this design before deleting it.');
    const db = database();
    const results = await db.batch([
      db
        .prepare(
          'SELECT id FROM campaigns WHERE id=? AND owner_id=? AND revision=? FOR UPDATE',
        )
        .bind(id, requestUser().id, input.revision),
      db
        .prepare(
          'DELETE FROM generation_jobs WHERE design_id=? AND owner_id=? AND consumed_at IS NOT NULL',
        )
        .bind(id, requestUser().id),
      db
        .prepare(`DELETE FROM campaigns WHERE id=? AND owner_id=? AND revision=?
        AND NOT EXISTS(SELECT 1 FROM generation_jobs WHERE design_id=? AND owner_id=? AND consumed_at IS NULL)
        RETURNING id`)
        .bind(id, requestUser().id, input.revision, id, requestUser().id),
    ]);
    if (results[2].results.length !== 1) {
      if (results[0].results.length === 1)
        throw new ApiError(
          'Wait for this design’s poster generation to finish before deleting it.',
          409,
        );
      throw new ApiError(
        'This design changed or was deleted in another tab. Refresh and try again.',
        409,
      );
    }
    return Response.json({ deleted: id });
  } catch (error) {
    return failure(error);
  }
}

export const GET = withAuth(handleGET);
export const PUT = withAuth(handlePUT);
export const DELETE = withAuth(handleDELETE);
