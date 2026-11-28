import { z } from 'zod';
import { ApiError, database } from './server';
import { requestUser } from './request-user';
import { validateOwnedAssets } from './owned-assets';
import { campaignSchema } from './validation';
import { readEventCopy, readEventCopySource } from './event-copy-store';
import { eventCopyAssetIds, eventCopyRevisionsSchema } from './event-copy';
import { hashEventValue, publicRegistration } from './event-registration-store';
import {
  copySeriesInstance,
  eventSeriesRequestSchema,
  eventSeriesResultSchema,
  nativeEventSeriesSchema,
  resolveEventSeries,
  type NativeEventSeries,
  type EventSeriesResult,
} from './event-series';
import {
  publicEventSeriesSchema,
  type PublicEventSeries,
} from './event-series-public';

async function ownedSeries(seriesId: string): Promise<NativeEventSeries> {
  const row = await database()
    .prepare(`SELECT jsonb_build_object('id',s.id,'title',s.title,'mode',s.mode,'sourceEventId',s.source_event_id,
    'instances',COALESCE((SELECT jsonb_agg(jsonb_build_object('eventId',c.id,'name',c.name,'startsAt',c.payload#>>'{lifecycle,startsAt}',
    'endsAt',c.payload#>>'{lifecycle,endsAt}','timeZone',c.payload#>>'{lifecycle,timeZone}','archived',COALESCE((c.payload->>'archived')::boolean,false),
    'state',r.state,'ordinal',i.ordinal) ORDER BY i.ordinal) FROM event_series_instances i JOIN campaigns c ON c.id=i.event_id AND c.owner_id=i.owner_id
    JOIN event_registrations r ON r.event_id=c.id AND r.owner_id=c.owner_id WHERE i.series_id=s.id AND i.owner_id=s.owner_id),'[]'::jsonb)) AS series
    FROM event_series s WHERE s.id=? AND s.owner_id=?`)
    .bind(seriesId, requestUser().id)
    .first<{ series: unknown }>();
  if (!row) throw new ApiError('Event series not found.', 404);
  return nativeEventSeriesSchema.parse(row.series);
}
export async function readEventSeries(eventId: string) {
  // Ownership is checked even when this event has no linked instances.
  const preview = await readEventCopy(eventId);
  const rows = await database()
    .prepare(`SELECT DISTINCT s.id,s.created_at FROM event_series s
    LEFT JOIN event_series_instances i ON i.series_id=s.id AND i.owner_id=s.owner_id
    WHERE s.owner_id=? AND (s.source_event_id=? OR i.event_id=?) ORDER BY s.created_at DESC LIMIT 24`)
    .bind(requestUser().id, eventId, eventId)
    .all<{ id: string }>();
  const series = await Promise.all(
    rows.results.map(({ id }) => ownedSeries(id)),
  );
  return { preview, series };
}
const receiptSchema = z.object({
  series_id: z.uuid(),
  event_ids: z.array(z.string()).min(1).max(24),
  replayed: z.boolean(),
});
const databaseErrorSchema = z.object({ code: z.string(), message: z.string() });
export async function createEventSeries(
  eventId: string,
  input: unknown,
): Promise<EventSeriesResult> {
  const request = eventSeriesRequestSchema.parse(input);
  const hash = await hashEventValue(
    JSON.stringify({ sourceEventId: eventId, ...request }),
  );
  const execute = async (setups: unknown[] | null) => {
    const row = await database()
      .prepare(
        'SELECT * FROM irsal_create_event_series(?,?,?,?,?::jsonb,?,?,?,?::jsonb)',
      )
      .bind(
        requestUser().id,
        eventId,
        request.requestId,
        hash,
        JSON.stringify(request.revisions),
        request.title,
        request.mode,
        crypto.randomUUID(),
        setups ? JSON.stringify(setups) : null,
      )
      .first();
    return row ? receiptSchema.parse(row) : null;
  };
  try {
    let receipt = await execute(null);
    if (!receipt) {
      let instances: ReturnType<typeof resolveEventSeries>;
      try {
        instances = resolveEventSeries(request);
      } catch (error) {
        throw new ApiError(
          error instanceof Error
            ? error.message
            : 'Check the instance schedule.',
        );
      }
      const source = await readEventCopySource(eventId);
      if (
        eventCopyRevisionsSchema
          .keyof()
          .options.some(
            (key) => request.revisions[key] !== source.revisions[key],
          )
      )
        throw new ApiError(
          'This event setup changed. Refresh the instance review.',
          409,
        );
      const setups = [];
      for (const [index, instance] of instances.entries()) {
        const setup = copySeriesInstance({
          source: {
            source: source.campaign,
            plan: source.plan,
            ticketing: source.ticketing,
          },
          instance,
          request,
        });
        await validateOwnedAssets(setup.campaign);
        setups.push({
          ...setup,
          requestId: crypto.randomUUID(),
          requestHash: await hashEventValue(hash + ':' + index),
          slug: crypto.randomUUID(),
          assets: eventCopyAssetIds(setup.campaign),
        });
      }
      receipt = await execute(setups);
    }
    if (!receipt)
      throw new ApiError(
        'Instances could not be created. Retry the same request.',
        409,
      );
    const campaigns = [];
    for (const id of receipt.event_ids) {
      const row = await database()
        .prepare(
          "SELECT payload || jsonb_build_object('id',id,'campaignId',group_id,'teamId',team_id,'revision',revision,'updatedAt',updated_at) AS campaign FROM campaigns WHERE id=? AND owner_id=?",
        )
        .bind(id, requestUser().id)
        .first<{ campaign: unknown }>();
      if (!row)
        throw new ApiError(
          'An instance was deleted. Refresh the linked dates.',
          409,
        );
      campaigns.push(campaignSchema.parse(row.campaign));
    }
    return eventSeriesResultSchema.parse({
      series: await ownedSeries(receipt.series_id),
      campaigns,
      replayed: receipt.replayed,
    });
  } catch (error) {
    const dbError = databaseErrorSchema.safeParse(error);
    if (
      dbError.success &&
      ['P0001', 'P0002', '42501', '23503', '23505', '40P01', '40001'].includes(
        dbError.data.code,
      )
    )
      throw new ApiError(
        dbError.data.message,
        dbError.data.code === 'P0002' ? 404 : 409,
      );
    throw error;
  }
}

