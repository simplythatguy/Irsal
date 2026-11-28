import { database, ApiError } from './server.ts';
import { requestUser } from './request-user.ts';

/** Resolve brand text only after exact owner checks. Never accept a corpus key from a client. */
export async function ownedBrandBrief(groupId?: string | null) {
  if (!groupId) return '';
  const row = await database()
    .prepare(
      'SELECT brand_brief FROM campaign_groups WHERE id=? AND owner_id=?',
    )
    .bind(groupId, requestUser().id)
    .first<{ brand_brief: string }>();
  if (!row) throw new ApiError('Project not found.', 404);
  return row.brand_brief.slice(0, 3000);
}

/** Only saved, owner-scoped text crosses the caption boundary. An empty override is intentional. */
export async function ownedCaptionBrandBrief(
  designId?: string,
  groupId?: string | null,
) {
  if (!designId) return ownedBrandBrief(groupId);
  const row = await database()
    .prepare(`SELECT group_id,
    payload->'organizationOverrides'->>'brandBrief' AS brand_brief
    FROM campaigns WHERE id=? AND owner_id=?`)
    .bind(designId, requestUser().id)
    .first<{ group_id: string | null; brand_brief: string | null }>();
  if (!row) throw new ApiError('Event not found.', 404);
  if (groupId !== undefined && row.group_id !== groupId)
    throw new ApiError('This Event belongs to another organization.', 409);
  const inherited = await ownedBrandBrief(row.group_id);
  return (row.brand_brief ?? inherited).slice(0, 3000);
}
