import { z } from 'zod';
import { requireDesign, requireGroup } from './owned-assets';
import { failure, ApiError, runtimeEnv } from './server';
import {
  campaignSchema,
  eventSchema,
  formatSchema,
  imageCommentSchema,
} from './validation';
import { createArtwork, readArtwork } from './design-assets';
import { dimensions, blankCampaign } from './document';
import { eventLifecycleSchema, type EventOrganizationOverrides } from './event-workspace';
import { eventLocationSchema } from './event-location';
import {
  canvasImageKey,
  canSendImageRequest,
  commentInstructions,
  MAX_IMAGE_COMMENTS,
} from './image-comments';
import {
  imageDesignPrompt,
  imageDocument,
  imageOutputSize,
  requestsNewPoster,
} from './image-design';
import { discoverPosterTaste, preparePosterTaste } from './poster-taste-store';
import { refinePosterPrompt, POSTER_PROMPT_VERSION } from './poster-prompt';
import { posterEventFacts } from './poster-event-facts';
import { posterOriginalityPlan } from './poster-originality';
import { OpenAIStructuredError } from './openai-structured';
import { posterConversationSchema } from './poster-conversation';
import {
  selectFreshPosterContext,
  type FreshPosterContext,
} from './poster-fresh-context';
import {
  brandSelectionSchema,
  campaignDirection,
  campaignLogoReferences,
  companyLogoOptions,
  readBrandKit,
  selectedCompanyLogo,
  type CampaignContext,
} from './campaign-brand';

const assetUrl = z.string().regex(/^\/api\/assets\/[a-f0-9-]{36}$/);

export const generationJobRequestSchema = z.object({
  requestId: z.uuid(),
  designId: z.uuid(),
  sourceRevision: z.number().int().min(1),
  inputCanvasId: z.string().min(1).max(80),
  targetCanvasId: z.string().min(1).max(80),
  kind: z.enum(['design', 'format']),
  resultCanvasId: z.uuid().optional(),
  userMessageId: z.string().min(1).max(80).optional(),
  /** This poster's place in a set of fresh posters the organizer asked to choose between. */
  choice: z.number().int().min(0).max(3).optional(),
});

export const posterGenerationRequestSchema = z
  .object({
    brief: z.string().max(10000),
    current: campaignSchema.optional(),
    savedEvent: eventSchema.optional(),
    // The exact saved revision's schedule and place, so a first poster can print them cleanly.
    savedLifecycle: eventLifecycleSchema.optional(),
    savedLocation: eventLocationSchema.nullable().optional(),
    conversation: posterConversationSchema.optional(),
    campaignId: z.uuid().nullable().optional(),
    brandSelection: brandSelectionSchema.optional(),
    format: formatSchema.default('portrait'),
    customSize: z
      .object({
        width: z.number().int().min(200).max(5000),
        height: z.number().int().min(200).max(5000),
      })
      .optional(),
    sourceUrl: assetUrl.optional(),
    annotatedUrl: assetUrl.optional(),
    newIdea: z.boolean().optional(),
    assets: z.array(assetUrl).max(8).default([]),
    comments: z
      .array(imageCommentSchema.extend({ cropUrl: assetUrl.optional() }))
      .max(MAX_IMAGE_COMMENTS)
      .default([]),
    job: generationJobRequestSchema.optional(),
  })
  .refine(
    (input) => canSendImageRequest(input.brief, input.comments),
    'Write a message or add a comment.',
  )
  .refine(
    (input) => commentInstructions(input.brief, input.comments).length <= 10000,
    'Keep the message and comments under 10,000 characters.',
  );

export type PosterGenerationRequest = z.infer<
  typeof posterGenerationRequestSchema
>;

type PreparedGeneration = {
  input: PosterGenerationRequest;
  document: NonNullable<PosterGenerationRequest['current']>['document'];
  width: number;
  height: number;
  outputSize: string;
  campaignContext?: CampaignContext;
};

function promptFailure(error: unknown, phase: 'context' | 'commission') {
  return Object.assign(
    new ApiError(
      error instanceof ApiError
        ? error.message
        : error instanceof OpenAIStructuredError && error.status === 504
          ? 'Preparing your design took too long. Please try again; your poster has not been changed.'
          : 'The design prompt could not be prepared. Please try again.',
      error instanceof OpenAIStructuredError || error instanceof ApiError
        ? error.status
        : 502,
    ),
    {
      diagnostic: {
        stage: 'prompt',
        phase,
        version: POSTER_PROMPT_VERSION,
        ...(error instanceof OpenAIStructuredError
          ? {
              ...error.diagnostics,
              reason: error.message,
              validationIssues: error.validationIssues,
            }
          : {}),
      },
    },
  );
}

