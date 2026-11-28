import { api } from './client.ts';
import { canvasesFor } from './canvases.ts';
import { posterImageSource } from './image-design.ts';
import { eventLifecycleSchema } from './event-workspace.ts';
import { publicEventDate, zonedStartsAt } from './event-dates.ts';
import { eventSchedule } from './event-schedule.ts';
import {
  eventPlanSchema,
  eventPlanTemplate,
  eventPageDetails,
  eventTaskStatus,
  withEventTaskStatus,
  planProgress,
  eventBudget,
  guestCreateSchema,
  guestUpdateSchema,
  guestsCsv,
  csvCell,
  type EventPlanRecord,
  type EventGuest,
  type EventGuests,
  type EventRegistration,
} from './event-operations.ts';
import {
  ticketingSettingsSchema,
  type TicketingRecord,
} from './event-ticketing.ts';
import { copyRegistrationQuestions } from './registration-form-copy.ts';
import {
  eventCopyPreviewSchema,
  eventCopyRequestSchema,
  eventCopyResultSchema,
  type EventCopyPreview,
} from './event-copy.ts';
import { assertEventCopySourceReady } from './event-copy-client.ts';
import { eventLinkWriteSchema } from './event-links.ts';
import {
  organizerProfileSchema,
  type OrganizerRecord,
} from './event-discovery.ts';
import type { OrganizerPayments } from './organizer-payments.ts';
import type { OrderReceipt } from './event-orders.ts';
import type { FinanceReport } from './event-finance.ts';
import { formatMoney } from './event-money.ts';
import {
  eventOperationsToolSchemas,
  type EventOperationsAction,
  type EventOperationsControl,
} from './event-operations-agent-tools.ts';
import type { StudioCommand, StudioToolResult } from './studio-tools.ts';
import {
  nativeScope,
  nativeRead,
  nativeResult,
  nativeFailure,
  reviewNative,
  sameNativeValue,
  exactFields,
  saveNativeEvent,
  type NativeOptions,
  type NativePlan,
  type StudioWorkspaceContext,
} from './studio-workspace-native.ts';

export type EventOperationsAdapterContext = StudioWorkspaceContext & {
  openEventOperationsControls?: (
    control: EventOperationsControl,
    targetId?: string,
    organizationId?: string,
  ) => void;
};
type Command = Extract<
  StudioCommand,
  { tool: 'read_event_operations' | 'manage_event_operations' }
>;
type OrderList = {
  orders: {
    id: string;
    eventId: string;
    name: string;
    email: string;
    status: string;
    quantity: number;
    checkedIn: number;
    refundRequested: boolean;
    eventName: string;
    archived: boolean;
  }[];
  page: number;
  hasMore: boolean;
};
type Report = {
  events: {
    id: string;
    label: string;
    registrations: number;
    people: number;
    checked_in: number;
  }[];
  tickets: {
    label: string;
    event: string;
    status: string;
    people: number;
    checked_in: number;
  }[];
  sources: { label: string; registrations: number; people: number }[];
  daily: { date: string; registrations: number; people: number }[];
  scope: string;
  generatedAt: string;
};
type AdmissionTarget = {
  eventId: string;
  guestId: string;
  revision: number;
  code: string;
};
const admissionTargetsKey = 'event-operations-agent:admissions';
const copySourcesKey = 'event-operations-agent:copy-sources';
const copySourceKey = (eventId: string, sourceEventId: string) =>
  eventId + ':' + sourceEventId;
const clip = (value: string | undefined | null, size = 300) =>
  (value ?? '').slice(0, size);
const base = (id: string) => '/api/events/' + encodeURIComponent(id);
const orgUrl = (id: string) => '/api/organizers/' + encodeURIComponent(id);
const q = (value: unknown) => JSON.stringify(value);

export async function eventOperationsRecordId(
  operationId: string,
  label: string,
) {
  const bytes = new Uint8Array(
    await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(operationId + ':' + label),
    ),
  ).slice(0, 16);
  bytes[6] = (bytes[6] & 15) | 80;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, (value) =>
    value.toString(16).padStart(2, '0'),
  ).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
