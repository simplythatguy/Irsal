import { requestUser } from '@/lib/request-user';
import { withAuth } from '@/lib/auth';
import { campaignSchema, validateAssets } from '@/lib/validation';
import { database, readJson, failure, ApiError } from '@/lib/server';
import { requireActiveGroup } from '@/lib/owned-assets';
import { syncCanvases } from '@/lib/canvases';
import { canPersistDesign } from '@/lib/workspace';
import { validateEventWorkspaceReferences } from '@/lib/event-workspace-store';
import { mirrorEventConversation } from '@/lib/event-conversation-store';
async function handleGET() {
  try {
    const r = await database()
      .prepare(
        "SELECT id,name,group_id AS \"campaignId\",updated_at,revision,(summary->>'pinned')::integer AS pinned,(summary->>'archived')::integer AS archived FROM campaigns WHERE owner_id=? ORDER BY updated_at DESC LIMIT 100",
      )
      .bind(requestUser().id)
      .all();
    return Response.json(r.results);
  } catch (e) {
    return failure(e);
  }
}
async function handlePOST(request: Request) {
  try {
    const input = campaignSchema.parse(await readJson(request));
    validateAssets(input.document);
    input.canvases?.forEach((canvas) => validateAssets(canvas.document));
    const campaign = {
      ...syncCanvases(input),
      campaignId: input.campaignId ?? null,
      id: crypto.randomUUID(),
      revision: 1,
      updatedAt: new Date().toISOString(),
    };
    const payload = JSON.stringify(campaign);
    const db = database();
    await requireActiveGroup(campaign.campaignId);
    if (!canPersistDesign({ ...input, revision: 0 }))
      throw new ApiError('Write a message before creating this event.');
    await validateEventWorkspaceReferences(campaign);
    const saved = await db.batch([
      db
        .prepare(
          'SELECT id FROM campaign_groups WHERE id=? AND owner_id=? AND archived=0 FOR SHARE',
        )
        .bind(campaign.campaignId, requestUser().id),
      db
        .prepare(
          'INSERT INTO campaigns(id,name,payload,revision,updated_at,group_id,owner_id) SELECT ?,?,?,?, ?,id,owner_id FROM campaign_groups WHERE id=? AND owner_id=? AND archived=0',
        )
        .bind(
          campaign.id,
          campaign.name,
          payload,
          1,
          campaign.updatedAt,
          campaign.campaignId ?? null,
          requestUser().id,
        ),
      db
        .prepare(
          'INSERT INTO revisions(id,campaign_id,revision,payload,created_at) SELECT ?,id,revision,payload,updated_at FROM campaigns WHERE id=? AND owner_id=?',
        )
        .bind(crypto.randomUUID(), campaign.id, requestUser().id),
      mirrorEventConversation(db, campaign, payload),
    ]);
    if (saved[1].meta.changes !== 1)
      throw new ApiError(
        'This organization changed. Refresh and choose an active organization.',
        409,
      );
    return Response.json(campaign, { status: 201 });
  } catch (e) {
    return failure(e);
  }
}

export const GET = withAuth(handleGET);
export const POST = withAuth(handlePOST);