/** Validate every cheap ownership and geometry rule before a job is queued. */
export async function preparePosterGeneration(
  value: unknown,
  acceptedContext?: CampaignContext | null,
  eventOverrides?: EventOrganizationOverrides,
): Promise<PreparedGeneration> {
  let input = posterGenerationRequestSchema.parse(value);
  const adapting = input.job?.kind === 'format';
  const freshIdea =
    !adapting && (input.newIdea ?? requestsNewPoster(input.brief));
  if (adapting) {
    if (!input.current || !input.sourceUrl)
      throw new ApiError(
        'Select an existing poster before creating a new size.',
        400,
      );
    input = {
      ...input,
      newIdea: false,
      annotatedUrl: undefined,
      comments: [],
      assets: [],
      conversation: undefined,
    };
  }
  if (input.current) await requireDesign(input.current.id);
  const groupId = input.campaignId ?? input.current?.campaignId;
  const group =
    acceptedContext === undefined && groupId
      ? await requireGroup(groupId)
      : undefined;
  const campaignContext =
    acceptedContext ??
    (group
      ? {
          name: group.name,
          brandBrief: eventOverrides?.brandBrief ?? group.brand_brief,
          revision: group.revision,
          brandKit: eventOverrides?.brandKit ?? readBrandKit(group.brand_kit),
          selection: brandSelectionSchema.parse(
            input.brandSelection ?? input.current?.brandSelection ?? {},
          ),
        }
      : undefined);
  if (
    campaignContext?.selection.logo &&
    input.job?.kind !== 'format' &&
    companyLogoOptions(campaignContext.brandKit).length > 0 &&
    !selectedCompanyLogo(campaignContext.brandKit, campaignContext.selection)
  )
    throw new ApiError(
      'Choose which company logo to use for this poster.',
      400,
    );
  if (input.current && !input.sourceUrl && !freshIdea)
    throw new ApiError(
      'The original poster image is required for an edit.',
      400,
    );
  if (input.comments.length && !input.current)
    throw new ApiError('Select a poster before adding comments.', 400);
  if (
    new Set(input.comments.map((comment) => comment.id)).size !==
    input.comments.length
  )
    throw new ApiError('Each comment must have a unique ID.', 400);
  if (input.annotatedUrl && !input.current)
    throw new ApiError('An annotated guide requires an original poster.', 400);
  if (
    input.comments.some(
      (comment) =>
        comment.sourceKey !==
          canvasImageKey({
            document: input.current!.document,
            format: input.current!.canvasFormat ?? 'portrait',
          }) || comment.canvasId !== (input.current!.activeCanvasId ?? 'main'),
    )
  )
    throw new ApiError(
      'These comments belong to an earlier poster. Add them to the current image before sending.',
      409,
    );
  if (freshIdea)
    input = {
      ...input,
      newIdea: true,
      sourceUrl: undefined,
      annotatedUrl: undefined,
      comments: input.comments.map(
        ({ cropUrl: _cropUrl, ...comment }) => comment,
      ),
    };
  const document = {
    ...(input.current?.document ?? blankCampaign().document),
    ...(input.customSize ? { customSize: input.customSize } : {}),
  };
  const { width, height } = dimensions(document, input.format);
  if (width / height < 1 / 3 || width / height > 3)
    throw new ApiError(
      'Choose a canvas aspect ratio between 1:3 and 3:1.',
      400,
    );
  const urls = [
    input.sourceUrl,
    input.annotatedUrl,
    ...input.comments.map((comment) => comment.cropUrl),
    ...input.assets,
  ].filter((url): url is string => !!url);
  if (
    urls.length +
      (adapting ? 0 : campaignLogoReferences(campaignContext).length) >
    16
  )
    throw new ApiError(
      'This request exceeds 16 image references, including project brand assets. Remove an attachment or ask to leave out project logos, then send again.',
      400,
    );
  return {
    input,
    document,
    width,
    height,
    outputSize: imageOutputSize(width, height),
    campaignContext,
  };
}

