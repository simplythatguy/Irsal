'use client';
/* eslint-disable jsx-a11y/no-noninteractive-element-interactions -- Native drag/drop supplements the keyboard-accessible task menus. */
/* eslint-disable jsx-a11y/no-noninteractive-tabindex -- The named horizontal board needs a focus target for keyboard scrolling. */

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { motionEase, motionMs } from '@/lib/motion';
import {
  CalendarDays,
  Circle,
  CircleCheck,
  CircleDot,
  MoreHorizontal,
  Pencil,
  UserRound,
} from 'lucide-react';
import {
  EVENT_PHASE_LABELS,
  EVENT_TASK_STATUSES,
  EVENT_TASK_STATUS_LABELS,
  eventTaskStatus,
  type EventTask,
  type EventTaskStatus,
} from '@/lib/event-operations';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { ClimbingCount, DrawnTick } from './climbing-count';

type Props = {
  tasks: EventTask[];
  phase: 'all' | EventTask['phase'];
  disabled: boolean;
  onEdit: (task: EventTask) => void;
  onMove: (task: EventTask, status: EventTaskStatus) => Promise<boolean>;
};
const taskDate = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

function StatusIcon({ status }: { status: EventTaskStatus }) {
  const Icon =
    status === 'done'
      ? CircleCheck
      : status === 'in_progress'
        ? CircleDot
        : Circle;
  return <Icon size={16} aria-hidden="true" />;
}

