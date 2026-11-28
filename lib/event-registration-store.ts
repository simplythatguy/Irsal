import { ApiError, database, runtimeEnv } from './server';
import { requestUser } from './request-user';
import { runAsUser } from './request-user';
import { assertAssetOwner, requireReadyAssets } from './owned-assets';
import { posterImageSource } from './image-design';
import { canvasesFor } from './canvases';
import {
  eventPageDetails,
  eventRegistrationWriteSchema,
  rsvpSchema,
  rsvpManageSchema,
  type EventPageSnapshot,
  type PublicEvent,
  type RsvpReceipt,
} from './event-operations';
import {
  eventConflict,
  ownedEvent,
  readEventRegistration,
  guestWriteError,
} from './event-operations-store';
import {
  ticketingSettingsSchema,
  publicTicketingSettingsSchema,
  ticketOpen,
  validateRegistrationAnswers,
  type SavedAnswer,
} from './event-ticketing';
import { publicTicketing, readEventTicketing } from './event-ticketing-store';
import { eventSchedule } from './event-schedule';
import { publicOrganizer } from './event-discovery-store';
import { publicEventDate } from './event-dates';
import { validEventSlug } from './event-links';
import { publicEventLocationSchema } from './event-location';
import { prepareReceiptEmailStatements } from './event-communication-store';

type Row = Record<string, unknown>;
export async function hashEventValue(value: string) {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}
export async function eventPublicRateLimit(
  request: Request,
  scope: string,
  maximum = 20,
) {
  // Cloudflare owns this header. Do not trust arbitrary X-Forwarded-For values.
  const ip = request.headers.get('cf-connecting-ip') ?? 'local';
  const key = await hashEventValue('event-public:' + scope + ':' + ip);
  const now = Math.floor(Date.now() / 1000),
    window = Math.floor(now / 3600) * 3600;
  const row = await database()
    .prepare(
      'INSERT INTO auth_rate_limits(key,"window",count,expires_at) VALUES(?,?,1,?) ON CONFLICT(key) DO UPDATE SET "window"=excluded."window",count=CASE WHEN auth_rate_limits."window"=excluded."window" THEN auth_rate_limits.count+1 ELSE 1 END,expires_at=excluded.expires_at RETURNING count',
    )
    .bind(key, window, window + 3600)
    .first<{ count: number }>();
  if (!row || row.count > maximum)
    throw new ApiError('Too many attempts. Please try again later.', 429);
}