/** One complete poster request. The caller owns its execution lifetime. */
export async function executePosterGeneration(
  value: unknown,
  origin: string,
  progress: (message: string) => void = () => {},
  acceptedContext?: CampaignContext | null,
) {
  const started = performance.now();
  const timings: Record<string, number> = {};
  let stage = 'context';
  try {
    const { input, document, width, height, outputSize, campaignContext } =
      await preparePosterGeneration(value, acceptedContext);
    const adapting = input.job?.kind === 'format';
    const logos = adapting ? [] : campaignLogoReferences(campaignContext);
    const urls = [
      input.sourceUrl,
      input.annotatedUrl,
      ...input.comments.map((comment) => comment.cropUrl),
      ...input.assets,
    ].filter((url): url is string => !!url);
    const references = await Promise.all(
      [...urls, ...logos.map((logo) => logo.url)].map((url) =>
        readArtwork(url, origin),
      ),
    );
    const newIdea = !adapting && (!input.current || input.newIdea === true);
    const freshIdea = input.newIdea === true;
    const env = runtimeEnv();
    progress(newIdea ? 'Preparing your design…' : 'Preparing your changes…');
    const promptModel = env.POSTER_PROMPT_MODEL?.trim();
    // The accepted job ID is durable across delivery/recovery. A direct local
    // request creates one fallback here, reused by retrieval and corrections.
    const variation = input.job?.requestId ?? crypto.randomUUID();
    const originalityPlan = posterOriginalityPlan(
      variation,
      input.job?.choice !== undefined && input.job.userMessageId
        ? { set: input.job.userMessageId, index: input.job.choice }
        : undefined,
    );
    // Discover from the user's meaning before refining the visual direction.
    // Discovery and refinement share one preparation budget.
    const promptStarted = performance.now();
    const promptRemaining = () => {
      const remaining = 180000 - Math.round(performance.now() - promptStarted);
      if (remaining <= 0)
        throw new OpenAIStructuredError(
          'The poster preparation deadline expired. No image was requested.',
          504,
        );
      return remaining;
    };
    let freshContext: FreshPosterContext | undefined;
    if (freshIdea) {
      stage = 'prompt';
      try {
        freshContext = { facts: [], wording: [], requirements: [] };
        const existingEvent = input.current
          ? {
              title: input.current.event.title.slice(0, 150),
              description: input.current.event.description.slice(0, 2500),
              date: input.current.event.date.slice(0, 150),
              time: input.current.event.time.slice(0, 150),
              venue: input.current.event.venue.slice(0, 300),
              organizer: input.current.event.organizer.slice(0, 300),
              website: input.current.event.website.slice(0, 300),
            }
          : undefined;
        if (
          input.conversation?.messages.length ||
          existingEvent?.title.trim() ||
          existingEvent?.description.trim()
        ) {
          if (!promptModel)
            throw new ApiError(
              'Fresh poster preparation is not configured.',
              503,
            );
          freshContext = await selectFreshPosterContext(
            {
              brief: input.brief,
              conversation: input.conversation,
              existingEvent,
            },
            {
              apiKey: env.OPENAI_API_KEY,
              model: promptModel,
              serviceTier:
                env.POSTER_PROMPT_SERVICE_TIER ?? env.OPENAI_SERVICE_TIER,
              timeoutMs: Math.min(25000, promptRemaining()),
            },
          );
        }
      } catch (error) {
        throw promptFailure(error, 'context');
      } finally {
        timings.prompt_ms = Math.round(performance.now() - promptStarted);
      }
    }
    stage = 'references';
    const tasteStarted = performance.now();
    const tasteInput = {
      brief:
        (freshContext
          ? `Current event subject: ${freshContext.facts.join('\n')}\nCurrent request (takes precedence): ${input.brief}`
          : input.current
            ? `Existing subject context: ${input.current.event.title}\nCurrent request (takes precedence): ${input.brief}`
            : input.brief) +
        `\n${input.comments.map((comment) => comment.text).join('\n')}\n${campaignDirection(campaignContext)}`,
      aspectRatio: width / height,
      firstReference: references.length + 1,
      variation,
      commissionDirection: !promptModel,
      conditioning: promptModel ? ('house' as const) : ('images' as const),
    };
    const discovery =
      newIdea && input.assets.length === 0 && references.length < 16
        ? await discoverPosterTaste(tasteInput)
        : undefined;
    const discoveryMs = Math.round(performance.now() - tasteStarted);
    let refined;
    let copyMode: 'verbatim' | 'compose' = 'verbatim';
    if (newIdea && promptModel) {
      stage = 'prompt';
      try {
        promptRemaining();
        refined = await refinePosterPrompt(
          {
            brief: input.brief,
            conversation: freshIdea ? undefined : input.conversation,
            freshContext,
            comments: input.comments.map((comment) => comment.text),
            aspectRatio: width / height,
            hasSource: !!input.sourceUrl,
            hasAttachments: input.assets.length > 0,
            brandBrief: campaignDirection(campaignContext),
            referenceGuidance: discovery?.guidance,
            originalityPlan,
            ...(!freshIdea && input.current
              ? {
                  existingEvent: {
                    title: input.current.event.title.slice(0, 150),
                    description: input.current.event.description.slice(0, 2500),
                  },
                }
              : {}),
            // The saved schedule and place print in their clean form when the organizer's own
            // words state them.
            eventFacts:
              input.savedEvent || input.current
                ? posterEventFacts(
                    input.savedEvent
                      ? {
                          event: input.savedEvent,
                          lifecycle: input.savedLifecycle,
                          eventLocation: input.savedLocation,
                        }
                      : input.current!,
                    [
                  input.brief,
                  ...input.comments.map((comment) => comment.text),
                  ...(input.conversation?.messages
                    .filter((message) => message.role === 'user')
                    .map((message) => message.text) ?? []),
                    ],
                  )
                : undefined,
          },
          {
            apiKey: env.OPENAI_API_KEY,
            model: promptModel,
            serviceTier:
              env.POSTER_PROMPT_SERVICE_TIER ?? env.OPENAI_SERVICE_TIER,
            timeoutMs: promptRemaining(),
          },
        );
        copyMode = refined.copyMode;
      } catch (error) {
        throw promptFailure(error, 'commission');
      } finally {
        timings.prompt_ms = Math.round(performance.now() - promptStarted);
      }
    }
    // Explicit attachments and ordinary edits bypass the private library.
    stage = 'references';
    const referenceStarted = performance.now();
    const taste = discovery
      ? await preparePosterTaste({
          ...tasteInput,
          discovery,
        })
      : undefined;
    if (taste)
      timings.reference_ms =
        discoveryMs + Math.round(performance.now() - referenceStarted);
    // Keep supplied facts locally. Poster generation must never start or wait
    // for a second model to extract text or prepare caption metadata.
    const event = input.savedEvent ??
      input.current?.event ?? {
        ...blankCampaign().event,
        title: input.brief.trim().split('\n')[0].slice(0, 150) || 'New design',
        description: input.brief.slice(0, 2500),
      };
    stage = 'image';
    progress(newIdea ? 'Creating your design…' : 'Making your changes…');
    const imageStarted = performance.now();
    const artwork = await createArtwork(
      imageDesignPrompt({
        brief: input.brief,
        conversation: freshIdea ? undefined : input.conversation,
        freshContext,
        editing: !newIdea,
        adapting,
        format: input.format,
        document,
        comments: freshIdea ? [] : input.comments,
        textComments: freshIdea
          ? input.comments.map((comment) => comment.text)
          : undefined,
        annotated: !!input.annotatedUrl,
        hasSource: !!input.sourceUrl,
        refinedDirection: refined?.direction,
        craftPlan: refined?.craftPlan,
        lettering: refined?.lettering,
        authoredCopy: refined?.authoredCopy,
        copyMode,
        referenceDirection: taste?.prompt,
        history: freshIdea
          ? undefined
          : input.current?.messages?.slice(-6).map((message) => ({
              role: message.role,
              text: message.text.slice(0, 1500),
            })),
        campaignContext,
        logoReferences: logos.map((logo, index) => ({
          role: logo.role,
          reference: urls.length + index + 1,
        })),
      }),
      '4:5',
      [...references, ...(taste?.references ?? [])],
      undefined,
      '2K',
      newIdea ? 'asset' : 'edit',
      outputSize,
    );
    timings.image_ms = Math.round(performance.now() - imageStarted);
    timings.server_total_ms = Math.round(performance.now() - started);
    return Response.json({
      event,
      document: imageDocument(artwork.url, input.format, document.customSize),
      reflow: false,
      reviewed: [input.format],
      message: newIdea ? 'Your design is ready.' : 'Your changes are ready.',
      timings,
      diagnostics: {
        image: artwork.diagnostic,
        ...(refined ? { prompt: refined.diagnostic } : {}),
        ...(taste ? { taste: taste.diagnostic } : {}),
        ...(campaignContext
          ? {
              campaign: {
                revision: campaignContext.revision,
                hasCreativeDirection: !!campaignContext.brandBrief.trim(),
              },
            }
          : {}),
      },
    });
  } catch (error) {
    timings.server_total_ms = Math.round(performance.now() - started);
    const response = failure(error);
    return Response.json(
      {
        ...((await response.json()) as Record<string, unknown>),
        timings,
        failedStage: stage,
        ...(error && typeof error === 'object' && 'diagnostic' in error
          ? { diagnostic: error.diagnostic }
          : {}),
      },
      { status: response.status },
    );
  }
}