export async function readPublicEventSeries(
  slug: string,
): Promise<PublicEventSeries> {
  const current = await publicRegistration(slug);
  // The linked page is a capability for the current event only. Siblings must
  // independently opt into the public directory; unlisted/draft pages stay private.
  const rows = await database()
    .prepare(`WITH linked_series AS (
      SELECT s.id,s.owner_id FROM event_series s
      LEFT JOIN event_series_instances anchor ON anchor.series_id=s.id AND anchor.owner_id=s.owner_id AND anchor.event_id=?
      WHERE s.owner_id=? AND (anchor.event_id IS NOT NULL OR s.source_event_id=?)
      ORDER BY (anchor.event_id IS NOT NULL) DESC,s.created_at DESC,s.id LIMIT 1
    ) SELECT r.slug,COALESCE(r.public_slug,r.slug) AS url_slug,r.snapshot,
    r.revision,r.updated_at::text AS updated_at,(r.event_id=?) AS current
    FROM event_registrations r JOIN campaigns c ON c.id=r.event_id AND c.owner_id=r.owner_id
    JOIN campaign_groups g ON g.id=c.group_id AND g.owner_id=c.owner_id JOIN studio_users u ON u.id=c.owner_id
    WHERE u.enabled=1 AND g.archived=0 AND COALESCE((c.payload->>'archived')::boolean,false)=false
    AND r.state<>'draft' AND r.snapshot IS NOT NULL AND (r.event_id=? OR (r.ticketing->>'listing'='public' AND r.event_id IN
      (SELECT sibling.event_id FROM event_series_instances sibling JOIN linked_series s ON sibling.series_id=s.id AND sibling.owner_id=s.owner_id)))
    ORDER BY (r.event_id=?) DESC,r.snapshot->>'startsAt',r.slug LIMIT 25`)
    .bind(
      current.event_id,
      current.owner_id,
      current.event_id,
      current.event_id,
      current.event_id,
      current.event_id,
    )
    .all<{
      slug: string;
      url_slug: string;
      snapshot: unknown;
      revision: number;
      updated_at: string;
      current: boolean;
    }>();
  const snapshotSchema = z.object({
    title: z.string(),
    description: z.string(),
    venue: z.string(),
    startsAt: z.string().nullable(),
    endsAt: z.string().nullable(),
    timeZone: z.string().nullable(),
  });
  return publicEventSeriesSchema.parse({
    events: rows.results.flatMap((row) => {
      const snapshot = snapshotSchema.parse(row.snapshot);
      if (!snapshot.startsAt || !snapshot.endsAt || !snapshot.timeZone)
        return [];
      return [
        {
          slug: row.slug,
          urlSlug: row.url_slug,
          title: snapshot.title,
          description: snapshot.description,
          venue: snapshot.venue,
          startsAt: snapshot.startsAt,
          endsAt: snapshot.endsAt,
          timeZone: snapshot.timeZone,
          revision: row.revision,
          updatedAt: row.updated_at,
          current: row.current,
        },
      ];
    }),
  });
}