export function EventTaskBoard({
  tasks,
  phase,
  disabled,
  onEdit,
  onMove,
}: Props) {
  const id = useId();
  const board = useRef<HTMLElement>(null);
  const focusTask = useRef<string | null>(null);
  const mounted = useRef(true);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<EventTaskStatus | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [finished, setFinished] = useState<string | null>(null);
  const visibleTasks = tasks.filter(
    (task) => phase === 'all' || task.phase === phase,
  );
  const draggedTask = visibleTasks.find((task) => task.id === dragging);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (disabled || !focusTask.current) return;
    const button = board.current?.querySelector<HTMLButtonElement>(
      `[data-task-id="${focusTask.current}"] .event-task-card-title`,
    );
    if (button) {
      button.focus({ preventScroll: true });
      button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      // The card is still drawn in its old column while it glides, so the narrow board follows
      // it to the column it lands in rather than waiting where it started.
      const scroller = board.current;
      const column = button.closest<HTMLElement>('.event-task-column');
      if (scroller && column && scroller.scrollWidth > scroller.clientWidth + 1) {
        const inset = parseFloat(getComputedStyle(scroller).scrollPaddingInlineStart) || 0;
        const left =
          scroller.scrollLeft +
          column.getBoundingClientRect().left -
          scroller.getBoundingClientRect().left -
          inset;
        if (Math.abs(left - scroller.scrollLeft) > 1)
          scroller.scrollTo({ left, behavior: motionMs('--ds-dur-4') ? 'smooth' : 'auto' });
      }
      focusTask.current = null;
    }
  }, [tasks, disabled]);

  // The board fills the screen down to the space kept for the composer, so the page itself does
  // not scroll and each column scrolls its own cards. A board that would start too low for 320px
  // takes that height instead, and the page scrolls it up first.
  useLayoutEffect(() => {
    const node = board.current;
    const scroller = node?.closest<HTMLElement>('.zen-page-scroll');
    if (!node || !scroller) return;
    const fit = () => {
      const view = scroller.getBoundingClientRect();
      const top = node.getBoundingClientRect().top - view.top + scroller.scrollTop;
      // Whatever the page keeps under the board: the paddings down to the scroller's own, which
      // leaves the composer its room, and anything that follows the board.
      let below = 0;
      for (let level: Element | null = node; level; level = level.parentElement) {
        const style = getComputedStyle(level);
        if (level !== node) below += parseFloat(style.paddingBottom) + parseFloat(style.borderBottomWidth);
        if (level === scroller) break;
        for (let next = level.nextElementSibling; next; next = next.nextElementSibling)
          below += next.getBoundingClientRect().height;
      }
      const room = scroller.clientHeight - below;
      const height = Math.round(Math.max(room - top, Math.min(320, room - 24))) + 'px';
      if (node.style.getPropertyValue('--event-board-height') !== height)
        node.style.setProperty('--event-board-height', height);
    };
    fit();
    // The window and whatever sits above the board decide its top; the board's own height never
    // feeds back into them.
    const observer = new ResizeObserver(fit);
    observer.observe(scroller);
    for (let level: Element | null = node; level && level !== scroller; level = level.parentElement)
      for (let above = level.previousElementSibling; above; above = above.previousElementSibling)
        observer.observe(above);
    // Observed again on every render, so a banner that appears above the board is measured too.
    return () => observer.disconnect();
  });

  // Cards glide from where they were to where they land (FLIP, transform only): a moved card
  // crosses to its new column and the cards around it close or open the gap.
  const cardPlaces = useRef(new Map<string, { left: number; top: number }>());
  useLayoutEffect(() => {
    const cards = board.current?.querySelectorAll<HTMLElement>('[data-task-id]') ?? [];
    const duration = motionMs('--ds-dur-4');
    const next = new Map<string, { left: number; top: number }>();
    for (const card of cards) {
      const id = card.dataset.taskId ?? '';
      const rect = card.getBoundingClientRect();
      // A glide in flight offsets the card; its place in the layout is the rect without it.
      const offset = new DOMMatrixReadOnly(getComputedStyle(card).transform);
      const place = { left: rect.left - offset.m41, top: rect.top - offset.m42 };
      next.set(id, place);
      const before = cardPlaces.current.get(id);
      if (!before || !duration) continue;
      if (Math.abs(before.left - place.left) < 1 && Math.abs(before.top - place.top) < 1) continue;
      // Start from where the card is drawn now, so a second move mid-glide continues smoothly.
      const dx = before.left - place.left + offset.m41;
      const dy = before.top - place.top + offset.m42;
      for (const running of card.getAnimations()) if (running.id === 'task-glide') running.cancel();
      card.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], {
        id: 'task-glide',
        duration,
        easing: motionEase('--ds-ease'),
      });
    }
    cardPlaces.current = next;
  });

  async function move(task: EventTask, status: EventTaskStatus) {
    if (disabled || eventTaskStatus(task) === status) return;
    focusTask.current = task.id;
    setAnnouncement(
      `Moving ${task.title} to ${EVENT_TASK_STATUS_LABELS[status]}.`,
    );
    const saved = await onMove(task, status);
    if (saved && status === 'done' && mounted.current) setFinished(task.id);
    if (mounted.current)
      setAnnouncement(
        saved
          ? `${task.title} moved to ${EVENT_TASK_STATUS_LABELS[status]}.`
          : `The move for ${task.title} is not saved. Use Retry save to try again.`,
      );
  }

  return (
    <>
      <output className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </output>
      <section
        ref={board}
        className="event-task-board"
        aria-label="Checklist board"
        tabIndex={0}
      >
        {EVENT_TASK_STATUSES.map((status) => {
          const column = visibleTasks.filter(
            (task) => eventTaskStatus(task) === status,
          );
          const canDrop =
            !disabled && draggedTask && eventTaskStatus(draggedTask) !== status;
          return (
            <section
              key={status}
              className="event-task-column"
              aria-labelledby={`${id}-${status}`}
              data-status={status}
              data-drag-over={over === status || undefined}
              onDragOver={(event) => {
                if (!canDrop) return;
                event.preventDefault();
                event.stopPropagation();
                event.dataTransfer.dropEffect = 'move';
                setOver(status);
              }}
              onDragLeave={(event) => {
                if (
                  !event.currentTarget.contains(
                    event.relatedTarget as Node | null,
                  )
                )
                  setOver(null);
              }}
              onDrop={(event) => {
                if (!canDrop) return;
                event.preventDefault();
                event.stopPropagation();
                setDragging(null);
                setOver(null);
                void move(draggedTask, status);
              }}
            >
              <header className="event-task-column-header">
                <h3 id={`${id}-${status}`}>
                  <StatusIcon status={status} />
                  {EVENT_TASK_STATUS_LABELS[status]}
                  {column.length > 0 && (
                    <span className="event-task-count">
                      <ClimbingCount id={`${id}-${status}`} value={column.length} />
                      <span className="sr-only"> tasks</span>
                    </span>
                  )}
                </h3>
              </header>
              <ul
                className="event-task-cards"
                aria-label={`${EVENT_TASK_STATUS_LABELS[status]} tasks`}
              >
                {column.map((task) => (
                  <li
                    key={task.id}
                    data-task-id={task.id}
                    data-dragging={dragging === task.id || undefined}
                    className="event-task-card"
                    draggable={!disabled}
                    onDragStart={(event) => {
                      if (
                        disabled ||
                        (event.target as HTMLElement).closest(
                          '[data-slot="dropdown-menu-trigger"]',
                        )
                      ) {
                        event.preventDefault();
                        return;
                      }
                      event.stopPropagation();
                      event.dataTransfer.effectAllowed = 'move';
                      event.dataTransfer.setData('text/plain', task.id);
                      setDragging(task.id);
                    }}
                    onDragEnd={() => {
                      setDragging(null);
                      setOver(null);
                    }}
                  >
                    <div className="event-task-card-top">
                      {status === 'done' && (
                        <DrawnTick
                          className="event-task-card-tick"
                          draw={finished === task.id}
                        />
                      )}
                      <button
                        type="button"
                        className="event-task-card-title"
                        disabled={disabled}
                        aria-label={`Edit ${task.title}`}
                        onClick={() => onEdit(task)}
                      >
                        <span>{task.title}</span>
                        {task.notes && <small>{task.notes}</small>}
                      </button>
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={<Button variant="ghost" size="icon" />}
                          disabled={disabled}
                          aria-label={`Options for ${task.title}`}
                          title="Task options"
                        >
                          <MoreHorizontal size={16} />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => onEdit(task)}>
                            <Pencil size={15} /> Edit task
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          {EVENT_TASK_STATUSES.map((destination) => (
                            <DropdownMenuItem
                              key={destination}
                              disabled={disabled || destination === status}
                              onClick={() => void move(task, destination)}
                            >
                              <StatusIcon status={destination} />
                              Move to {EVENT_TASK_STATUS_LABELS[destination]}
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                    {(phase === 'all' || task.owner || task.due) && (
                      <div className="event-task-card-meta">
                        {phase === 'all' && <span>{EVENT_PHASE_LABELS[task.phase]}</span>}
                        {task.owner && (
                          <span title={task.owner}>
                            <UserRound size={13} aria-hidden="true" />
                            {task.owner}
                          </span>
                        )}
                        {task.due && (
                          <time dateTime={task.due}>
                            <CalendarDays size={13} aria-hidden="true" />
                            {taskDate.format(new Date(task.due + 'T12:00:00'))}
                          </time>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              {column.length === 0 && (
                <p className="event-task-column-empty" aria-hidden={over !== status}>
                  {over === status && 'Drop task here'}
                </p>
              )}
            </section>
          );
        })}
      </section>
    </>
  );
}