function page<T>(rows: T[], offset = 0, size = 4) {
  return {
    rows: rows.slice(offset, offset + size),
    nextOffset: rows.length > offset + size ? offset + size : null,
  };
}
function query(value: {
  scope?: string;
  mode?: string;
  from?: string;
  to?: string;
  page?: number;
  search?: string;
  refundRequests?: string;
}) {
  return new URLSearchParams(
    Object.entries(value).flatMap(([key, item]) =>
      item === undefined ? [] : [[key, String(item)]],
    ),
  ).toString();
}
function organizationId(
  context: EventOperationsAdapterContext,
  explicit?: string,
) {
  const id = explicit ?? context.getCampaign().campaignId;
  if (!id) throw Error('Choose an owned organization first.');
  return id;
}
function admissionHandle(
  context: EventOperationsAdapterContext,
  target: AdmissionTarget,
) {
  let targets =
    context.cache.peekState<Map<string, AdmissionTarget>>(admissionTargetsKey);
  if (!targets) {
    targets = new Map();
    context.cache.rememberState(admissionTargetsKey, targets);
  }
  for (const [id, current] of targets) if (q(current) === q(target)) return id;
  if (targets.size >= 1024)
    throw Error(
      'The admission read limit was reached. Reopen Studio before reading more tickets.',
    );
  const id = crypto.randomUUID();
  targets.set(id, target);
  return id;
}
function guestView(guest: EventGuest, context: EventOperationsAdapterContext) {
  return {
    id: guest.id,
    revision: guest.revision,
    name: guest.name,
    email: guest.email,
    partySize: guest.partySize,
    status: guest.status,
    notes: clip(guest.notes),
    notesClipped: guest.notes.length > 300,
    checkedInAt: guest.checkedInAt,
    checkedInCount: guest.checkedInCount,
    orderId: guest.orderId,
    ticketName: guest.ticketName,
    admissions: guest.admissions?.slice(0, 10).map((admission) => ({
      targetId: admissionHandle(context, {
        eventId: guest.eventId,
        guestId: guest.id,
        revision: guest.revision,
        code: admission.id,
      }),
      name: admission.name,
      email: admission.email,
      checkedInAt: admission.checkedInAt,
    })),
  };
}
function boundedPlan(record: EventPlanRecord, offset?: number) {
  const { plan } = record;
  const trim = <T extends { notes: string }>(row: T) => ({
    ...row,
    notes: clip(row.notes),
    notesClipped: row.notes.length > 300,
  });
  return {
    eventId: record.eventId,
    revision: record.revision,
    updatedAt: record.updatedAt,
    kind: plan.kind,
    goal: plan.goal,
    target: plan.target,
    currency: plan.currency,
    reflection: clip(plan.reflection, 1000),
    reflectionClipped: plan.reflection.length > 1000,
    progress: planProgress(plan),
    budget: eventBudget(plan),
    tasks: page(
      plan.tasks.map((task) =>
        trim({ ...task, status: eventTaskStatus(task) }),
      ),
      offset,
    ),
    agenda: page(plan.agenda.map(trim), offset),
    expenses: page(plan.expenses, offset),
  };
}
function boundedTicketing(record: TicketingRecord, offset?: number) {
  const { settings } = record;
  const {
    tickets,
    questions,
    faqs,
    agenda,
    onlineUrl: _url,
    ...preferences
  } = settings;
  return {
    eventId: record.eventId,
    revision: record.revision,
    settings: {
      ...preferences,
      confirmationMessage: clip(settings.confirmationMessage, 500),
      hasPrivateOnlineUrl: !!settings.onlineUrl,
      tickets: page(
        tickets.map(({ accessCode, ...ticket }) => ({
          ...ticket,
          description: clip(ticket.description),
          hasAccessCode: !!accessCode,
        })),
        offset,
      ),
      questions: page(questions, offset, 1),
      faqs: page(
        faqs.map((faq) => ({ ...faq, answer: clip(faq.answer) })),
        offset,
        3,
      ),
      agenda: page(
        agenda.map((item) => ({
          ...item,
          description: clip(item.description),
        })),
        offset,
        3,
      ),
    },
    counts: record.counts,
  };
}
async function read(
  command: Extract<Command, { tool: 'read_event_operations' }>,
  options: NativeOptions,
  context: EventOperationsAdapterContext,
) {
  const args = eventOperationsToolSchemas.read_event_operations.parse(
    command.args,
  );
  const fields: Record<typeof args.section, string[]> = {
    event_copy: ['targetId'],
    plan: ['offset'],
    guests: ['targetId', 'search', 'status', 'cursor', 'offset'],
    registration: [],
    ticketing: ['offset'],
    orders: ['scope', 'page', 'offset', 'search', 'refundRequests'],
    order: ['targetId', 'offset'],
    reports: ['scope', 'from', 'to', 'offset'],
    finance: ['scope', 'mode', 'from', 'to', 'page', 'offset'],
    organizer_profile: ['organizationId', 'offset'],
    payment_connection: ['organizationId'],
  };
  exactFields(args, ['section', ...fields[args.section]]);
  const url = base(command.eventId);
  const load = <T>(path: string) =>
    nativeRead<T>(path, context, options.signal);
  const {
    scope: readScope = 'event',
    mode = 'live',
    from,
    to,
    page: currentPage,
    search,
    refundRequests,
  } = args;
  let data: unknown;
  switch (args.section) {
    case 'event_copy': {
      if (!args.targetId)
        throw Error(
          'Choose an exact owned source event ID to read its copy preview.',
        );
      assertEventCopySourceReady(context.cache, args.targetId);
      const preview = eventCopyPreviewSchema.parse(
        await nativeRead<unknown>(
          base(args.targetId) + '/copy',
          context,
          options.signal,
          true,
        ),
      );
      if (preview.source.id !== args.targetId)
        throw Error('The event-copy preview changed source. Read it again.');
      nativeScope(command, options, context);
      assertEventCopySourceReady(context.cache, args.targetId);
      let sources =
        context.cache.peekState<Map<string, EventCopyPreview>>(copySourcesKey);
      if (!sources) {
        sources = new Map();
        context.cache.rememberState(copySourcesKey, sources);
      }
      const key = copySourceKey(command.eventId, args.targetId);
      if (!sources.has(key) && sources.size >= 256)
        throw Error(
          'The event-copy read limit was reached. Reopen Studio before reading more sources.',
        );
      sources.set(key, preview);
      return nativeResult(
        'completed',
        'Read exact saved setup for event copy. Unfinished editor drafts are excluded. Optional posters retain their original image wording and dates unchanged.',
        preview,
      );
    }
    case 'plan':
      data = boundedPlan(
        await load<EventPlanRecord>(url + '/plan'),
        args.offset,
      );
      break;
    case 'guests': {
      if (args.targetId) {
        data = {
          guest: guestView(
            await findGuest(
              command.eventId,
              args.targetId,
              context,
              options.signal,
            ),
            context,
          ),
        };
        break;
      }
      const params = query({ search });
      const extra = new URLSearchParams({
        ...(args.status ? { status: args.status } : {}),
        ...(args.cursor ? { cursor: args.cursor } : {}),
      });
      const guests = await load<EventGuests>(
        url + '/guests?' + [params, extra.toString()].filter(Boolean).join('&'),
      );
      const result = page(guests.guests, args.offset, 1);
      data = {
        summary: guests.summary,
        guests: result.rows.map((guest) => guestView(guest, context)),
        nextOffset: result.nextOffset,
        nextCursor: result.nextOffset === null ? guests.nextCursor : null,
      };
      break;
    }
    case 'registration': {
      const record = await load<EventRegistration>(url + '/registration');
      data = {
        ...record,
        snapshot: record.snapshot
          ? {
              ...record.snapshot,
              description: clip(record.snapshot.description, 1000),
              hasCover: !!record.snapshot.coverAssetId,
              coverAssetId: undefined,
            }
          : null,
      };
      break;
    }
    case 'ticketing':
      data = boundedTicketing(
        await load<TicketingRecord>(url + '/ticketing'),
        args.offset,
      );
      break;
    case 'orders': {
      const orders = await load<OrderList>(
        url +
          '/orders?' +
          query({
            scope: readScope,
            page: currentPage,
            search,
            refundRequests,
          }),
      );
      const result = page(orders.orders, args.offset);
      data = { ...orders, orders: result.rows, nextOffset: result.nextOffset };
      break;
    }
    case 'order': {
      if (!args.targetId) throw Error('Choose an exact owned order ID first.');
      const order = await load<OrderReceipt>(url + '/orders/' + args.targetId);
      data = {
        id: order.id,
        revision: order.revision,
        name: order.name,
        email: order.email,
        status: order.status,
        canCancel: order.canCancel,
        createdAt: order.createdAt,
        payment: order.payment
          ? {
              state: order.payment.state,
              currency: order.payment.currency,
              amount: order.payment.amount,
              refunded: order.payment.refunded,
              pendingRefund: order.payment.refundPending,
              attention: order.payment.attention,
            }
          : null,
        items: page(
          order.items.map((item) => ({
            id: item.id,
            revision: item.revision,
            ticketName: item.ticketName,
            quantity: item.quantity,
            status: item.status,
            checkedIn: item.admissions.filter((a) => a.checkedInAt).length,
          })),
          args.offset,
        ),
      };
      break;
    }
    case 'reports': {
      const report = await load<Report>(
        url + '/reports?' + query({ scope: readScope, from, to }),
      );
      data = {
        scope: report.scope,
        generatedAt: report.generatedAt,
        tickets: page(report.tickets, args.offset, 15),
        events: page(report.events, args.offset, 15),
        sources: page(report.sources, args.offset, 15),
        daily: page(report.daily, args.offset, 15),
      };
      break;
    }
    case 'finance': {
      const finance = await load<FinanceReport>(
        url +
          '/finance?' +
          query({ scope: readScope, mode, from, to, page: currentPage }),
      );
      const result = page(
        finance.rows.map((row) => ({ ...row, attention: clip(row.attention) })),
        args.offset,
      );
      data = { ...finance, rows: result.rows, nextOffset: result.nextOffset };
      break;
    }
    case 'organizer_profile': {
      const profile = await load<OrganizerRecord>(
        orgUrl(organizationId(context, args.organizationId)),
      );
      data = {
        ...profile,
        profile: {
          ...profile.profile,
          bio: clip(profile.profile.bio, 1000),
          collections: page(
            profile.profile.collections.map((collection) => ({
              ...collection,
              description: clip(collection.description),
            })),
            args.offset,
            2,
          ),
        },
        events: page(profile.events, args.offset, 8),
      };
      break;
    }
    case 'payment_connection': {
      const connection = await load<OrganizerPayments>(
        orgUrl(organizationId(context, args.organizationId)) + '/payments',
      );
      const { accountId: _account, ...safe } = connection;
      data = safe;
      break;
    }
    default: {
      const unreachable: never = args.section;
      throw Error(String(unreachable));
    }
  }
  nativeScope(command, options, context);
  return nativeResult(
    'completed',
    'Read native ' +
      args.section.replaceAll('_', ' ') +
      ' records. Reads do not verify provider acceptance.',
    data,
  );
}
function assertDraft(
  context: EventOperationsAdapterContext,
  eventId: string,
  kind: 'plan' | 'ticketing',
) {
  if (context.cache.peekState('event-' + kind + '-operation:' + eventId))
    throw Error(
      'Wait for the current native ' +
        kind +
        ' save or recovery before changing it.',
    );
  const draft = context.cache.peekState<EventPlanRecord | TicketingRecord>(
    'event-' + kind + '-draft:' + eventId,
  );
  if (draft)
    throw Error(
      'An unfinished native ' +
        kind +
        ' draft exists. Save or explicitly discard it before changing saved records from Chat.',
    );
}
class OversizedNativeReview extends Error {}
function summary(label: string, snapshot: unknown) {
  const value = label + '\n' + JSON.stringify(snapshot);
  if (value.length > 3900)
    throw new OversizedNativeReview(
      'This exact review is too large for Chat. Review the full details in the native editor; nothing was changed.',
    );
  return value;
}
function clearFields<T extends object>(fields: T, names: readonly string[]) {
  const result: Record<string, unknown> = {};
  const supplied = Object.entries(fields);
  for (const [key, value] of supplied)
    if (!key.startsWith('clear')) result[key] = value;
  for (const name of names) {
    const flag = 'clear' + name[0].toUpperCase() + name.slice(1);
    if (supplied.some(([key, value]) => key === flag && value === true)) {
      if (result[name] != null)
        throw Error('Choose setting or clearing ' + name + ', not both.');
      result[name] = null;
    }
  }
  if (!Object.keys(result).length)
    throw Error('Supply at least one changed field.');
  return result;
}
function remove<T extends { id: string }>(rows: T[], targetId: string) {
  if (!rows.some((row) => row.id === targetId))
    throw Error('That exact item is no longer in this event. Read it again.');
  return rows.filter((row) => row.id !== targetId);
}
function upsert<T extends { id: string }>(
  rows: T[],
  targetId: string | undefined,
  value: T,
) {
  if (targetId && !rows.some((row) => row.id === targetId))
    throw Error('That exact item is no longer in this event. Read it again.');
  return targetId
    ? rows.map((row) => (row.id === targetId ? value : row))
    : [...rows, value];
}
async function findGuest(
  eventId: string,
  targetId: string,
  context: EventOperationsAdapterContext,
  signal: AbortSignal,
) {
  let cursor: string | null = null;
  for (let count = 0; count < 500; count++) {
    const result: EventGuests = await nativeRead(
      base(eventId) +
        '/guests' +
        (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''),
      context,
      signal,
      true,
    );
    const guest = result.guests.find((row) => row.id === targetId);
    if (guest) return guest;
    cursor = result.nextCursor;
    if (!cursor) break;
  }
  throw Error(
    'That guest was not found in the current owned event. Read the guest list again.',
  );
}
function invalidate(context: EventOperationsAdapterContext, eventId: string) {
  context.cache.invalidatePrefix(base(eventId) + '/');
  context.cache.rememberState(
    'event-reports-version',
    (context.cache.peekState<number>('event-reports-version') ?? 0) + 1,
  );
}
async function prepare(
  command: Extract<Command, { tool: 'manage_event_operations' }>,
  options: NativeOptions,
  context: EventOperationsAdapterContext,
): Promise<NativePlan> {
  const { operation: action } =
    eventOperationsToolSchemas.manage_event_operations.parse(command.args);
  const campaign = structuredClone(nativeScope(command, options, context));
  const url = base(command.eventId);
  const load = <T>(path: string) =>
    nativeRead<T>(path, context, options.signal, true);
  const mutate = async <T>(path: string, method: string, body: unknown) => {
    const result = await api<T>(path, { method, body: JSON.stringify(body) });
    context.assertActive();
    invalidate(context, command.eventId);
    return result;
  };
  const checkRecord =
    <T>(path: string, before: T) =>
    async () =>
      sameNativeValue(before, await load<T>(path));
  const newId = (label: string) =>
    eventOperationsRecordId(command.operationId, label);

  if (action.action === 'copy_event') {
    const preview = context.cache
      .peekState<Map<string, EventCopyPreview>>(copySourcesKey)
      ?.get(copySourceKey(command.eventId, action.sourceEventId));
    if (!preview)
      throw Error(
        'Read this exact owned source with read_event_operations event_copy before copying it.',
      );
    const assertSource = () => {
      assertEventCopySourceReady(context.cache, action.sourceEventId);
      if (
        action.sourceEventId === command.eventId &&
        context.getCampaign().revision !== preview.revisions.event
      )
        throw Error(
          'The source event changed after its copy preview. Read it again.',
        );
    };
    assertSource();
    const request = eventCopyRequestSchema.parse({
      requestId: command.operationId,
      name: action.name,
      includePosters: action.includePosters,
      revisions: preview.revisions,
    });
    const copiedPosters = request.includePosters ? preview.counts.posters : 0;
    const sourceUrl = base(action.sourceEventId) + '/copy';
    const requestBody = JSON.stringify(request);
    return {
      summary: `Copy saved setup of ${q(preview.source.name)} as ${q(request.name)}. Unfinished editor drafts are excluded. ${copiedPosters ? 'Original poster images and their wording/dates remain unchanged.' : 'No posters are copied.'}`,
      check: async () => {
        assertSource();
        sameNativeValue(
          preview,
          eventCopyPreviewSchema.parse(await load<unknown>(sourceUrl)),
        );
        assertSource();
      },
      apply: async () => {
        assertSource();
        const result = eventCopyResultSchema.parse(
          await api<unknown>(sourceUrl, {
            method: 'POST',
            body: requestBody,
          }),
        );
        context.assertActive();
        context.cache.invalidate('/api/workspace');
        context.refreshWorkspace();
        const copySummary = result.replayed
          ? `Existing copy ${q(result.campaign.name)} recovered. The original request was already saved; later changes were retained.`
          : `Event ${q(result.campaign.name)} copied from saved setup. It is draft/unlisted with no guests, orders, payments, Share or conversation history. ${copiedPosters ? 'Copied posters retain their original wording and dates unchanged.' : 'No posters were copied.'}`;
        return nativeResult(
          'completed',
          `${copySummary} The current event and screen remain selected.`,
          {
            eventId: result.campaign.id,
            name: result.campaign.name,
            replayed: result.replayed,
            copiedPosters,
          },
        );
      },
    };
  }
  if (action.action === 'open_native_controls') {
    if (!context.openEventOperationsControls)
      throw Error(
        'Open the native ' +
          action.control.replaceAll('_', ' ') +
          ' controls to continue. This action is not available from Chat in this session.',
      );
    const open = context.openEventOperationsControls;
    let targetId = action.targetId;
    let targetOrganizationId: string | undefined;
    if (action.control === 'order_payment') {
      if (!targetId) throw Error('Choose an exact owned order ID.');
      await load<OrderReceipt>(url + '/orders/' + targetId);
    } else if (
      [
        'organizer_payments',
        'organizer_profile',
        'organization_delete',
      ].includes(action.control)
    ) {
      targetId = organizationId(context, targetId);
      await load(orgUrl(targetId));
    } else if (action.control === 'team_delete') {
      if (!targetId) throw Error('Choose an exact owned team ID.');
      const team = await load<{ id: string; organizationId: string }>(
        '/api/teams/' + targetId,
      );
      if (team.id !== targetId)
        throw Error('The team changed scope. Read it again.');
      targetOrganizationId = team.organizationId;
    } else if (
      [
        'event_delete',
        'plan',
        'registration',
        'ticketing',
        'guests',
        'guest_import',
      ].includes(action.control)
    ) {
      targetId ??= command.eventId;
      await load('/api/designs/' + targetId);
    } else if (targetId)
      throw Error(
        'Account controls do not accept an event or organization target.',
      );
    return {
      summary:
        'Open native human ' +
        action.control.replaceAll('_', ' ') +
        ' controls button in Chat. The user opens it explicitly. No financial, credential or destructive action is authorized by this tool.',
      apply: async () => {
        open(action.control, targetId, targetOrganizationId);
        return nativeResult(
          'completed',
          'Native controls offered in Chat. Use the button to open them. No account, payment or deletion action was performed.',
        );
      },
    };
  }
  if (action.action === 'update_schedule') {
    // The saved offset fixes the clock time this browser shows, so the Worker prints the same one.
    const zoned = (value: string | null) =>
      value && action.timeZone ? zonedStartsAt(value, action.timeZone) : value;
    const endsAt = zoned(action.endsAt);
    const lifecycle = eventLifecycleSchema.parse({
      settlement:
        campaign.lifecycle?.settlement ??
        (campaign.settled ? 'settled' : 'auto'),
      startsAt: zoned(action.startsAt),
      ...(endsAt ? { endsAt } : {}),
      ...(action.timeZone ? { timeZone: action.timeZone } : {}),
    });
    const next = {
      ...campaign,
      lifecycle,
      event:
        lifecycle.startsAt && lifecycle.timeZone
          ? {
              ...campaign.event,
              ...publicEventDate(lifecycle.startsAt, lifecycle.timeZone),
            }
          : campaign.event,
    };
    return {
      summary: summary(
        'Save private event schedule. Existing public details stay at their reviewed snapshot.',
        action,
      ),
      apply: async () => {
        const saved = await saveNativeEvent(context, campaign, () => next);
        return nativeResult(
          'completed',
          'Private event schedule saved. Review the event page to publish it.',
          { revision: saved.revision },
        );
      },
    };
  }
  if (isPlanAction(action)) {
    assertDraft(context, command.eventId, 'plan');
    const record = await load<EventPlanRecord>(url + '/plan');
    const assertTaskDrafts = () => {
      const affected =
        action.action === 'delete_task'
          ? [action.targetId]
          : action.action === 'apply_plan_template' && action.mode === 'replace'
            ? record.plan.tasks.map((task) => task.id)
            : [];
      if (
        affected.some((id) =>
          context.cache.peekState(
            'event-task-editor:' + command.eventId + ':' + id,
          ),
        )
      )
        throw Error(
          'An affected task has an unfinished native editor draft. Save or explicitly discard it before deleting or replacing this work.',
        );
    };
    assertTaskDrafts();
    const plan = structuredClone(record.plan);
    if (action.action === 'update_plan')
      Object.assign(plan, clearFields(action.fields, ['target']));
    else if (action.action === 'add_plan_items') {
      for (const [index, fields] of action.tasks.entries()) {
        plan.tasks.push(eventPlanSchema.shape.tasks.element.parse({
          id: await newId('task:' + index),
          phase: 'prepare', due: null, owner: '', notes: '',
          ...clearFields(fields, ['due']),
          done: fields.status === 'done',
        }));
      }
      for (const [index, fields] of action.agenda.entries()) {
        plan.agenda.push(eventPlanSchema.shape.agenda.element.parse({
          id: await newId('agenda:' + index),
          dayOffset: 0, owner: '', notes: '', done: false,
          ...fields,
        }));
      }
      for (const [index, fields] of action.expenses.entries()) {
        plan.expenses.push(eventPlanSchema.shape.expenses.element.parse({
          id: await newId('expense:' + index),
          actual: null, paid: false,
          ...clearFields(fields, ['actual']),
          estimated: fields.quantity * fields.unitCost,
        }));
      }
    }
    else if (action.action === 'choose_next_task') {
      if (
        action.targetId &&
        !plan.tasks.some(
          (task) =>
            task.id === action.targetId && eventTaskStatus(task) !== 'done',
        )
      )
        throw Error('Choose an unfinished task from this plan.');
      return {
        summary: 'Choose the next task override: ' + q(action.targetId),
        check: checkRecord(url + '/plan', record),
        apply: async () => {
          context.cache.rememberState(
            'event-next-task:' + command.eventId,
            action.targetId,
          );
          return nativeResult(
            'completed',
            'Next task preference saved for this authenticated session.',
          );
        },
      };
    } else if (action.action === 'apply_plan_template') {
      const ids = await Promise.all(
        Array.from({ length: 20 }, (_, index) => newId('template:' + index)),
      );
      let index = 0;
      const template = eventPlanTemplate(action.kind, () => ids[index++]);
      plan.kind = action.kind;
      if (action.mode === 'replace') {
        plan.tasks = template.tasks;
        plan.agenda = template.agenda;
        plan.expenses = template.expenses;
      } else plan.tasks.push(...template.tasks);
    } else if (action.action === 'upsert_task') {
      const before = action.targetId
        ? plan.tasks.find((row) => row.id === action.targetId)
        : undefined;
      if (action.targetId && !before)
        throw Error('Read the exact existing task first.');
      const fields = clearFields(action.fields, ['due']);
      let row = {
        id: await newId('task'),
        title: '',
        phase: 'prepare' as const,
        due: null,
        owner: '',
        notes: '',
        done: false,
        status: 'todo' as const,
        ...before,
        ...fields,
      };
      if (action.fields.status)
        row = withEventTaskStatus(row, action.fields.status);
      plan.tasks = upsert(
        plan.tasks,
        action.targetId,
        eventPlanSchema.shape.tasks.element.parse(row),
      );
    } else if (action.action === 'delete_task')
      plan.tasks = remove(plan.tasks, action.targetId);
    else if (action.action === 'move_task') {
      const task = plan.tasks.find((row) => row.id === action.targetId);
      if (!task) throw Error('Task changed. Read the Plan again.');
      if ((action.placement === 'before') !== !!action.beforeId)
        throw Error('Use beforeId only with placement before.');
      if (action.beforeId === action.targetId)
        throw Error('A task cannot move before itself.');
      const rest = plan.tasks.filter((row) => row.id !== action.targetId);
      const index =
        action.placement === 'top'
          ? 0
          : action.placement === 'bottom'
            ? rest.length
            : rest.findIndex((row) => row.id === action.beforeId);
      if (index < 0) throw Error('Task changed. Read the Plan again.');
      rest.splice(index, 0, task);
      plan.tasks = rest;
    }
    else if (action.action === 'upsert_agenda') {
      const before = action.targetId
        ? plan.agenda.find((row) => row.id === action.targetId)
        : undefined;
      const row = {
        id: await newId('agenda'),
        title: '',
        time: '09:00',
        duration: 30,
        dayOffset: 0,
        owner: '',
        notes: '',
        done: false,
        ...before,
        ...clearFields(action.fields, []),
      };
      if (
        !before &&
        (action.fields.time === undefined ||
          action.fields.duration === undefined)
      )
        throw Error('A new agenda item needs its exact time and duration.');
      plan.agenda = upsert(plan.agenda, action.targetId, row);
    } else if (action.action === 'delete_agenda')
      plan.agenda = remove(plan.agenda, action.targetId);
    else if (action.action === 'upsert_expense') {
      const before = action.targetId
        ? plan.expenses.find((row) => row.id === action.targetId)
        : undefined;
      if (!before && action.fields.estimated === undefined)
        throw Error('A new cost needs its estimated integer amount.');
      const row = {
        id: await newId('expense'),
        title: '',
        estimated: 0,
        actual: null,
        paid: false,
        ...before,
        ...clearFields(action.fields, ['actual']),
      };
      plan.expenses = upsert(plan.expenses, action.targetId, row);
    } else if (action.action === 'delete_expense')
      plan.expenses = remove(plan.expenses, action.targetId);
    const parsed = eventPlanSchema.parse(plan);
    const removedExpense =
      action.action === 'delete_expense'
        ? record.plan.expenses.find((expense) => expense.id === action.targetId)
        : undefined;
    const destructiveReview =
      action.action === 'delete_task'
        ? {
            removedTask: record.plan.tasks.find(
              (task) => task.id === action.targetId,
            ),
            remainingTasks: parsed.tasks.length,
          }
        : action.action === 'delete_agenda'
          ? {
              removedAgenda: record.plan.agenda.find(
                (item) => item.id === action.targetId,
              ),
              remainingAgendaItems: parsed.agenda.length,
            }
          : action.action === 'delete_expense'
            ? {
                currency: record.plan.currency,
                removedCost: removedExpense,
                remainingCosts: parsed.expenses.length,
                removedCostLabel: removedExpense
                  ? {
                      estimated: formatMoney(
                        removedExpense.estimated,
                        record.plan.currency,
                      ),
                      actual:
                        removedExpense.actual === null
                          ? null
                          : formatMoney(
                              removedExpense.actual,
                              record.plan.currency,
                            ),
                    }
                  : null,
              }
            : action.action === 'apply_plan_template' &&
                action.mode === 'replace'
              ? {
                  removed: {
                    tasks: record.plan.tasks,
                    agenda: record.plan.agenda,
                    expenses: record.plan.expenses,
                  },
                  replacement: {
                    tasks: parsed.tasks,
                    agenda: parsed.agenda,
                    expenses: parsed.expenses,
                  },
                  retained: {
                    goal: record.plan.goal,
                    target: record.plan.target,
                    currency: record.plan.currency,
                    reflection: record.plan.reflection,
                  },
                }
              : action.action === 'add_plan_items'
                ? { action: action.action, tasksAdded: action.tasks.length,
                    agendaAdded: action.agenda.length, costsAdded: action.expenses.length }
                : action;
    const count = (n: number, one: string, many: string) =>
      `${n} ${n === 1 ? one : many} remain${n === 1 ? 's' : ''}.`;
    const reviewLabel =
      action.action === 'delete_task'
        ? `Delete the task ${q(
            record.plan.tasks.find((task) => task.id === action.targetId)
              ?.title,
          )} from the checklist. ${count(parsed.tasks.length, 'task', 'tasks')}`
        : action.action === 'delete_agenda'
          ? `Delete ${q(
              record.plan.agenda.find((item) => item.id === action.targetId)
                ?.title,
            )} from the run of show. ${count(parsed.agenda.length, 'item', 'items')}`
          : action.action === 'delete_expense'
            ? `Delete the budget item ${q(removedExpense?.title)}. ${count(parsed.expenses.length, 'item', 'items')}`
            : 'Save this exact private Plan change at revision ' +
              record.revision +
              '.';
    return {
      summary: summary(reviewLabel, {
        event: campaign.name,
        ...destructiveReview,
      }),
      check: async () => {
        assertDraft(context, command.eventId, 'plan');
        assertTaskDrafts();
        await checkRecord(url + '/plan', record)();
      },
      apply: async () => {
        assertDraft(context, command.eventId, 'plan');
        assertTaskDrafts();
        const saved = await mutate<EventPlanRecord>(url + '/plan', 'PUT', {
          revision: record.revision,
          plan: parsed,
        });
        context.cache.remember(url + '/plan', saved);
        return nativeResult('completed', action.action === 'add_plan_items'
          ? `Added ${action.tasks.length} tasks, ${action.agenda.length} run-of-show items and ${action.expenses.length} budget items. Estimated budget: ${formatMoney(eventBudget(saved.plan).estimated, saved.plan.currency)}.`
          : 'Native Plan change saved.', {
          revision: saved.revision,
          ...(action.action === 'add_plan_items' ? {
            tasksAdded: action.tasks.length,
            agendaAdded: action.agenda.length,
            costsAdded: action.expenses.length,
            currency: saved.plan.currency,
            estimatedTotal: eventBudget(saved.plan).estimated,
            formattedEstimatedTotal: formatMoney(eventBudget(saved.plan).estimated, saved.plan.currency),
          } : {}),
        });
      },
    };
  }
  if (
    action.action === 'upsert_guest' ||
    action.action === 'delete_guest' ||
    action.action === 'check_in_guest' ||
    action.action === 'import_guests'
  ) {
    if (action.action === 'import_guests') {
      const guests = await Promise.all(
        action.guests.map(async (fields, index) =>
          guestCreateSchema.parse({
            id: await newId('guest:' + index),
            email: '',
            partySize: 1,
            status: 'going',
            notes: '',
            ...fields,
          }),
        ),
      );
      return {
        summary: summary(
          'Import this exact private guest batch atomically. No email is sent.',
          guests,
        ),
        apply: async () => {
          const saved = await mutate<{ imported: number }>(
            url + '/guests/import',
            'POST',
            { guests },
          );
          return nativeResult('completed', 'Guest import saved.', saved);
        },
      };
    }
    const guest = action.targetId
      ? await findGuest(
          command.eventId,
          action.targetId,
          context,
          options.signal,
        )
      : undefined;
    const assertGuestDraft = () => {
      if (
        guest &&
        context.cache.peekState(
          'event-guest-editor:' + command.eventId + ':' + guest.id,
        )
      )
        throw Error(
          'An unfinished native guest draft exists. Save or explicitly discard it before changing this guest from Chat.',
        );
    };
    assertGuestDraft();
    const check = guest
      ? async () => {
          assertGuestDraft();
          sameNativeValue(
            guest,
            await findGuest(command.eventId, guest.id, context, options.signal),
          );
        }
      : undefined;
    if (action.action === 'delete_guest') {
      if (!guest || guest.orderId)
        throw Error(
          'Order tickets cannot be deleted as individual guests. Use native Orders.',
        );
      return {
        summary: summary(
          'Permanently delete this private guest and release its places. No email is sent.',
          guestView(guest, context),
        ),
        check,
        apply: async () => {
          await mutate(url + '/guests/' + guest.id, 'DELETE', {
            revision: guest.revision,
          });
          return nativeResult('completed', 'Private guest deleted.');
        },
      };
    }
    if (action.action === 'check_in_guest') {
      if (!guest || guest.status !== 'going')
        throw Error('Choose a confirmed guest from the current event.');
      const target = action.admissionId
        ? context.cache
            .peekState<Map<string, AdmissionTarget>>(admissionTargetsKey)
            ?.get(action.admissionId)
        : undefined;
      if (
        action.admissionId &&
        (!target ||
          target.eventId !== command.eventId ||
          target.guestId !== guest.id ||
          target.revision !== guest.revision)
      )
        throw Error(
          'This admission choice changed. Read the guest and review it again.',
        );
      const code = target?.code ?? guest.checkInCode;
      if (!code)
        throw Error(
          'This guest has no native admission code. Use the native Check-in controls.',
        );
      return {
        summary: `${action.undo ? 'Undo admission for' : 'Admit'} ${q(guest.name)}${target ? ' for this one selected ticket' : ' and the whole party (' + guest.partySize + ' people)'}.`,
        check,
        apply: async () => {
          const saved = await mutate<EventGuest>(url + '/check-in', 'POST', {
            code,
            revision: guest.revision,
            checkIn: !action.undo,
            undo: action.undo,
          });
          return nativeResult(
            'completed',
            action.undo ? 'Admission undone.' : 'Admission saved.',
            guestView(saved, context),
          );
        },
      };
    }
    const fields = clearFields(action.fields, []);
    const payload = guest
      ? guestUpdateSchema.parse({
          ...guest,
          ...fields,
          checkedIn: !!guest.checkedInAt,
          revision: guest.revision,
        })
      : guestCreateSchema.parse({
          id: await newId('guest'),
          name: '',
          email: '',
          partySize: 1,
          status: 'going',
          notes: '',
          ...fields,
        });
    if (
      guest?.orderId &&
      action.fields.status !== undefined &&
      action.fields.status !== guest.status
    )
      throw Error(
        'Change ticket status from Orders to keep the whole order together. Paid orders require native payment controls.',
      );
    return {
      summary: summary('Save exact private guest fields. No email is sent.', {
        target: guest?.name ?? 'New guest',
        fields: action.fields,
      }),
      check,
      apply: async () => {
        const saved = await mutate<EventGuest>(
          url + '/guests' + (guest ? '/' + guest.id : ''),
          guest ? 'PUT' : 'POST',
          payload,
        );
        return nativeResult(
          'completed',
          'Private guest saved.',
          guestView(saved, context),
        );
      },
    };
  }
  if (action.action === 'update_registration') {
    const assertRegistrationDraft = () => {
      assertDraft(context, command.eventId, 'ticketing');
      if (
        context.cache.peekState('event-registration-editor:' + command.eventId)
      )
        throw Error(
          'Save or discard the native publication draft before requesting another public review.',
        );
    };
    assertRegistrationDraft();
    const record = await load<EventRegistration>(url + '/registration');
    const ticketing = await load<TicketingRecord>(url + '/ticketing');
    if (action.clearCapacity && action.capacity != null)
      throw Error('Choose setting or clearing capacity, not both.');
    if (action.clearCover && action.canvasId != null)
      throw Error('Choose setting or clearing the cover, not both.');
    const capacity = action.clearCapacity
      ? null
      : action.capacity !== undefined
        ? action.capacity
        : record.capacity;
    const cover = record.snapshot?.coverAssetId;
    const previousCanvas = cover
      ? (canvasesFor(campaign).find(
          (canvas) =>
            posterImageSource(canvas.document, canvas.format) ===
            '/api/assets/' + cover,
        )?.id ?? null)
      : null;
    if (
      action.state === 'open' &&
      cover &&
      !previousCanvas &&
      action.canvasId === undefined &&
      !action.clearCover
    )
      throw Error(
        'The reviewed cover no longer matches a current poster. Choose an explicit saved replacement or explicitly clear the cover; nothing was changed.',
      );
    const canvasId = action.clearCover
      ? null
      : action.canvasId !== undefined
        ? action.canvasId
        : previousCanvas;
    if (
      canvasId &&
      !canvasesFor(campaign).some((canvas) => canvas.id === canvasId)
    )
      throw Error('Choose a saved poster from this exact event.');
    const payload = {
      revision: record.revision,
      designRevision: campaign.revision,
      ticketingRevision: ticketing.revision,
      state: action.state,
      capacity,
      canvasId,
    };
    const publicReview =
      action.state === 'open'
        ? {
            event: eventPageDetails(campaign),
            schedule: eventSchedule(campaign, ticketing.settings),
            coverCanvasId: canvasId,
            capacity,
            settings: ticketing.settings,
          }
        : {
            retainedPublicSnapshot: record.snapshot,
            capacity: record.capacity,
          };
    return {
      summary: summary(
        'Change public registration to ' +
          action.state +
          '. Closing/unpublishing exposes no private edits.',
        publicReview,
      ),
      check: async () => {
        assertRegistrationDraft();
        await checkRecord(url + '/registration', record)();
        await checkRecord(url + '/ticketing', ticketing)();
      },
      apply: async () => {
        assertRegistrationDraft();
        const saved = await mutate<EventRegistration>(
          url + '/registration',
          'PUT',
          payload,
        );
        context.cache.remember(url + '/registration', saved);
        return nativeResult('completed', 'Reviewed registration state saved.', {
          state: saved.state,
          revision: saved.revision,
          slug: saved.publicSlug ?? saved.slug,
        });
      },
    };
  }
  if (action.action === 'update_event_link') {
    const record = await load<EventRegistration>(url + '/link');
    const payload = eventLinkWriteSchema.parse({
      revision: record.revision,
      slug: action.slug,
    });
    return {
      summary: summary(
        'Change the public event path. Original and previous invitation links keep working.',
        payload,
      ),
      check: checkRecord(url + '/link', record),
      apply: async () => {
        const saved = await mutate<EventRegistration>(
          url + '/link',
          'PUT',
          payload,
        );
        return nativeResult('completed', 'Event link saved.', {
          slug: saved.publicSlug ?? saved.slug,
          revision: saved.revision,
        });
      },
    };
  }
  if (isTicketingAction(action))
    return prepareTicketing(action, command, options, context);
  if (action.action === 'change_order_status') {
    const path = url + '/orders/' + action.targetId;
    const order = await load<OrderReceipt>(path);
    if (order.payment)
      throw Error(
        'Paid orders require the native payment controls. Chat cannot authorize refunds or release payment holds.',
      );
    const tickets = order.items.reduce(
      (total, item) => total + item.quantity,
      0,
    );
    return {
      summary: `Change the whole free order for ${q(order.name)} (${order.id}), revision ${order.revision}, to ${action.status}. ${tickets} tickets change together. ${action.status === 'going' ? 'Every ticket must have room or none are promoted.' : 'All reserved places are released.'} No email is sent.`,
      check: checkRecord(path, order),
      apply: async () => {
        const saved = await mutate<OrderReceipt>(path, 'PUT', {
          revision: order.revision,
          status: action.status,
        });
        return nativeResult('completed', 'Whole free order status saved.', {
          id: saved.id,
          revision: saved.revision,
          status: saved.status,
        });
      },
    };
  }
  if (
    action.action === 'update_organizer_profile' ||
    action.action === 'upsert_collection' ||
    action.action === 'delete_collection'
  ) {
    const organization = organizationId(context, action.organizationId);
    const assertOrganizerDraft = () => {
      if (context.cache.peekState('organizer-write:' + organization))
        throw Error(
          'Wait for the native organizer profile save before changing it from Chat.',
        );
      if (context.cache.peekState('organizer-draft:' + organization))
        throw Error(
          'An unfinished native organizer profile draft exists. Save or explicitly discard it before changing this profile from Chat.',
        );
    };
    assertOrganizerDraft();
    const path = orgUrl(organization);
    const record = await load<OrganizerRecord>(path);
    const profile = structuredClone(record.profile);
    if (action.action === 'update_organizer_profile')
      Object.assign(profile, clearFields(action.fields, []));
    else if (action.action === 'delete_collection')
      profile.collections = remove(profile.collections, action.targetId);
    else {
      const before = action.targetId
        ? profile.collections.find((row) => row.id === action.targetId)
        : undefined;
      const row = {
        id: await newId('collection'),
        name: '',
        description: '',
        eventSlugs: [],
        ...before,
        ...clearFields(action.fields, []),
      };
      profile.collections = upsert(profile.collections, action.targetId, row);
    }
    const parsed = organizerProfileSchema.parse(profile);
    if (
      parsed.collections.some((collection) =>
        collection.eventSlugs.some(
          (slug) => !record.events.some((event) => event.slug === slug),
        ),
      )
    )
      throw Error(
        'Collections may include only this organization’s currently listed events.',
      );
    return {
      summary: summary(
        'Save this exact reviewed organizer profile. Published profiles change publicly; hidden profiles stay private.',
        {
          profile: parsed,
          ...(action.action === 'delete_collection'
            ? {
                removedCollection: record.profile.collections.find(
                  (collection) => collection.id === action.targetId,
                ),
              }
            : {}),
          listedEvents: record.events.filter((event) =>
            parsed.collections.some((collection) =>
              collection.eventSlugs.includes(event.slug),
            ),
          ),
        },
      ),
      check: async () => {
        assertOrganizerDraft();
        await checkRecord(path, record)();
      },
      apply: async () => {
        assertOrganizerDraft();
        const saved = await api<OrganizerRecord>(path, {
          method: 'PUT',
          body: JSON.stringify({ revision: record.revision, profile: parsed }),
        });
        context.assertActive();
        context.cache.invalidatePrefix('/api/organizers');
        context.cache.remember(path, saved);
        return nativeResult('completed', 'Reviewed organizer profile saved.', {
          organizationId: saved.organizationId,
          revision: saved.revision,
          published: saved.profile.published,
        });
      },
    };
  }
  if (action.action === 'export')
    return prepareExport(action, command, options, context);
  const unreachable: never = action;
  throw Error('Unavailable event operation: ' + String(unreachable));
}

