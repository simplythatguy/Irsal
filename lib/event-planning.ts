import {
  eventTaskStatus,
  type EventAgendaItem,
  type EventTask,
} from './event-operations.ts';

export function nextEventTask(
  tasks: EventTask[],
  today: string,
  preferredId?: string | null,
) {
  const preferred = tasks.find(
    (task) => task.id === preferredId && eventTaskStatus(task) !== 'done',
  );
  if (preferred) return { task: preferred, reason: 'Chosen by you' };
  const soon = new Date(Date.parse(today + 'T12:00:00Z') + 3 * 86400000)
    .toISOString()
    .slice(0, 10);
  const rank = (task: EventTask) =>
    task.due && task.due < today
      ? 0
      : task.due === today
        ? 1
        : task.due && task.due <= soon
          ? 2
          : task.status === 'in_progress'
            ? 3
            : task.due
              ? 4
              : 5;
  let task: EventTask | undefined;
  let bestRank = Infinity;
  for (const candidate of tasks) {
    if (eventTaskStatus(candidate) === 'done') continue;
    const candidateRank = rank(candidate);
    if (
      !task ||
      candidateRank < bestRank ||
      (candidateRank === bestRank &&
        (candidate.due ?? '9999').localeCompare(task.due ?? '9999') < 0)
    ) {
      task = candidate;
      bestRank = candidateRank;
    }
  }
  if (!task) return null;
  return {
    task,
    reason:
      task.due && task.due < today
        ? 'Overdue'
        : task.due === today
          ? 'Due today'
          : task.due && task.due <= soon
            ? 'Due within 3 days'
            : task.status === 'in_progress'
              ? 'In progress'
              : task.due
                ? 'Next due date'
                : 'First unfinished task',
  };
}

export function agendaStart(item: EventAgendaItem) {
  const [hour, minute] = item.time.split(':').map(Number);
  return (item.dayOffset ?? 0) * 1440 + hour * 60 + minute;
}
export const chronologicalAgenda = (items: EventAgendaItem[]) =>
  [...items].sort((a, b) => agendaStart(a) - agendaStart(b));
export function agendaTimeLabel(minutes: number) {
  const day = Math.floor(minutes / 1440) + 1;
  return `Day ${day} · ${String(Math.floor((minutes % 1440) / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}
export function agendaOverlaps(items: EventAgendaItem[]) {
  const intervals = items
    .map((item) => {
      const start = agendaStart(item);
      return { id: item.id, start, end: start + item.duration };
    })
    .sort((a, b) => a.start - b.start);
  const overlaps = new Set<string>();
  let longest: (typeof intervals)[number] | undefined;
  for (const interval of intervals) {
    if (longest && interval.start < longest.end) {
      overlaps.add(longest.id);
      overlaps.add(interval.id);
    }
    if (!longest || interval.end > longest.end) longest = interval;
  }
  return new Set(
    items.filter((item) => overlaps.has(item.id)).map((item) => item.id),
  );
}
