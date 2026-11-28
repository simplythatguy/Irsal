import { z } from 'zod';
import { blankCampaign, type Campaign, type PosterDocument } from './document';
import { canvasesFor } from './canvases';
import { eventPlanSchema, type EventPlan } from './event-operations';
import {
  ticketingSettingsSchema,
  type TicketingSettings,
} from './event-ticketing';
import { campaignSchema } from './validation';

export const eventCopyRevisionsSchema = z.strictObject({
  event: z.number().int().min(1),
  plan: z.number().int().min(0),
  registration: z.number().int().min(0),
  ticketing: z.number().int().min(0),
});
export const eventCopyRequestSchema = z.strictObject({
  requestId: z.uuid(),
  name: z.string().trim().min(1).max(150),
  includePosters: z.boolean(),
  revisions: eventCopyRevisionsSchema,
});
export type EventCopyRequest = z.infer<typeof eventCopyRequestSchema>;
export const eventCopyPreviewSchema = z.object({
  source: z.object({
    id: z.string().min(1).max(80),
    name: z.string().min(1).max(150),
    organizationId: z.uuid(),
    organizationName: z.string().min(1).max(150),
    teamId: z.uuid().nullable(),
    teamName: z.string().nullable(),
  }),
  revisions: eventCopyRevisionsSchema,
  counts: z.object({
    posters: z.number().int().min(0).max(12),
    tasks: z.number().int().min(0).max(200),
    agenda: z.number().int().min(0).max(100),
    budgetItems: z.number().int().min(0).max(100),
    tickets: z.number().int().min(0).max(20),
    questions: z.number().int().min(0).max(20),
    faqs: z.number().int().min(0).max(20),
    pageAgenda: z.number().int().min(0).max(40),
  }),
});
export type EventCopyPreview = z.infer<typeof eventCopyPreviewSchema>;
export const eventCopyResultSchema = z.object({
  campaign: campaignSchema,
  replayed: z.boolean(),
});
export type EventCopyResult = z.infer<typeof eventCopyResultSchema>;

function copyDocument(document: PosterDocument, makeId: () => string) {
  const ids = new Map<string, string>();
  for (const layer of [
    ...document.layers,
    ...Object.values(document.overrides).flat(),
  ])
    if (!ids.has(layer.id)) ids.set(layer.id, makeId());
  const copyLayers = (layers: PosterDocument['layers']) =>
    layers.map((layer) => ({
      ...structuredClone(layer),
      id: ids.get(layer.id) ?? makeId(),
      ...(layer.textFieldFor
        ? { textFieldFor: layer.textFieldFor.map((id) => ids.get(id) ?? id) }
        : {}),
      ...(layer.attachment
        ? {
            attachment: {
              ...layer.attachment,
              textId:
                ids.get(layer.attachment.textId) ?? layer.attachment.textId,
            },
          }
        : {}),
    }));
  return {
    ...structuredClone(document),
    layers: copyLayers(document.layers),
    overrides: Object.fromEntries(
      Object.entries(document.overrides).map(([format, layers]) => [
        format,
        copyLayers(layers),
      ]),
    ),
  };
}

