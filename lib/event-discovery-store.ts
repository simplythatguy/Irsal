import { ApiError, database } from './server';
import { requestUser } from './request-user';
import { eventConflict, guestWriteError } from './event-operations-store';
import {
  discoveryQuerySchema,
  organizerProfileSchema,
  organizerWriteSchema,
  type OrganizerRecord,
  type PublicOrganizer,
  type EventDirectory,
  type EventListing,
} from './event-discovery';
import type { EventPageSnapshot } from './event-operations';
import { publicEventDate } from './event-dates';
import { decodeKeysetCursor, encodeKeysetCursor } from './keyset-cursor';
type Row = Record<string, unknown>;
const visible = `r.state<>'draft' AND r.snapshot IS NOT NULL AND r.ticketing->>'listing'='public' AND u.enabled=1 AND g.archived=0 AND COALESCE((c.payload->>'archived')::boolean,false)=false`;
const joins =
  ' FROM event_registrations r JOIN campaigns c ON c.id=r.event_id AND c.owner_id=r.owner_id JOIN campaign_groups g ON g.id=c.group_id AND g.owner_id=c.owner_id JOIN studio_users u ON u.id=r.owner_id LEFT JOIN organizer_profiles p ON p.organization_id=g.id AND p.owner_id=g.owner_id';
const columns = `r.slug,COALESCE(r.public_slug,r.slug) AS url_slug,r.state,r.capacity,r.registered,r.snapshot,r.ticketing->>'category' AS category,r.ticketing->'tags' AS tags,r.ticketing->>'startsAt' AS starts_at,r.ticketing->>'endsAt' AS ends_at,r.ticketing->>'timeZone' AS time_zone,CASE WHEN p.payload->>'published'='true' THEN p.slug ELSE NULL END AS organizer_slug`;
const priceFrom = `CASE WHEN jsonb_array_length(COALESCE(r.ticketing->'tickets','[]'::jsonb))=0 THEN 0 ELSE (SELECT min(COALESCE((t->>'price')::integer,0)) FROM jsonb_array_elements(r.ticketing->'tickets') t WHERE COALESCE((t->>'hidden')::boolean,false)=false) END`;
const priceTo = `CASE WHEN jsonb_array_length(COALESCE(r.ticketing->'tickets','[]'::jsonb))=0 THEN 0 ELSE (SELECT max(COALESCE((t->>'price')::integer,0)) FROM jsonb_array_elements(r.ticketing->'tickets') t WHERE COALESCE((t->>'hidden')::boolean,false)=false) END`;
const paymentColumns = `,${priceFrom} AS price_from,${priceTo} AS price_to,COALESCE(r.ticketing->>'currency','cad') AS currency,(SELECT COALESCE(sum(quantity),0) FROM event_payment_holds WHERE event_id=r.event_id)::integer AS held`;
const starts =
  "COALESCE((r.ticketing->>'startsAt')::timestamptz,(r.snapshot->>'startsAt')::timestamptz)";
