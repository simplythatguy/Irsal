import { withAuth } from '@/lib/auth';
import { z } from 'zod';
import { eventSchema, eventTextUpdateSchema } from '@/lib/validation';
import { readJson, failure, runtimeEnv, ApiError } from '@/lib/server';
import { generateCopyStructured } from '@/lib/generation';
import { generationResponse } from '@/lib/generation-stream';
import {
  CAPTION_CHANNELS,
  COPY_GUIDANCE_VERSION,
  captionBudget,
  captionInstruction,
} from '@/lib/copy-guidance';
import { lookupCaptionContext } from '@/lib/caption-context';
import {
  captionIdentityIssues,
  captionIssues,
  usedCaptionContext,
} from '@/lib/caption-quality';
import { openAITextConfig } from '@/lib/text-provider';
import { captionValidation } from '@/lib/social-contract';
import { ownedCaptionBrandBrief } from '@/lib/caption-brand';
async function handlePOST(request: Request) {
  return generationResponse(request, async (progress) => {
    try {
      const input = z
        .object({
          event: eventSchema,
          designId: z.uuid().optional(),
          campaignId: z.uuid().nullable().optional(),
          eventUpdates: z.array(eventTextUpdateSchema).max(60).optional(),
          platform: z.enum(CAPTION_CHANNELS.map((channel) => channel.value)),
          format: z.enum(['post', 'reel']).default('post'),
          postType: z.enum(['post', 'carousel', 'message']).optional(),
          tone: z.string().max(80),
          instruction: z.string().max(2500).optional(),
          current: z.string().max(5000).optional(),
          freshness: z.boolean().optional().default(true),
        })
        .parse(await readJson(request));
      if (
        !input.event.title.trim() &&
        !input.event.description.trim() &&
        !input.eventUpdates?.some((update) => update.after.trim())
      )
        throw new ApiError(
          'Add the event name or a short description in Event details before drafting a caption.',
        );
      const started = performance.now();
      const env = runtimeEnv();
      const brandBrief = await ownedCaptionBrandBrief(
        input.designId,
        input.campaignId,
      );
      progress('Checking relevant current context…');
      const context = await lookupCaptionContext(input.event, input.platform, {
        enabled: input.freshness,
        apiKey: env.OPENAI_API_KEY,
        model: openAITextConfig(env, 'design', 'low').model,
      });
      const contextMs = Math.round(performance.now() - started);
      progress('Writing your invitation…');
      const schema = z.object({
        caption: z.string().min(1).max(captionBudget(input.platform)),
        usedContextIds: z.array(z.string().max(40)).max(3),
      });
      let corrections: string[] = [];
      for (let attempt = 0; attempt < 2; attempt++) {
        let result: z.infer<typeof schema>;
        try {
          result = await generateCopyStructured(
            schema,
            captionInstruction(input.platform),
            {
              purpose: 'caption',
              event: input.event,
              eventUpdates: input.eventUpdates,
              platform: input.platform,
              format: input.format,
              postType: input.postType,
              tone: input.tone,
              instruction: input.instruction,
              current: input.current,
              currentContext: context.items.map(({ id, phrase }) => ({
                id,
                phrase,
              })),
              requiredCorrections: corrections,
              brandBrief,
            },
          );
        } catch (error) {
          const feedback = (error as { validationIssues?: string[] })
            .validationIssues;
          if (attempt === 0 && feedback?.length) {
            corrections = feedback;
            continue;
          }
          throw error;
        }
        corrections = captionIssues(
          result.caption,
          result.usedContextIds,
          input.event,
          context,
          input.eventUpdates,
        );
        corrections.push(
          ...captionValidation(result.caption, input.platform, input.format),
          ...captionIdentityIssues(result.caption, input.event.title),
        );
        if (!corrections.length)
          return Response.json({
            caption: result.caption,
            context: {
              ...context,
              usedIds: usedCaptionContext(
                result.caption,
                result.usedContextIds,
                context,
              ),
            },
            guidanceVersion: COPY_GUIDANCE_VERSION,
            timings: {
              context_ms: contextMs,
              copy_ms: Math.round(performance.now() - started) - contextMs,
              total_ms: Math.round(performance.now() - started),
            },
          });
        progress('Checking the wording and links…');
      }
      throw new ApiError(
        'The caption needs another wording check. Your current caption is unchanged. Please try again.',
        502,
      );
    } catch (e) {
      return failure(e);
    }
  });
}

export const POST = withAuth(handlePOST);
