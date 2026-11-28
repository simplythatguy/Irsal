import { z } from 'zod';
import { withAuth, rateLimit } from '@/lib/auth';
import { requestUser } from '@/lib/request-user';
import {
  database,
  runtimeEnv,
  ApiError,
  failure,
  readJson,
} from '@/lib/server';
import { campaignSchema } from '@/lib/validation';
import { canvasesFor } from '@/lib/canvases';
import { generateOpenAIStructured } from '@/lib/openai-structured';
import { openAITextConfig } from '@/lib/text-provider';
import { listSocialAccounts } from '@/lib/social';
import { acceptsShareCanvas, manualShareGroups } from '@/lib/share-review';
import {
  readSharePosterOrigins,
  shareCarouselMetadata,
  hasShareCarouselEvidence,
  distinctSharePosterFamilies,
  SHARE_CAROUSEL_GUIDE,
} from '@/lib/share-carousel-provenance';

export const POST = withAuth(async (request: Request) => {
  try {
    await rateLimit(`share-carousel:${requestUser().id}`, 20, 3600);
    const input = z
      .object({
        eventId: z.uuid(),
        revision: z.number().int().positive(),
        accountId: z.string().min(1).max(100),
      })
      .strict()
      .parse(await readJson(request));
    const row = await database()
      .prepare(
        'SELECT payload FROM campaigns WHERE id=? AND owner_id=? AND revision=?',
      )
      .bind(input.eventId, requestUser().id, input.revision)
      .first<{ payload: unknown }>();
    if (!row)
      throw new ApiError(
        'Save the latest event before choosing a carousel.',
        409,
      );
    const event = campaignSchema.parse(row.payload),
      account = (await listSocialAccounts(false)).accounts.find(
        (a) => a.id === input.accountId,
      );
    if (!account) throw new ApiError('Account not found.', 404);
    if (!['instagram', 'tiktok'].includes(account.platform))
      throw new ApiError('This account does not support carousels.');
    const groups = manualShareGroups(event);
    // Manual membership/order wins before any inference, even if oversized.
    if (groups.length)
      return Response.json(
        groups.length === 1
          ? { canvasIds: groups[0].canvasIds, groupId: groups[0].id }
          : { canvasIds: [], needsGroupChoice: true },
        { headers: { 'Cache-Control': 'private, no-store' } },
      );
    const maximum = account.platform === 'instagram' ? 10 : 12;
    const candidates = canvasesFor(event)
      .filter((c) => acceptsShareCanvas(c, account, 'carousel'))
      .slice(-12);
    if (candidates.length < 2) return Response.json({ canvasIds: [] });
    const ids = new Set(candidates.map((c) => c.id));
    const schema = z.object({ canvasIds: z.array(z.string()).max(maximum) });
    const origins = await readSharePosterOrigins(
      database(),
      requestUser().id,
      event,
    );
    const posters = shareCarouselMetadata(candidates, origins);
    if (!hasShareCarouselEvidence(posters))
      return Response.json(
        { canvasIds: [] },
        {
          headers: { 'Cache-Control': 'private, no-store' },
        },
      );
    const env = runtimeEnv();
    const result = await generateOpenAIStructured(
      schema,
      SHARE_CAROUSEL_GUIDE,
      {
        event: event.event,
        posters,
      },
      {
        apiKey: env.OPENAI_API_KEY,
        ...openAITextConfig(env, 'general', 'low'),
        maxOutputTokens: 1200,
        timeoutMs: 25_000,
      },
    );
    if (
      new Set(result.canvasIds).size !== result.canvasIds.length ||
      result.canvasIds.some((id) => !ids.has(id)) ||
      result.canvasIds.length === 1 ||
      !distinctSharePosterFamilies(result.canvasIds, origins)
    )
      throw new ApiError('Choose this carousel’s posters manually.', 502);
    return Response.json(result, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    return failure(error);
  }
});
