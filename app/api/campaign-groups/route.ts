import { requestUser } from '@/lib/request-user';
import { withAuth } from '@/lib/auth';
import { database, failure, readJson } from '@/lib/server';
import { campaignGroupSchema } from '@/lib/validation';
import { validateOwnedAssets } from '@/lib/owned-assets';

async function handlePOST(request: Request) {
  try {
    const input = campaignGroupSchema.parse(await readJson(request));
    if (input.brandKit) await validateOwnedAssets(input.brandKit);
    const group = {
      ...input,
      brandKit: input.brandKit ?? { secondaryColors: [], sponsorLogos: [] },
      id: crypto.randomUUID(),
      revision: 1,
      updatedAt: new Date().toISOString(),
    };
    await database()
      .prepare(
        'INSERT INTO campaign_groups(id,name,brand_brief,brand_kit,pinned,archived,revision,updated_at,owner_id) VALUES(?,?,?,?::jsonb,?,?,?,?,?)',
      )
      .bind(
        group.id,
        group.name,
        group.brandBrief,
        JSON.stringify(group.brandKit),
        Number(group.pinned),
        Number(group.archived),
        1,
        group.updatedAt,
        requestUser().id,
      )
      .run();
    return Response.json(group, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}

export const POST = withAuth(handlePOST);
