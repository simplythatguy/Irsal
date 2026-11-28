import { requestUser } from '@/lib/request-user';
import { withAuth } from '@/lib/auth';
import { ApiError, database, failure, readJson } from '@/lib/server';
import { campaignGroupSchema } from '@/lib/validation';
import { groupFromRow } from '@/lib/workspace';
import { deleteCampaignGroup } from '@/lib/campaign-group-deletion';
import { validateOwnedAssets } from '@/lib/owned-assets';
type Context = { params: Promise<{ id: string }> };

async function handleGET(_request: Request, context: Context) {
  try {
    const { id } = await context.params;
    const row = await database()
      .prepare('SELECT * FROM campaign_groups WHERE id=? AND owner_id=?')
      .bind(id, requestUser().id)
      .first<Record<string, unknown>>();
    if (!row) throw new ApiError('Project not found.', 404);
    return Response.json(groupFromRow(row), {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    return failure(error);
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
      throw new ApiError('Reopen this project before deleting it.');
    const db = database();
    const result = await deleteCampaignGroup(db, {
      id,
      ownerId: requestUser().id,
      revision: input.revision,
    });
    if (result.status === 'active-generation')
      throw new ApiError(
        'Wait for poster generation in this project to finish before deleting it.',
        409,
      );
    if (result.status === 'conflict')
      throw new ApiError(
        'This project changed or was deleted in another tab. Refresh and try again.',
        409,
      );
    return Response.json({
      deleted: id,
      designs: result.designs,
    });
  } catch (error) {
    return failure(error);
  }
}
async function handlePUT(request: Request, context: Context) {
  try {
    const { id } = await context.params;
    const input = campaignGroupSchema
      .required({ revision: true })
      .parse(await readJson(request));
    if (input.brandKit) await validateOwnedAssets(input.brandKit);
    const group = {
      ...input,
      id,
      revision: input.revision + 1,
      updatedAt: new Date().toISOString(),
    };
    const db = database();
    // Serialize archival with new events and moves, preserving active destinations.
    const results = await db.batch([
      db
        .prepare(
          'SELECT id FROM campaign_groups WHERE id=? AND revision=? AND owner_id=? FOR UPDATE',
        )
        .bind(id, input.revision, requestUser().id),
      db
        .prepare(
          'UPDATE campaign_groups SET name=?,brand_brief=?,brand_kit=COALESCE(?::jsonb,brand_kit),pinned=?,archived=?,revision=?,updated_at=? WHERE id=? AND revision=? AND owner_id=? AND (archived=1 OR ?=0 OR NOT EXISTS(SELECT 1 FROM campaigns WHERE group_id=? AND owner_id=?)) RETURNING *',
        )
        .bind(
          group.name,
          group.brandBrief,
          group.brandKit ? JSON.stringify(group.brandKit) : null,
          Number(group.pinned),
          Number(group.archived),
          group.revision,
          group.updatedAt,
          id,
          input.revision,
          requestUser().id,
          Number(group.archived),
          id,
          requestUser().id,
        ),
    ]);
    const result = results[1].results[0];
    if (!result && results[0].results.length && group.archived)
      throw new ApiError(
        'Move or delete this organization’s events before archiving it. Events can be archived individually.',
        409,
      );
    if (!result)
      throw new ApiError(
        'This project changed in another tab. Reopen its settings and try again.',
        409,
      );
    return Response.json(groupFromRow(result));
  } catch (error) {
    return failure(error);
  }
}

export const GET = withAuth(handleGET);
export const DELETE = withAuth(handleDELETE);
export const PUT = withAuth(handlePUT);
