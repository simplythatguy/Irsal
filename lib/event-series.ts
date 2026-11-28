import { z } from 'zod';
import {
  eventCopyRequestSchema,
  eventCopyRevisionsSchema,
  copyEventSetup,
} from './event-copy';
import { resolveEventEnd } from './event-management';
import { publicEventDate } from './event-dates';
import { campaignSchema } from './validation';

const localTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
export const eventSeriesInstanceSchema = z.strictObject({
  name: z.string().trim().min(1).max(150),
  localStart: localTime,
  localEnd: localTime,
  startChoice: z.iso.datetime({ offset: true }).nullable(),
  endChoice: z.iso.datetime({ offset: true }).nullable(),
});
export const eventSeriesRequestSchema = z.strictObject({
  requestId: z.uuid(),
  title: z.string().trim().min(1).max(150),
  mode: z.enum(['dates', 'timed-entry']),
  timeZone: z
    .string()
    .min(1)
    .max(100)
    .refine((zone) => {
      if (/^[+-]/.test(zone)) return false;
      try {
        new Intl.DateTimeFormat('en', { timeZone: zone });
        return true;
      } catch {
        return false;
      }
    }, 'Choose a named time zone.'),
  includePosters: z.boolean(),
  revisions: eventCopyRevisionsSchema,
  instances: z.array(eventSeriesInstanceSchema).min(1).max(24),
});
export type EventSeriesRequest = z.infer<typeof eventSeriesRequestSchema>;
export type EventSeriesInstance = z.infer<typeof eventSeriesInstanceSchema>;
export function resolveEventSeries(input: EventSeriesRequest) {
  const request = eventSeriesRequestSchema.parse(input);
  const instances = request.instances.map((instance, index) => {
    try {
      const startsAt = resolveEventEnd(
        instance.localStart,
        request.timeZone,
        instance.startChoice ?? undefined,
      );
      const endsAt = resolveEventEnd(
        instance.localEnd,
        request.timeZone,
        instance.endChoice ?? undefined,
      );
      if (Date.parse(endsAt) <= Date.parse(startsAt))
        throw new Error('End time must follow the start.');
      return { ...instance, startsAt, endsAt };
    } catch (error) {
      throw new Error(
        `Instance ${index + 1}: ${error instanceof Error ? error.message : 'Check the schedule.'}`,
      );
    }
  });
  const ordered = [...instances].sort((a, b) =>
    a.startsAt.localeCompare(b.startsAt),
  );
  if (new Set(instances.map((row) => row.startsAt)).size !== instances.length)
    throw new Error('Each instance needs a different start time.');
  if (
    request.mode === 'timed-entry' &&
    ordered.some(
      (row, index) =>
        index > 0 &&
        Date.parse(row.startsAt) < Date.parse(ordered[index - 1].endsAt),
    )
  )
    throw new Error('Timed-entry slots must not overlap.');
  return instances;
}
export function generateSeriesSchedule(input: {
  title: string;
  firstStart: string;
  count: number;
  duration: number;
  interval: number;
}): EventSeriesInstance[] {
  if (
    !Number.isInteger(input.count) ||
    input.count < 1 ||
    input.count > 24 ||
    !Number.isInteger(input.duration) ||
    input.duration < 1 ||
    input.duration > 10080 ||
    !Number.isInteger(input.interval) ||
    input.interval < 1 ||
    input.interval > 525600
  )
    throw new Error(
      'Use 1 to 24 instances, a duration of 1 to 10,080 minutes and a positive interval.',
    );
  const base = Date.parse(input.firstStart + ':00Z');
  if (
    !Number.isFinite(base) ||
    new Date(base).toISOString().slice(0, 16) !== input.firstStart
  )
    throw new Error('Choose a valid first local date and time.');
  return Array.from({ length: input.count }, (_, index) => {
    const start = new Date(base + input.interval * index * 60000)
      .toISOString()
      .slice(0, 16);
    const end = new Date(
      base + (input.interval * index + input.duration) * 60000,
    )
      .toISOString()
      .slice(0, 16);
    return {
      name: `${input.title.slice(0, 120)} · ${index + 1}`,
      localStart: start,
      localEnd: end,
      startChoice: null,
      endChoice: null,
    };
  });
}
export function copySeriesInstance({
  source,
  instance,
  request,
  makeId,
}: {
  source: Omit<Parameters<typeof copyEventSetup>[0], 'request'>;
  instance: ReturnType<typeof resolveEventSeries>[number];
  request: EventSeriesRequest;
  makeId?: () => string;
}) {
  const copied = copyEventSetup({
    ...source,
    makeId,
    request: eventCopyRequestSchema.parse({
      requestId: request.requestId,
      name: instance.name,
      includePosters: request.includePosters,
      revisions: request.revisions,
    }),
  });
  const schedule = {
    startsAt: instance.startsAt,
    endsAt: instance.endsAt,
    timeZone: request.timeZone,
  };
  return {
    ...copied,
    campaign: campaignSchema.parse({
      ...copied.campaign,
      event: {
        ...copied.campaign.event,
        ...publicEventDate(instance.startsAt, request.timeZone),
      },
      lifecycle: { ...copied.campaign.lifecycle, ...schedule },
    }),
    ticketing: { ...copied.ticketing, ...schedule },
  };
}
export const nativeSeriesInstanceSchema = z.object({
  eventId: z.string(),
  name: z.string(),
  startsAt: z.string().nullable(),
  endsAt: z.string().nullable(),
  timeZone: z.string().nullable(),
  archived: z.boolean(),
  state: z.enum(['draft', 'open', 'closed']),
  ordinal: z.number().int(),
});
export const nativeEventSeriesSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  mode: z.enum(['dates', 'timed-entry']),
  sourceEventId: z.string(),
  instances: z.array(nativeSeriesInstanceSchema).max(24),
});
export const eventSeriesResultSchema = z.object({
  series: nativeEventSeriesSchema,
  campaigns: z.array(campaignSchema).min(1).max(24),
  replayed: z.boolean(),
});
export type EventSeriesResult = z.infer<typeof eventSeriesResultSchema>;
export type NativeEventSeries = z.infer<typeof nativeEventSeriesSchema>;
