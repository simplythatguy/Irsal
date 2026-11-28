import {
  eventMoment,
  type EventSchedule,
  type HostFacts,
} from '../../lib/event-page-state.ts';
import {
  withEventTaskStatus,
  type EventPageSnapshot,
  type EventPlan,
  type EventRegistration,
} from '../../lib/event-operations.ts';

export function campaignSchedule(lifecycle?: {
  startsAt?: string | null;
  endsAt?: string;
  timeZone?: string;
}): EventSchedule {
  return {
    startsAt: lifecycle?.startsAt ?? null,
    endsAt: lifecycle?.endsAt ?? null,
    timeZone: lifecycle?.timeZone ?? null,
  };
}

/** A draft keeps its last snapshot privately; only open or closed pages are public. */
export function publishedSnapshot(
  registration: Pick<EventRegistration, 'state' | 'snapshot'> | null | undefined,
): EventPageSnapshot | null {
  return registration && registration.state !== 'draft'
    ? registration.snapshot
    : null;
}

export function hostFacts(input: {
  schedule: EventSchedule;
  settled: boolean;
  registration: Pick<
    EventRegistration,
    'state' | 'snapshot' | 'registered' | 'capacity'
  > | null;
  checkedIn: number;
  deliveries: readonly { status: string }[];
  now: number | Date;
}): HostFacts {
  const published = !!publishedSnapshot(input.registration);
  return {
    moment: eventMoment(input.schedule, input.now),
    settled: input.settled,
    published,
    going: input.registration?.registered ?? 0,
    capacity: input.registration?.capacity ?? null,
    checkedIn: input.checkedIn,
    // Live means the platform confirmed it; a post still sending, scheduled, failed or removed is not.
    postsLive: input.deliveries.filter((d) => d.status === 'published').length,
  };
}

export function completeTask(plan: EventPlan, taskId: string): EventPlan {
  return {
    ...plan,
    tasks: plan.tasks.map((task) =>
      task.id === taskId ? withEventTaskStatus(task, 'done') : task,
    ),
  };
}

/** "2 of 4 done" once a task is done; nothing before, so the row never leads with zero. */
export function planCountLabel(plan: EventPlan) {
  const done = plan.tasks.filter((task) => task.done).length;
  return done ? `${done} of ${plan.tasks.length} done` : '';
}