const pattern = (value: string) => '%' + value.replace(/[\\%_]/g, '\\$&') + '%';
function listing(row: Row): EventListing {
  const snapshot = row.snapshot as EventPageSnapshot;
  return {
    priceFrom: row.price_from === null ? null : Number(row.price_from ?? 0),
    priceTo: row.price_to === null ? null : Number(row.price_to ?? 0),
    currency: typeof row.currency === 'string' ? row.currency : 'cad',
    slug: String(row.slug),
    urlSlug: typeof row.url_slug === 'string' ? row.url_slug : String(row.slug),
    title: snapshot.title,
    description: snapshot.description,
    date: snapshot.date,
    time: snapshot.time,
    venue: snapshot.venue,
    organizer: snapshot.organizer,
    startsAt:
      typeof row.starts_at === 'string' ? row.starts_at : snapshot.startsAt,
    endsAt: typeof row.ends_at === 'string' ? row.ends_at : snapshot.endsAt,
    timeZone:
      typeof row.starts_at === 'string'
        ? typeof row.time_zone === 'string'
          ? row.time_zone
          : 'UTC'
        : snapshot.timeZone,
    cover: snapshot.coverAssetId
      ? '/api/events/public/' + row.slug + '/cover'
      : null,
    organizerSlug:
      typeof row.organizer_slug === 'string' ? row.organizer_slug : null,
    category: typeof row.category === 'string' ? row.category : '',
    tags: Array.isArray(row.tags)
      ? row.tags.filter((x): x is string => typeof x === 'string')
      : [],
    full:
      row.capacity !== null &&
      Number(row.registered) + Number(row.held ?? 0) >= Number(row.capacity),
    open: row.state === 'open',
    ...publicEventDate(
      typeof row.starts_at === 'string' ? row.starts_at : snapshot.startsAt,
      typeof row.time_zone === 'string' ? row.time_zone : snapshot.timeZone,
    ),
  };
}
export async function readEventDirectory(
  input: unknown,
): Promise<EventDirectory> {
  const query = discoveryQuerySchema.parse(input);
  // Indexed expressions from migration 0023 share this partial predicate.
  const sort = 'irsal_discovery_sort(r.ticketing,r.snapshot)';
  const where = [
    "r.state<>'draft' AND r.snapshot IS NOT NULL AND r.ticketing->>'listing'='public'",
    'irsal_discovery_end(r.ticketing,r.snapshot)>now()',
  ];
  const args: unknown[] = [];
  if (query.saved === 'none') return { events: [], nextPage: null };
  if (query.saved) {
    const ids = query.saved.split(',');
    where.push('r.slug IN (' + ids.map(() => '?').join(',') + ')');
    args.push(...ids);
  }
  const q = query.q.replace(/\p{Cc}/gu, '');
  if (q) {
    where.push('irsal_discovery_search(r.snapshot,r.ticketing) LIKE lower(?)');
    args.push(pattern(q));
  }
  if (query.location) {
    where.push("lower(COALESCE(r.snapshot->>'venue','')) LIKE lower(?)");
    args.push(pattern(query.location));
  }
  if (query.category) {
    where.push("r.ticketing->>'category'=?");
    args.push(query.category);
  }
  if (query.price === 'free') where.push(`(${priceFrom})=0`);
  if (query.price === 'paid') where.push(`(${priceTo})>0`);
  // Date filters are event-local calendar days, independent of the searcher's device.
  // The UTC bounds cover every offset and let the ordered index seek past other days.
  const localDay = `(${starts} AT TIME ZONE COALESCE(NULLIF(r.ticketing->>'timeZone',''),'UTC'))::date`;
  if (query.from) {
    where.push(
      localDay + '>=?::date',
      sort + ">=((?::date-1)::timestamp AT TIME ZONE 'UTC')",
    );
    args.push(query.from, query.from);
  }
  if (query.to) {
    where.push(
      localDay + '<=?::date',
      sort + "<((?::date+2)::timestamp AT TIME ZONE 'UTC')",
    );
    args.push(query.to, query.to);
  }
  const after = query.after
    ? decodeKeysetCursor(query.after, 'Invalid event page.')
    : null;
  if (after) {
    where.push(`(${sort},r.slug)>(?::timestamptz,?)`);
    args.push(after.at, after.id);
  }
  // The fenced subquery reads only events that have not ended, through the
  // live index, and orders them before joining. Joins then stop after one
  // page. An index on start time would instead step over every ended
  // listing, and those accumulate indefinitely.
  const result = await database()
    .prepare(
      'SELECT ' +
        columns +
        paymentColumns +
        ',r.sort_at::text AS sort_key' +
        joins.replace(
          ' FROM event_registrations r ',
          ` FROM (SELECT r.*,${sort} AS sort_at FROM event_registrations r WHERE ` +
            where.join(' AND ') +
            ' ORDER BY sort_at,r.slug OFFSET 0) r ',
        ) +
        ' WHERE ' +
        visible +
        ' ORDER BY r.sort_at,r.slug LIMIT 25 OFFSET ?',
    )
    .bind(...args, after ? 0 : (query.page - 1) * 24)
    .all<Row>();
  const more = result.results.length > 24 && query.page < 1000;
  return {
    events: result.results.slice(0, 24).map(listing),
    nextPage: more ? query.page + 1 : null,
    nextCursor: more
      ? encodeKeysetCursor(result.results[23].sort_key, result.results[23].slug)
      : null,
  };
}
async function ownedOrganization(id: string, active = false) {
  const row = await database()
    .prepare(
      'SELECT name,archived FROM campaign_groups WHERE id=? AND owner_id=?',
    )
    .bind(id, requestUser().id)
    .first<Row>();
  if (!row) throw new ApiError('Organization not found.', 404);
  if (active && row.archived)
    throw new ApiError(
      'Restore this organization before editing its public profile.',
      409,
    );
  return row;
}
export async function readOrganizerProfile(
  id: string,
): Promise<OrganizerRecord> {
  const organization = await ownedOrganization(id);
  const row = await database()
    .prepare(
      'SELECT slug,revision,payload FROM organizer_profiles WHERE organization_id=? AND owner_id=?',
    )
    .bind(id, requestUser().id)
    .first<Row>();
  const events = await database()
    .prepare(
      "SELECT r.slug,r.snapshot->>'title' AS title FROM event_registrations r JOIN campaigns c ON c.id=r.event_id AND c.owner_id=r.owner_id WHERE c.group_id=? AND c.owner_id=? AND r.state<>'draft' AND r.ticketing->>'listing'='public' AND COALESCE((c.payload->>'archived')::boolean,false)=false ORDER BY r.updated_at DESC LIMIT 500",
    )
    .bind(id, requestUser().id)
    .all<{ slug: string; title: string }>();
  return {
    organizationId: id,
    slug: row ? String(row.slug) : null,
    revision: Number(row?.revision ?? 0),
    profile: organizerProfileSchema.parse(
      row?.payload ?? { name: organization.name },
    ),
    events: events.results,
  };
}
export async function saveOrganizerProfile(id: string, input: unknown) {
  const value = organizerWriteSchema.parse(input);
  await ownedOrganization(id, true);
  const current = await readOrganizerProfile(id);
  const allowed = new Set(current.events.map((e) => e.slug));
  if (
    value.profile.collections.some((c) =>
      c.eventSlugs.some((slug) => !allowed.has(slug)),
    )
  )
    throw new ApiError(
      'Collections can include only this organization’s currently listed events. Refresh the event choices.',
      409,
    );
  const db = database();
  try {
    const row =
      value.revision === 0
        ? await db
            .prepare(
              'INSERT INTO organizer_profiles(organization_id,owner_id,slug,payload) VALUES(?,?,?,?::jsonb) ON CONFLICT(organization_id) DO NOTHING RETURNING slug',
            )
            .bind(
              id,
              requestUser().id,
              crypto.randomUUID(),
              JSON.stringify(value.profile),
            )
            .first()
        : await db
            .prepare(
              'UPDATE organizer_profiles SET payload=?::jsonb,revision=revision+1,updated_at=now() WHERE organization_id=? AND owner_id=? AND revision=? RETURNING slug',
            )
            .bind(
              JSON.stringify(value.profile),
              id,
              requestUser().id,
              value.revision,
            )
            .first();
    const saved = await readOrganizerProfile(id);
    if (!row && JSON.stringify(saved.profile) !== JSON.stringify(value.profile))
      throw eventConflict();
    return saved;
  } catch (error) {
    return guestWriteError(error);
  }
}
export async function readPublicOrganizer(
  slug: string,
): Promise<PublicOrganizer> {
  if (!/^[a-f0-9-]{36}$/.test(slug))
    throw new ApiError('Organizer page unavailable.', 404);
  const row = await database()
    .prepare(
      "SELECT p.organization_id,p.owner_id,p.payload FROM organizer_profiles p JOIN campaign_groups g ON g.id=p.organization_id AND g.owner_id=p.owner_id JOIN studio_users u ON u.id=p.owner_id WHERE p.slug=? AND p.payload->>'published'='true' AND g.archived=0 AND u.enabled=1",
    )
    .bind(slug)
    .first<Row>();
  if (!row) throw new ApiError('Organizer page unavailable.', 404);
  const profile = organizerProfileSchema.parse(row.payload);
  const rows = await database()
    .prepare(
      'SELECT ' +
        columns +
        paymentColumns +
        joins +
        ' WHERE ' +
        visible +
        ' AND c.group_id=? AND c.owner_id=? ORDER BY ' +
        starts +
        ' DESC NULLS LAST,r.slug LIMIT 500',
    )
    .bind(row.organization_id, row.owner_id)
    .all<Row>();
  const events = rows.results.map(listing);
  const allowed = new Set(events.map((e) => e.slug));
  return {
    slug,
    name: profile.name,
    bio: profile.bio,
    website: profile.website,
    city: profile.city,
    collections: profile.collections.map((c) => ({
      ...c,
      eventSlugs: c.eventSlugs.filter((id) => allowed.has(id)),
    })),
    events,
  };
}
/** The event's published organizer page, whose name guests may see as the host. */
export async function publicOrganizer(
  eventId: string,
): Promise<{ slug: string; name: string } | null> {
  const row = await database()
    .prepare(
      "SELECT p.slug, p.payload->>'name' AS name FROM campaigns c JOIN campaign_groups g ON g.id=c.group_id AND g.owner_id=c.owner_id JOIN organizer_profiles p ON p.organization_id=g.id AND p.owner_id=g.owner_id WHERE c.id=? AND g.archived=0 AND p.payload->>'published'='true'",
    )
    .bind(eventId)
    .first<{ slug: string; name: string | null }>();
  return row ? { slug: row.slug, name: row.name ?? '' } : null;
}