export async function saveEventRegistration(eventId: string, input: unknown) {
  const value = eventRegistrationWriteSchema.parse(input);
  const campaign = await ownedEvent(eventId, true);
  if (campaign.revision !== value.designRevision) throw eventConflict();
  const current = await readEventRegistration(eventId);
  const ticketing = await readEventTicketing(eventId);
  const schedule = eventSchedule(campaign, ticketing.settings);
  const publicSettings =
    value.state === 'open'
      ? publicTicketingSettingsSchema.parse({
          ...ticketing.settings,
          ...schedule,
          timeZone: schedule.timeZone ?? ticketing.settings.timeZone,
        })
      : ticketing.settings;
  const expectedTicketingRevision =
    value.ticketingRevision ?? ticketing.revision;
  let snapshot = current.snapshot;
  if (value.state === 'closed' && !current.snapshot)
    throw new ApiError('Publish the event page before closing registration.');
  // Closing or unpublishing never exposes new private edits or changes capacity.
  const capacity = value.state === 'open' ? value.capacity : current.capacity;
  const designRevision =
    value.state === 'open' ? value.designRevision : current.designRevision;
  if (value.state === 'open') {
    const event = campaign.event;
    if (!event.title?.trim() || !event.date?.trim() || !event.venue?.trim())
      throw new ApiError(
        'Add the event title, date and location in Event details before publishing.',
      );
    let coverAssetId: string | null = null;
    if (value.canvasId) {
      const canvas = canvasesFor(campaign).find((c) => c.id === value.canvasId);
      const source =
        canvas && posterImageSource(canvas.document, canvas.format);
      const match = source && /^\/api\/assets\/([a-f0-9-]{36})$/.exec(source);
      if (!match)
        throw new ApiError(
          'Choose a saved complete poster for the event cover.',
        );
      coverAssetId = match[1];
      await requireReadyAssets([coverAssetId]);
      const asset = await runtimeEnv().FILES.head(coverAssetId);
      if (!asset)
        throw new ApiError('The cover image could not be loaded.', 404);
      assertAssetOwner(asset);
      if (
        !['image/png', 'image/jpeg', 'image/webp'].includes(
          asset.httpMetadata?.contentType ?? '',
        )
      )
        throw new ApiError(
          'Use a PNG, JPEG or WebP poster for the public cover.',
        );
    }
    const website = event.website?.trim() ?? '';
    if (website && !/^https?:\/\//i.test(website))
      throw new ApiError(
        'The event website must start with https:// or http://.',
      );
    snapshot = {
      ...eventPageDetails(campaign),
      ...publicEventDate(schedule.startsAt, schedule.timeZone ?? 'UTC'),
      ...schedule,
      coverAssetId,
    };
  }
  try {
    const db = database();
    const row =
      value.revision === 0
        ? await db
            .prepare(
              'INSERT INTO event_registrations(event_id,owner_id,slug,state,capacity,snapshot,design_revision,ticketing) SELECT ?,?,?,?,?,?::jsonb,?,?::jsonb FROM campaigns WHERE id=? AND owner_id=? AND revision=? AND ?=0 ON CONFLICT(event_id) DO NOTHING RETURNING event_id',
            )
            .bind(
              eventId,
              requestUser().id,
              crypto.randomUUID(),
              value.state,
              capacity,
              JSON.stringify(snapshot),
              designRevision,
              JSON.stringify(publicSettings),
              eventId,
              requestUser().id,
              value.designRevision,
              expectedTicketingRevision,
            )
            .first()
        : await db
            .prepare(
              'UPDATE event_registrations SET state=?,capacity=?,snapshot=?::jsonb,design_revision=?,ticketing_revision=ticketing_revision+CASE WHEN ticketing IS DISTINCT FROM ?::jsonb THEN 1 ELSE 0 END,ticketing=?::jsonb,revision=revision+1,updated_at=now() WHERE event_id=? AND owner_id=? AND revision=? AND ticketing_revision=? AND EXISTS(SELECT 1 FROM campaigns WHERE id=? AND owner_id=? AND revision=?) RETURNING event_id',
            )
            .bind(
              value.state,
              capacity,
              JSON.stringify(snapshot),
              designRevision,
              JSON.stringify(publicSettings),
              JSON.stringify(publicSettings),
              eventId,
              requestUser().id,
              value.revision,
              expectedTicketingRevision,
              eventId,
              requestUser().id,
              value.designRevision,
            )
            .first();
    const saved = await readEventRegistration(eventId);
    const sameSnapshot =
      JSON.stringify(
        Object.entries(saved.snapshot ?? {}).sort(([a], [b]) =>
          a.localeCompare(b),
        ),
      ) ===
      JSON.stringify(
        Object.entries(snapshot ?? {}).sort(([a], [b]) => a.localeCompare(b)),
      );
    if (
      !row &&
      !(
        saved.state === value.state &&
        saved.capacity === capacity &&
        saved.designRevision === designRevision &&
        sameSnapshot &&
        (value.ticketingRevision === undefined ||
          (saved.revision === value.revision + 1 &&
            [expectedTicketingRevision, expectedTicketingRevision + 1].includes(
              ticketing.revision,
            )))
      )
    )
      throw eventConflict();
    return saved;
  } catch (error) {
    return guestWriteError(error);
  }
}

export async function publicRegistration(slug: string, open = false) {
  if (!validEventSlug(slug))
    throw new ApiError('This event page is unavailable.', 404);
  const row = await database()
    .prepare(
      "SELECT r.*,u.email AS owner_email,u.workos_id AS owner_workos FROM event_registrations r JOIN campaigns c ON c.id=r.event_id AND c.owner_id=r.owner_id JOIN studio_users u ON u.id=r.owner_id WHERE (r.slug=? OR r.event_id=(SELECT event_id FROM event_link_aliases WHERE slug=?)) AND r.state<>'draft' AND u.enabled=1 AND COALESCE((c.payload->>'archived')::boolean,false)=false",
    )
    .bind(slug, slug)
    .first<Row>();
  if (!row || !row.snapshot)
    throw new ApiError('This event page is unavailable.', 404);
  const snapshot = row.snapshot as EventPageSnapshot;
  const settings = ticketingSettingsSchema.parse(row.ticketing ?? {});
  if (
    open &&
    (row.state !== 'open' ||
      (!!snapshot.endsAt && Date.parse(snapshot.endsAt) <= Date.now()) ||
      !ticketOpen(settings) ||
      (!!settings.endsAt && Date.parse(settings.endsAt) <= Date.now()))
  )
    throw new ApiError('Registration for this event is closed.', 409);
  return row;
}
export async function readPublicEvent(
  slug: string,
  accessCode = '',
): Promise<PublicEvent> {
  const row = await publicRegistration(slug),
    snapshot = row.snapshot as EventPageSnapshot;
  const { coverAssetId, location, ...visible } = snapshot;
  const publicLocation = publicEventLocationSchema.safeParse(location);
  const settings = ticketingSettingsSchema.parse(row.ticketing ?? {});
  const organizer = await publicOrganizer(String(row.event_id));
  const holds = await database()
    .prepare(
      'SELECT COALESCE(sum(quantity),0)::integer AS n FROM event_payment_holds WHERE event_id=?',
    )
    .bind(row.event_id)
    .first<{ n: number }>();
  return {
    ...visible,
    ...(publicLocation.success ? { location: publicLocation.data } : {}),
    ...publicEventDate(settings.startsAt, settings.timeZone),
    startsAt: settings.startsAt ?? visible.startsAt,
    endsAt: settings.endsAt ?? visible.endsAt,
    timeZone: settings.startsAt ? settings.timeZone : visible.timeZone,
    slug,
    registrationSlug: String(row.slug),
    canonicalSlug:
      typeof row.public_slug === 'string' ? row.public_slug : String(row.slug),
    organizerSlug: organizer?.slug ?? null,
    organizerName: organizer?.name || null,
    open:
      row.state === 'open' &&
      (!snapshot.endsAt || Date.parse(snapshot.endsAt) > Date.now()) &&
      ticketOpen(settings) &&
      (!settings.endsAt || Date.parse(settings.endsAt) > Date.now()),
    full:
      row.capacity !== null &&
      Number(row.registered) + Number(holds?.n ?? 0) >= Number(row.capacity),
    cover: coverAssetId ? '/api/events/public/' + slug + '/cover' : null,
    ticketing: await publicTicketing(
      String(row.event_id),
      settings,
      accessCode,
    ),
  };
}
export async function readPublicEventCover(slug: string) {
  const row = await publicRegistration(slug),
    snapshot = row.snapshot as EventPageSnapshot;
  if (!snapshot.coverAssetId) throw new ApiError('Cover not found.', 404);
  // Reuse private ownership guards under the stored publisher identity. This is
  // a capability-scoped image read, never an arbitrary public asset proxy.
  return runAsUser(
    {
      id: String(row.owner_id),
      email: String(row.owner_email),
      workosId: String(row.owner_workos),
    },
    async () => {
      await requireReadyAssets([snapshot.coverAssetId!]);
      const file = await runtimeEnv().FILES.get(snapshot.coverAssetId!);
      if (!file) throw new ApiError('Cover not found.', 404);
      assertAssetOwner(file);
      if (
        !['image/png', 'image/jpeg', 'image/webp'].includes(
          file.httpMetadata?.contentType ?? '',
        )
      )
        throw new ApiError('Cover not found.', 404);
      return new Response(file.body, {
        headers: {
          'Content-Type': file.httpMetadata!.contentType!,
          'Cache-Control': 'private,no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    },
  );
}
function receipt(row: Row, registration: Row): RsvpReceipt {
  const settings = ticketingSettingsSchema.parse(registration.ticketing ?? {});
  return {
    status: row.status as RsvpReceipt['status'],
    name: String(row.name),
    partySize: Number(row.party_size),
    checkedIn: !!row.checked_in_at,
    checkedInCount: Number(row.checked_in_count ?? 0),
    revision: Number(row.revision),
    ticketName: typeof row.ticket_name === 'string' ? row.ticket_name : '',
    ticketId: typeof row.ticket_id === 'string' ? row.ticket_id : null,
    checkInCode: row.status === 'going' ? String(row.checkin_code) : null,
    answers: (row.answers ?? []) as SavedAnswer[],
    questions: settings.questions.filter(
      (q) => !q.ticketIds.length || q.ticketIds.includes(String(row.ticket_id)),
    ),
    confirmationMessage: settings.confirmationMessage,
    onlineUrl: row.status === 'going' ? settings.onlineUrl : '',
    allowEdits:
      settings.allowEdits &&
      Number(row.checked_in_count ?? 0) === 0 &&
      row.status !== 'cancelled',
  };
}
/** `also` runs inside the reservation transaction after the guest insert. */
export async function registerEventGuest(
  slug: string,
  input: unknown,
  also: ReturnType<ReturnType<typeof database>['prepare']>[] = [],
) {
  const value = rsvpSchema.parse(input);
  const registration = await publicRegistration(slug);
  const requestHash = await hashEventValue(JSON.stringify(value));
  const previous = await database()
    .prepare('SELECT * FROM event_guests WHERE event_id=? AND request_id=?')
    .bind(registration.event_id, value.requestId)
    .first<Row>();
  if (previous) {
    if (previous.request_hash !== requestHash)
      throw new ApiError(
        'This registration attempt changed. Start a new registration.',
        409,
      );
    return receipt(previous, registration);
  }
  await publicRegistration(slug, true);
  const manageHash = await hashEventValue(value.manageToken);
  const settings = ticketingSettingsSchema.parse(registration.ticketing ?? {});
  const ticket = settings.tickets.find((t) => t.id === value.ticketId);
  if (settings.tickets.length && !ticket)
    throw new ApiError('Choose an available ticket type.');
  if (value.ticketId && !ticket)
    throw new ApiError('That ticket type is no longer available.', 409);
  if (ticket) {
    if (
      ticket.hidden &&
      (!value.accessCode ||
        ticket.accessCode.toLowerCase() !== value.accessCode.toLowerCase())
    )
      throw new ApiError('Enter the access code for this ticket.', 403);
    if (!ticketOpen(ticket))
      throw new ApiError('Registration for this ticket is not open.', 409);
    if (
      value.partySize < ticket.minPerOrder ||
      value.partySize > ticket.maxPerOrder
    )
      throw new ApiError(
        `Choose between ${ticket.minPerOrder} and ${ticket.maxPerOrder} tickets.`,
      );
  }
  let answers: SavedAnswer[];
  try {
    answers = validateRegistrationAnswers(
      settings.questions,
      value.ticketId,
      value.answers ?? {},
    );
  } catch (error) {
    throw new ApiError((error as Error).message);
  }
  try {
    const guestId = crypto.randomUUID();
    const db = database();
    const insert = db
      .prepare(
        "INSERT INTO event_guests(id,event_id,owner_id,name,email,party_size,status,source,request_id,request_hash,manage_hash,ticket_id,ticket_name,answers,tracking_source,ticketing_revision,post_link) SELECT ?,r.event_id,r.owner_id,?,?,?,'going','rsvp',?,?,?,?,?,?::jsonb,?,?,(SELECT l.token FROM social_post_links l WHERE l.token=? AND l.event_id=r.event_id AND l.owner_id=r.owner_id) FROM event_registrations r WHERE r.event_id=? AND r.ticketing_revision=? AND r.state='open' AND (r.snapshot->>'endsAt' IS NULL OR (r.snapshot->>'endsAt')::timestamptz>now()) ON CONFLICT(event_id,request_id) DO UPDATE SET id=CASE WHEN event_guests.request_hash=excluded.request_hash THEN event_guests.id ELSE NULL END RETURNING *",
      )
      .bind(
        guestId,
        value.name,
        value.email,
        value.partySize,
        value.requestId,
        requestHash,
        manageHash,
        value.ticketId ?? null,
        ticket?.name ?? '',
        JSON.stringify(answers),
        value.trackingSource ?? '',
        registration.ticketing_revision,
        value.via ?? null,
        registration.event_id,
        registration.ticketing_revision,
      );
    const emailStatements = await prepareReceiptEmailStatements({
      source: 'rsvp',
      sourceId: guestId,
      eventId: String(registration.event_id),
      ownerId: String(registration.owner_id),
      email: value.email,
      manageToken: value.manageToken,
      requestId: value.requestId,
      requestHash,
      snapshot: registration.snapshot,
      slug: String(registration.slug),
    });
    const result = await db.batch([insert, ...emailStatements, ...also]);
    const row = result[0].results[0];
    if (!row)
      throw new ApiError(
        'Registration changed or closed. Refresh the event page and try again.',
        409,
      );
    if (row.request_hash !== requestHash) throw eventConflict();
    return receipt(row, registration);
  } catch (error) {
    if ((error as { code?: string }).code === '23505') {
      // The admission trigger can detect a committed duplicate before PostgreSQL
      // reaches ON CONFLICT. Recover only the exact canonical request.
      const accepted = await database()
        .prepare('SELECT * FROM event_guests WHERE event_id=? AND request_id=?')
        .bind(registration.event_id, value.requestId)
        .first<Row>();
      if (accepted?.request_hash === requestHash)
        return receipt(accepted, registration);
      throw new ApiError(
        'If you have already registered, use your saved confirmation link. Otherwise, ask the host to check your registration.',
        409,
      );
    }
    return guestWriteError(error);
  }
}
export async function manageEventRsvp(slug: string, input: unknown) {
  const { manageToken, cancel, update, revision } =
    rsvpManageSchema.parse(input);
  if (cancel && update) throw new ApiError('Choose one action at a time.');
  const registration = await publicRegistration(slug);
  const hash = await hashEventValue(manageToken);
  const current = await database()
    .prepare('SELECT * FROM event_guests WHERE event_id=? AND manage_hash=?')
    .bind(registration.event_id, hash)
    .first<Row>();
  if (!current)
    throw new ApiError(
      'This confirmation could not be found. Contact the host.',
      404,
    );
  const settings = ticketingSettingsSchema.parse(registration.ticketing ?? {});
  let row: Row | null;
  if (update) {
    if (
      !settings.allowEdits ||
      Number(current.checked_in_count ?? 0) > 0 ||
      current.status === 'cancelled'
    )
      throw new ApiError(
        'This registration can no longer be edited. Contact the host.',
        409,
      );
    let answers: SavedAnswer[];
    try {
      answers = validateRegistrationAnswers(
        settings.questions,
        typeof current.ticket_id === 'string' ? current.ticket_id : undefined,
        update.answers,
      );
    } catch (error) {
      throw new ApiError((error as Error).message);
    }
    row = await database()
      .prepare(
        "UPDATE event_guests SET name=?,answers=?::jsonb,revision=revision+1,updated_at=now() WHERE event_id=? AND manage_hash=? AND revision=? AND checked_in_count=0 AND status<>'cancelled' AND EXISTS(SELECT 1 FROM event_registrations WHERE event_id=? AND ticketing_revision=? FOR UPDATE) RETURNING *",
      )
      .bind(
        update.name,
        JSON.stringify(answers),
        registration.event_id,
        hash,
        revision ?? 0,
        registration.event_id,
        registration.ticketing_revision,
      )
      .first<Row>();
    if (!row) {
      const latest = await database()
        .prepare(
          'SELECT * FROM event_guests WHERE event_id=? AND manage_hash=?',
        )
        .bind(registration.event_id, hash)
        .first<Row>();
      if (
        latest &&
        latest.name === update.name &&
        JSON.stringify(latest.answers) === JSON.stringify(answers)
      )
        row = latest;
      else
        throw new ApiError(
          'Your registration changed. Reload your confirmation before editing.',
          409,
        );
    }
  } else
    row = cancel
      ? await database()
          .prepare(
            "UPDATE event_guests SET status='cancelled',checked_in_at=NULL,revision=revision+1,updated_at=now() WHERE event_id=? AND manage_hash=? AND checked_in_count=0 RETURNING *",
          )
          .bind(registration.event_id, hash)
          .first<Row>()
      : await database()
          .prepare(
            'SELECT * FROM event_guests WHERE event_id=? AND manage_hash=?',
          )
          .bind(registration.event_id, hash)
          .first<Row>();
  if (!row)
    throw new ApiError(
      'This confirmation could not be found or can no longer be cancelled. Contact the host.',
      404,
    );
  return receipt(row, registration);
}
