import type { Campaign } from './document';
import type { EventRegistration, EventPlanRecord } from './event-operations';
import { eventPageDetails, eventTaskStatus } from './event-operations';
import type { TicketingRecord } from './event-ticketing';
import { eventSchedule } from './event-schedule';
import { publicEventDate } from './event-dates';

/** One instant saved as UTC or with its offset is the same start. */
function sameScheduleValue(key: string, a: string | null | undefined, b: string | null | undefined) {
  if ((key === 'startsAt' || key === 'endsAt') && a && b) return Date.parse(a) === Date.parse(b);
  return (a ?? null) === (b ?? null);
}

export type ReadinessCheck = {
  id: string;
  label: string;
  status: 'ready' | 'attention' | 'unverified';
  detail: string;
  destination: 'details' | 'form' | 'tickets' | 'plan' | 'communications' | null;
};
export type EventReadiness = {
  eventId: string;
  revisions: { event: number; registration: number; ticketing: number; plan: number };
  checks: ReadinessCheck[];
  publicSlug: string | null;
};

export function eventReadiness(input: {
  campaign: Campaign;
  registration: EventRegistration;
  ticketing: TicketingRecord;
  plan: EventPlanRecord;
  payments: { available: boolean; mode: 'test' | 'live' };
  emailConfigured: boolean;
}): EventReadiness {
  const { campaign, registration, ticketing, plan } = input;
  const schedule = eventSchedule(campaign, ticketing.settings);
  const missing = [
    !campaign.event.title.trim() && 'title',
    !campaign.event.date.trim() && 'date',
    !campaign.event.venue.trim() && 'venue or online location',
  ].filter(Boolean);
  const candidate = {
    ...eventPageDetails(campaign),
    ...publicEventDate(schedule.startsAt, schedule.timeZone ?? 'UTC'),
    ...schedule,
  };
  const published = registration.snapshot;
  const changed = published && (
    (['title', 'description', 'organizer', 'date', 'time', 'venue', 'website', 'startsAt', 'endsAt', 'timeZone'] as const)
      .some((key) => !sameScheduleValue(key, candidate[key], published[key])) ||
    JSON.stringify(candidate.location ?? null) !== JSON.stringify(published.location ?? null)
  );
  const remaining = plan.plan.tasks.filter((task) => eventTaskStatus(task) !== 'done').length;
  const paid = ticketing.settings.tickets.some((ticket) => ticket.price > 0);
  const checks: ReadinessCheck[] = [
    { id: 'details', label: 'Event details', status: missing.length ? 'attention' : 'ready', detail: missing.length ? `Add ${missing.join(', ')}.` : 'Required event facts are saved.', destination: 'details' },
    { id: 'schedule', label: 'Exact schedule', status: schedule.startsAt && schedule.timeZone ? 'ready' : 'attention', detail: schedule.startsAt && schedule.timeZone ? `Start saved in ${schedule.timeZone}.` : 'Set an exact start and named time zone for calendar and arrival information.', destination: 'details' },
    { id: 'page', label: 'Public page', status: registration.state === 'open' && !changed ? 'ready' : 'attention', detail: changed ? 'Private details differ from the published page. Review publication to update guests’ public information.' : registration.state === 'closed' ? 'Registration is closed.' : registration.state === 'draft' ? 'The page has not been published.' : 'Registration is open with the reviewed public details.', destination: 'form' },
    { id: 'tasks', label: 'Preparation', status: remaining ? 'attention' : plan.plan.tasks.length ? 'ready' : 'unverified', detail: remaining ? `${remaining} unfinished ${remaining === 1 ? 'task' : 'tasks'}.` : plan.plan.tasks.length ? 'Saved checklist tasks are complete.' : 'No checklist has been added.', destination: 'plan' },
    { id: 'email', label: 'Ticket email and recovery', status: 'unverified', detail: input.emailConfigured ? 'Email is configured. Provider acceptance and actual delivery still need verification.' : 'Email delivery is not configured. Guests currently need to retain their private ticket link.', destination: 'communications' },
    { id: 'admission', label: 'Guest journey and check-in', status: 'unverified', detail: 'Test registration, ticket retrieval and a real scanning device before guests arrive. Saved settings alone do not verify this journey.', destination: null },
  ];
  if (paid) checks.splice(4, 0, {
    id: 'payments', label: 'Paid tickets',
    status: !input.payments.available ? 'attention' : 'unverified',
    detail: !input.payments.available ? 'Paid checkout is unavailable. Review the organization’s payment setup.' : input.payments.mode === 'test' ? 'Test-mode checkout is configured. Test payments are not real revenue.' : 'Live checkout is configured. Verify the provider’s complete payment and refund journey.',
    destination: 'tickets',
  });
  return {
    eventId: campaign.id,
    revisions: { event: campaign.revision, registration: registration.revision, ticketing: ticketing.revision, plan: plan.revision },
    publicSlug: registration.state !== 'draft' ? registration.publicSlug ?? registration.slug : null,
    checks,
  };
}