type PlanAction = Extract<
  EventOperationsAction,
  {
    action:
      | 'update_plan'
      | 'add_plan_items'
      | 'apply_plan_template'
      | 'upsert_task'
      | 'delete_task'
      | 'move_task'
      | 'choose_next_task'
      | 'upsert_agenda'
      | 'delete_agenda'
      | 'upsert_expense'
      | 'delete_expense';
  }
>;
function isPlanAction(value: EventOperationsAction): value is PlanAction {
  return [
    'update_plan',
    'add_plan_items',
    'apply_plan_template',
    'upsert_task',
    'delete_task',
    'move_task',
    'choose_next_task',
    'upsert_agenda',
    'delete_agenda',
    'upsert_expense',
    'delete_expense',
  ].includes(value.action);
}
type TicketingAction = Extract<
  EventOperationsAction,
  {
    action:
      | 'upsert_ticket'
      | 'delete_ticket'
      | 'upsert_question'
      | 'delete_question'
      | 'reorder_questions'
      | 'upsert_faq'
      | 'delete_faq'
      | 'upsert_public_agenda'
      | 'delete_public_agenda'
      | 'update_ticketing'
      | 'copy_registration_form';
  }
>;
function isTicketingAction(
  value: EventOperationsAction,
): value is TicketingAction {
  return [
    'upsert_ticket',
    'delete_ticket',
    'upsert_question',
    'delete_question',
    'reorder_questions',
    'upsert_faq',
    'delete_faq',
    'upsert_public_agenda',
    'delete_public_agenda',
    'update_ticketing',
    'copy_registration_form',
  ].includes(value.action);
}
async function prepareTicketing(
  action: TicketingAction,
  command: Command,
  options: NativeOptions,
  context: EventOperationsAdapterContext,
): Promise<NativePlan> {
  assertDraft(context, command.eventId, 'ticketing');
  const url = base(command.eventId) + '/ticketing';
  const record = await nativeRead<TicketingRecord>(
    url,
    context,
    options.signal,
    true,
  );
  const settings = structuredClone(record.settings);
  const id = await eventOperationsRecordId(command.operationId, action.action);
  let source: TicketingRecord | undefined;
  if (action.action === 'update_ticketing')
    Object.assign(
      settings,
      clearFields(action.fields, ['opensAt', 'closesAt', 'waitlistLimit']),
    );
  else if (action.action === 'upsert_ticket') {
    const before = action.targetId
      ? settings.tickets.find((row) => row.id === action.targetId)
      : undefined;
    if (!before && action.fields.price === undefined)
      throw Error(
        'A new ticket needs its explicit integer price (zero for a free ticket).',
      );
    const row = {
      id,
      name: '',
      description: '',
      price: 0,
      capacity: null,
      minPerOrder: 1,
      maxPerOrder: 10,
      opensAt: null,
      closesAt: null,
      hidden: false,
      accessCode: '',
      checkInOpensAt: null,
      checkInClosesAt: null,
      ...before,
      ...clearFields(action.fields, [
        'capacity',
        'opensAt',
        'closesAt',
        'checkInOpensAt',
        'checkInClosesAt',
      ]),
    };
    settings.tickets = upsert(settings.tickets, action.targetId, row);
  } else if (action.action === 'delete_ticket') {
    settings.tickets = remove(settings.tickets, action.targetId);
    if (
      settings.questions.some((question) =>
        question.ticketIds.includes(action.targetId),
      )
    )
      throw Error(
        'Move or remove ticket-specific questions explicitly before deleting this ticket.',
      );
  } else if (action.action === 'upsert_question') {
    const before = action.targetId
      ? settings.questions.find((row) => row.id === action.targetId)
      : undefined;
    const row = {
      id,
      label: '',
      type: 'text' as const,
      required: false,
      options: [],
      ticketIds: [],
      condition: null,
      ...before,
      ...clearFields(action.fields, ['condition']),
    };
    settings.questions = upsert(settings.questions, action.targetId, row);
  } else if (action.action === 'delete_question') {
    if (
      settings.questions.some(
        (row) => row.condition?.questionId === action.targetId,
      )
    )
      throw Error(
        'Clear dependent question conditions explicitly before deleting their parent.',
      );
    settings.questions = remove(settings.questions, action.targetId);
  } else if (action.action === 'reorder_questions') {
    if (
      new Set(action.targetIds).size !== settings.questions.length ||
      action.targetIds.length !== settings.questions.length ||
      action.targetIds.some(
        (target) => !settings.questions.some((row) => row.id === target),
      )
    )
      throw Error(
        'Supply every current question ID exactly once in its requested order.',
      );
    const byId = new Map(settings.questions.map((row) => [row.id, row]));
    settings.questions = action.targetIds.map((target) => {
      const row = byId.get(target);
      if (!row) throw Error('Question changed.');
      return row;
    });
  } else if (action.action === 'upsert_faq') {
    const before = action.targetId
      ? settings.faqs.find((row) => row.id === action.targetId)
      : undefined;
    settings.faqs = upsert(settings.faqs, action.targetId, {
      id,
      question: '',
      answer: '',
      ...before,
      ...clearFields(action.fields, []),
    });
  } else if (action.action === 'delete_faq')
    settings.faqs = remove(settings.faqs, action.targetId);
  else if (action.action === 'upsert_public_agenda') {
    const before = action.targetId
      ? settings.agenda.find((row) => row.id === action.targetId)
      : undefined;
    settings.agenda = upsert(settings.agenda, action.targetId, {
      id,
      time: '',
      title: '',
      description: '',
      ...before,
      ...clearFields(action.fields, []),
    });
  } else if (action.action === 'delete_public_agenda')
    settings.agenda = remove(settings.agenda, action.targetId);
  else if (action.action === 'copy_registration_form') {
    if (action.sourceEventId === command.eventId)
      throw Error('Choose a different owned source event.');
    source = await nativeRead<TicketingRecord>(
      base(action.sourceEventId) + '/ticketing',
      context,
      options.signal,
      true,
    );
    const mapping = Object.fromEntries(
      action.ticketMapping.map((entry) => [
        entry.sourceTicketId,
        entry.targetTicketId,
      ]),
    );
    if (
      new Set(action.ticketMapping.map((entry) => entry.sourceTicketId))
        .size !== action.ticketMapping.length
    )
      throw Error('Supply each ticket mapping once.');
    const questions = copyRegistrationQuestions(
      source.settings,
      settings,
      mapping,
      action.mode,
    );
    const copied = questions.slice(
      action.mode === 'append' ? settings.questions.length : 0,
    );
    const ids = new Map(
      await Promise.all(
        copied.map(
          async (row, index) =>
            [
              row.id,
              await eventOperationsRecordId(
                command.operationId,
                'copied-question:' + index,
              ),
            ] as const,
        ),
      ),
    );
    settings.questions = questions.map((row) =>
      ids.has(row.id)
        ? {
            ...row,
            id: ids.get(row.id)!,
            condition: row.condition
              ? {
                  ...row.condition,
                  questionId: ids.get(row.condition.questionId)!,
                }
              : null,
          }
        : row,
    );
  }
  const parsed = ticketingSettingsSchema.parse(settings);
  const removedItem =
    action.action === 'delete_ticket'
      ? record.settings.tickets.find((ticket) => ticket.id === action.targetId)
      : action.action === 'delete_question'
        ? record.settings.questions.find(
            (question) => question.id === action.targetId,
          )
        : action.action === 'delete_faq'
          ? record.settings.faqs.find((faq) => faq.id === action.targetId)
          : action.action === 'delete_public_agenda'
            ? record.settings.agenda.find((item) => item.id === action.targetId)
            : undefined;
  return {
    summary: summary(
      'Save these exact reviewed ticket/form/page settings at revision ' +
        record.revision +
        '. Existing purchased price snapshots and admissions stay protected.',
      { settings: parsed, ...(removedItem ? { removedItem } : {}) },
    ),
    check: async () => {
      assertDraft(context, command.eventId, 'ticketing');
      sameNativeValue(
        record,
        await nativeRead<TicketingRecord>(url, context, options.signal, true),
      );
      if (source && action.action === 'copy_registration_form')
        sameNativeValue(
          source,
          await nativeRead<TicketingRecord>(
            base(action.sourceEventId) + '/ticketing',
            context,
            options.signal,
            true,
          ),
        );
    },
    apply: async () => {
      assertDraft(context, command.eventId, 'ticketing');
      const saved = await api<TicketingRecord>(url, {
        method: 'PUT',
        body: JSON.stringify({ revision: record.revision, settings: parsed }),
      });
      context.assertActive();
      invalidate(context, command.eventId);
      context.cache.remember(url, saved);
      return nativeResult(
        'completed',
        'Reviewed registration settings saved.',
        { revision: saved.revision },
      );
    },
  };
}
async function prepareExport(
  action: Extract<EventOperationsAction, { action: 'export' }>,
  command: Command,
  options: NativeOptions,
  context: EventOperationsAdapterContext,
): Promise<NativePlan> {
  const url = base(command.eventId);
  return {
    summary:
      'Export saved ' +
      action.section +
      ' to a local browser file. File saving is not verified.',
    apply: async () => {
      const csv = (rows: (string | number | boolean | null | undefined)[][]) =>
        '\uFEFF' +
        rows
          .map((row) =>
            row
              .map((cell) => csvCell(cell == null ? '' : String(cell)))
              .join(','),
          )
          .join('\r\n');
      let content: string;
      let type = 'text/csv;charset=utf-8';
      let name = 'event-' + action.section + '.csv';
      if (action.section === 'guests') {
        const rows: EventGuest[] = [];
        let cursor: string | null = null;
        do {
          const read: EventGuests = await nativeRead(
            url +
              '/guests' +
              (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''),
            context,
            options.signal,
            true,
          );
          rows.push(...read.guests);
          cursor = read.nextCursor;
          if (rows.length > 100000)
            throw Error(
              'The guest list changed during export. Narrow the export in the native editor.',
            );
        } while (cursor);
        content = guestsCsv(rows);
      } else if (action.section === 'finance') {
        const response = await fetch(
          url +
            '/finance?' +
            query({
              scope: action.scope ?? 'event',
              mode: action.mode ?? 'live',
              from: action.from,
              to: action.to,
            }) +
            '&format=csv',
          { signal: options.signal },
        );
        if (!response.ok) {
          const error: unknown = await response.json().catch(() => null);
          throw Error(
            error && typeof error === 'object' && 'error' in error
              ? String(error.error)
              : 'The finance report could not be exported.',
          );
        }
        content = await response.text();
        name = 'ticket-payments.csv';
      } else if (action.section === 'reports') {
        const report = await nativeRead<Report>(
          url +
            '/reports?' +
            query({
              scope: action.scope ?? 'event',
              from: action.from,
              to: action.to,
            }),
          context,
          options.signal,
          true,
        );
        content = csv([
          ['Event', 'Registrations', 'People', 'Checked in'],
          ...report.events.map((row) => [
            row.label,
            row.registrations,
            row.people,
            row.checked_in,
          ]),
          [],
          ['Date', 'Registrations', 'People'],
          ...report.daily.map((row) => [
            row.date,
            row.registrations,
            row.people,
          ]),
          [],
          ['Source', 'Registrations', 'People'],
          ...report.sources.map((row) => [
            row.label,
            row.registrations,
            row.people,
          ]),
        ]);
      } else {
        const record = await nativeRead<EventPlanRecord>(
          url + '/plan',
          context,
          options.signal,
          true,
        );
        if (action.section === 'plan') {
          content = JSON.stringify(record.plan, null, 2);
          type = 'application/json';
          name = 'event-plan.json';
        } else
          content = csv([
            [
              'Day',
              'Time',
              'Title',
              'Duration (minutes)',
              'Owner',
              'Notes',
              'Done',
            ],
            ...record.plan.agenda.map((row) => [
              (row.dayOffset ?? 0) + 1,
              row.time,
              row.title,
              row.duration,
              row.owner,
              row.notes,
              row.done,
            ]),
          ]);
      }
      nativeScope(command, options, context);
      const { download } = await import('./export.ts');
      nativeScope(command, options, context);
      download(new Blob([content], { type }), name);
      return nativeResult(
        'completed',
        'Browser download started. File saving by the browser is not verified.',
      );
    },
  };
}