export function copyEventSetup({
  source,
  plan,
  ticketing,
  request,
  id = crypto.randomUUID(),
  updatedAt = new Date().toISOString(),
  makeId = () => crypto.randomUUID(),
}: {
  source: Campaign;
  plan: EventPlan;
  ticketing: TicketingSettings;
  request: EventCopyRequest;
  id?: string;
  updatedAt?: string;
  makeId?: () => string;
}) {
  const posters = request.includePosters
    ? canvasesFor(source).filter((canvas) => canvas.document.layers.length > 0)
    : [];
  const canvasIds = new Map(posters.map((canvas) => [canvas.id, makeId()]));
  const canvases = posters.map((canvas) => ({
    id: canvasIds.get(canvas.id) ?? makeId(),
    name: canvas.name,
    format: canvas.format,
    document: copyDocument(canvas.document, makeId),
    ...(canvas.sourceCanvasId && canvasIds.has(canvas.sourceCanvasId)
      ? { sourceCanvasId: canvasIds.get(canvas.sourceCanvasId) }
      : {}),
  }));
  const active =
    canvases.find(
      (canvas) => canvas.id === canvasIds.get(source.activeCanvasId ?? 'main'),
    ) ?? canvases[0];
  const overrides = source.organizationOverrides;
  const campaign = campaignSchema.parse({
    ...blankCampaign(request.name, source.campaignId),
    id,
    teamId: source.teamId ?? null,
    lifecycle: {
      startsAt: null,
      timeZone: source.lifecycle?.timeZone ?? ticketing.timeZone,
      settlement: 'auto',
    },
    event: { ...source.event, title: request.name, date: '', time: '' },
    ...(source.eventLocation
      ? { eventLocation: structuredClone(source.eventLocation) }
      : {}),
    ...(overrides
      ? {
          organizationOverrides: {
            ...(overrides.brandBrief !== undefined
              ? { brandBrief: overrides.brandBrief }
              : {}),
            ...(overrides.brandKit
              ? { brandKit: structuredClone(overrides.brandKit) }
              : {}),
          },
        }
      : {}),
    ...(active
      ? {
          canvases,
          activeCanvasId: active.id,
          canvasFormat: active.format,
          document: active.document,
        }
      : {}),
    updatedAt,
    revision: 1,
    archived: false,
    pinned: false,
    settled: false,
  });
  const copiedPlan = eventPlanSchema.parse({
    ...plan,
    tasks: plan.tasks.map((task) => ({
      ...task,
      id: makeId(),
      done: false,
      status: 'todo',
      due: null,
    })),
    agenda: plan.agenda.map((item) => ({ ...item, id: makeId(), done: false })),
    expenses: plan.expenses.map((item) => ({
      ...item,
      id: makeId(),
      actual: null,
      paid: false,
    })),
    reflection: '',
  });
  const ticketIds = new Map(
    ticketing.tickets.map((ticket) => [ticket.id, makeId()]),
  );
  const questionIds = new Map(
    ticketing.questions.map((question) => [question.id, makeId()]),
  );
  const copiedTicketing = ticketingSettingsSchema.parse({
    ...ticketing,
    tickets: ticketing.tickets.map((ticket) => ({
      ...ticket,
      id: ticketIds.get(ticket.id),
      opensAt: null,
      closesAt: null,
      checkInOpensAt: null,
      checkInClosesAt: null,
    })),
    questions: ticketing.questions.map((question) => ({
      ...question,
      id: questionIds.get(question.id),
      ticketIds: question.ticketIds.map((id) => ticketIds.get(id)),
      condition: question.condition
        ? {
            ...question.condition,
            questionId: questionIds.get(question.condition.questionId),
          }
        : null,
    })),
    faqs: ticketing.faqs.map((item) => ({ ...item, id: makeId() })),
    agenda: ticketing.agenda.map((item) => ({ ...item, id: makeId() })),
    opensAt: null,
    closesAt: null,
    startsAt: null,
    endsAt: null,
    timeZone: campaign.lifecycle?.timeZone ?? ticketing.timeZone,
    listing: 'unlisted',
  });
  return { campaign, plan: copiedPlan, ticketing: copiedTicketing };
}

export function eventCopyAssetIds(value: unknown): string[] {
  const ids = new Set<string>();
  const collect = (item: unknown) => {
    if (typeof item === 'string') {
      const match = /^\/api\/assets\/([a-f0-9-]{36})$/.exec(item);
      if (match) ids.add(match[1]);
    } else if (Array.isArray(item)) item.forEach(collect);
    else if (item && typeof item === 'object')
      Object.values(item).forEach(collect);
  };
  collect(value);
  return [...ids].sort();
}
