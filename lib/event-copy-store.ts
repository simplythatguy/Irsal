import { z } from 'zod';
import { ApiError, database } from './server';
import { requestUser } from './request-user';
import { validateOwnedAssets } from './owned-assets';
import { campaignSchema } from './validation';
import { canvasesFor } from './canvases';
import { emptyEventPlan, eventPlanSchema } from './event-operations';
import { emptyTicketing, ticketingSettingsSchema } from './event-ticketing';
import { hashEventValue } from './event-registration-store';
import {
  copyEventSetup,
  eventCopyAssetIds,
  eventCopyPreviewSchema,
  eventCopyRequestSchema,
  eventCopyResultSchema,
  eventCopyRevisionsSchema,
  type EventCopyPreview,
  type EventCopyResult,
} from './event-copy';

const sourceSchema = z.object({
  campaign: campaignSchema,
  plan: eventPlanSchema.nullable(),
  ticketing: ticketingSettingsSchema.nullable(),
  revisions: eventCopyRevisionsSchema,
  organizationName: z.string().nullable(),
  organizationArchived: z.number().int().nullable(),
  teamName: z.string().nullable(),
  generationPending: z.boolean(),
});

export async function readEventCopySource(eventId: string) {
  const row = await database()
    .prepare(`SELECT jsonb_build_object(
      'campaign',c.payload || jsonb_build_object('id',c.id,'campaignId',c.group_id,'teamId',c.team_id,'revision',c.revision,'updatedAt',c.updated_at),
      'plan',p.payload,'ticketing',r.ticketing,
      'revisions',jsonb_build_object('event',c.revision,'plan',COALESCE(p.revision,0),'registration',COALESCE(r.revision,0),'ticketing',COALESCE(r.ticketing_revision,0)),
      'organizationName',g.name,'organizationArchived',g.archived,'teamName',t.name,
      'generationPending',EXISTS(SELECT 1 FROM generation_jobs j WHERE j.design_id=c.id AND j.owner_id=c.owner_id AND j.consumed_at IS NULL)
    ) AS source FROM campaigns c
    LEFT JOIN event_plans p ON p.event_id=c.id AND p.owner_id=c.owner_id
    LEFT JOIN event_registrations r ON r.event_id=c.id AND r.owner_id=c.owner_id
    LEFT JOIN campaign_groups g ON g.id=c.group_id AND g.owner_id=c.owner_id
    LEFT JOIN event_teams t ON t.id=c.team_id AND t.organization_id=c.group_id AND t.owner_id=c.owner_id
    WHERE c.id=? AND c.owner_id=?`)
    .bind(eventId, requestUser().id)
    .first<{ source: unknown }>();
  if (!row) throw new ApiError('Event not found.', 404);
  const source = sourceSchema.parse(row.source);
  if (source.campaign.archived)
    throw new ApiError('Restore this event before copying it.', 409);
  if (
    !source.campaign.campaignId ||
    !source.organizationName ||
    source.organizationArchived !== 0
  )
    throw new ApiError(
      'Choose an active owned organization before copying this event.',
      409,
    );
  if (source.campaign.teamId && !source.teamName)
    throw new ApiError(
      'This event team is no longer available in its organization.',
      409,
    );
  if (source.generationPending)
    throw new ApiError(
      "Finish or recover this event's poster request before copying it.",
      409,
    );
  return {
    ...source,
    organizationId: source.campaign.campaignId,
    organizationName: source.organizationName,
    plan: source.plan ?? emptyEventPlan(),
    ticketing: source.ticketing ?? emptyTicketing(),
  };
}

export async function readEventCopy(
  eventId: string,
): Promise<EventCopyPreview> {
  const source = await readEventCopySource(eventId);
  return eventCopyPreviewSchema.parse({
    source: {
      id: eventId,
      name: source.campaign.name,
      organizationId: source.organizationId,
      organizationName: source.organizationName,
      teamId: source.campaign.teamId ?? null,
      teamName: source.teamName,
    },
    revisions: source.revisions,
    counts: {
      posters: canvasesFor(source.campaign).filter(
        (canvas) => canvas.document.layers.length > 0,
      ).length,
      tasks: source.plan.tasks.length,
      agenda: source.plan.agenda.length,
      budgetItems: source.plan.expenses.length,
      tickets: source.ticketing.tickets.length,
      questions: source.ticketing.questions.length,
      faqs: source.ticketing.faqs.length,
      pageAgenda: source.ticketing.agenda.length,
    },
  });
}

const databaseErrorSchema = z.object({ code: z.string(), message: z.string() });
function copyError(error: unknown): never {
  const parsed = databaseErrorSchema.safeParse(error);
  if (parsed.success) {
    const { code, message } = parsed.data;
    if (code === 'P0001') throw new ApiError(message, 409);
    if (code === 'P0002') throw new ApiError(message, 404);
    if (code === '42501')
      throw new ApiError('This account is no longer available.', 409);
    if (['40P01', '40001', '23503', '23505'].includes(code))
      throw new ApiError(
        'This event setup changed. Retry the same copy request or refresh the review.',
        409,
      );
  }
  throw error;
}

export async function createEventCopy(
  eventId: string,
  input: unknown,
): Promise<EventCopyResult> {
  const request = eventCopyRequestSchema.parse(input);
  const requestHash = await hashEventValue(
    JSON.stringify({ sourceEventId: eventId, ...request }),
  );
  const db = database();
  const execute = async (setup: ReturnType<typeof copyEventSetup> | null) => {
    const row = await db
      .prepare(
        'SELECT * FROM irsal_copy_event(?,?,?,?,?::jsonb,?::jsonb,?::jsonb,?::jsonb,?,?::text[])',
      )
      .bind(
        requestUser().id,
        eventId,
        request.requestId,
        requestHash,
        JSON.stringify(request.revisions),
        setup ? JSON.stringify(setup.campaign) : null,
        setup ? JSON.stringify(setup.plan) : null,
        setup ? JSON.stringify(setup.ticketing) : null,
        setup ? crypto.randomUUID() : null,
        setup ? eventCopyAssetIds(setup.campaign) : [],
      )
      .first();
    return row ? eventCopyResultSchema.parse(row) : null;
  };
  try {
    const replay = await execute(null);
    if (replay) return replay;
    const source = await readEventCopySource(eventId);
    if (
      eventCopyRevisionsSchema
        .keyof()
        .options.some((key) => request.revisions[key] !== source.revisions[key])
    )
      throw new ApiError(
        'This event setup changed. Refresh the copy review and try again.',
        409,
      );
    const setup = copyEventSetup({
      source: source.campaign,
      plan: source.plan,
      ticketing: source.ticketing,
      request,
    });
    await validateOwnedAssets(setup.campaign);
    const result = await execute(setup);
    if (!result)
      throw new ApiError(
        'The event could not be copied. Retry the same request.',
        409,
      );
    return result;
  } catch (error) {
    return copyError(error);
  }
}