export async function executeEventOperationsCommand(
  command: StudioCommand,
  options: NativeOptions,
  context: EventOperationsAdapterContext,
): Promise<StudioToolResult> {
  try {
    if (
      command.tool !== 'read_event_operations' &&
      command.tool !== 'manage_event_operations'
    )
      return nativeResult(
        'unavailable',
        'This adapter handles event operations only.',
      );
    nativeScope(command, options, context, false);
    if (command.tool === 'read_event_operations')
      return await read(command, options, context);
    return await reviewNative(command, options, context, () =>
      prepare(command, options, context),
    );
  } catch (cause) {
    if (
      cause instanceof OversizedNativeReview &&
      command.tool === 'manage_event_operations'
    ) {
      const action = eventOperationsToolSchemas.manage_event_operations.parse(
        command.args,
      ).operation;
      const control: EventOperationsControl =
        action.action === 'update_registration'
          ? 'registration'
          : isTicketingAction(action)
            ? 'ticketing'
            : action.action === 'update_organizer_profile' ||
                action.action === 'upsert_collection' ||
                action.action === 'delete_collection'
              ? 'organizer_profile'
              : isPlanAction(action)
                ? 'plan'
                : action.action === 'import_guests'
                  ? 'guest_import'
                  : 'guests';
      if (context.openEventOperationsControls) {
        context.assertActive();
        context.openEventOperationsControls(
          control,
          'organizationId' in action
            ? (action.organizationId ?? organizationId(context))
            : command.eventId,
        );
        return nativeResult(
          'unavailable',
          'This exact review is too large for Chat. Use the native controls button offered here to review the full details. Nothing was changed.',
        );
      }
    }
    return nativeFailure(cause, options);
  }
}
