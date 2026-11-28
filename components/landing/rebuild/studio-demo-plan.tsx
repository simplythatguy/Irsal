'use client';

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  CalendarDays,
  Check,
  CheckCheck,
  ChevronLeft,
  Circle,
  CircleCheck,
  CircleDot,
  Ellipsis,
  Plus,
  UserRound,
} from 'lucide-react';
import { TipButton, cx, reducedMotion } from './studio-demo-parts';
import {
  cardDate,
  runOfShow,
  stages,
  statuses,
  type DemoCue,
  type DemoTask,
  type Stage,
  type TaskStatus,
} from './studio-demo-data';
import base from './studio-demo.module.css';
import styles from './studio-demo-plan.module.css';

const icon = { size: 16, strokeWidth: 2, 'aria-hidden': true } as const;

/* Plan: a Kanban board whose cards move by drag or arrow keys. */

type Snapshot = Map<string, DOMRect>;
type Drag = {
  id: string;
  pointerId: number;
  startX: number;
  startY: number;
  originLeft: number;
  originTop: number;
  scrollLeft: number;
  scrollTop: number;
  active: boolean;
  timer: number;
  frame: number;
  touch: boolean;
  lastX: number;
  lastY: number;
  release: () => void;
};

export type PlanView = 'checklist' | 'run';

export function PlanBoard({
  tasks,
  onChange,
  onBack,
  view = 'checklist',
  onView,
}: {
  tasks: DemoTask[];
  onChange: (tasks: DemoTask[]) => void;
  onBack?: () => void;
  view?: PlanView;
  /** Only an event with a run of show switches views. */
  onView?: (view: PlanView) => void;
}) {
  const board = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const snapshot = useRef<Snapshot | null>(null);
  const refocus = useRef<string | null>(null);
  const latest = useRef(tasks);
  useLayoutEffect(() => {
    latest.current = tasks;
  }, [tasks]);
  // Gesture listeners outlive a render; they call the current handlers.
  const live = useRef({
    moveTo: (_state: Drag, _x: number, _y: number) => {},
    autoScroll: (_state: Drag) => {},
    finish: () => {},
    cancel: () => {},
  });
  const [stage, setStage] = useState<Stage | 'all'>('all');
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<TaskStatus | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const hint = useId();
  const visible = (task: DemoTask) => stage === 'all' || task.stage === stage;

  function cardElement(id: string) {
    return board.current?.querySelector<HTMLElement>(`[data-task="${id}"]`);
  }

  function measure(): Snapshot {
    const rects: Snapshot = new Map();
    board.current
      ?.querySelectorAll<HTMLElement>('[data-task]')
      .forEach((card) =>
        rects.set(card.dataset.task!, card.getBoundingClientRect()),
      );
    return rects;
  }

  function commit(next: DemoTask[]) {
    snapshot.current = measure();
    latest.current = next;
    onChange(next);
  }

  function place(id: string, status: TaskStatus, index: number) {
    const moving = latest.current.find((task) => task.id === id)!;
    const others = latest.current.filter((task) => task.id !== id);
    const column = others.filter(
      (task) => task.status === status && visible(task),
    );
    const currentColumn = latest.current.filter(
      (task) => task.status === moving.status && visible(task),
    );
    if (
      moving.status === status &&
      currentColumn.findIndex((task) => task.id === id) === index
    )
      return false;
    const moved = { ...moving, status };
    const before = column[index];
    const after = column[column.length - 1];
    const at = before
      ? others.indexOf(before)
      : after
        ? others.indexOf(after) + 1
        : others.length;
    commit([...others.slice(0, at), moved, ...others.slice(at)]);
    return true;
  }

  function followPointer(state: Drag) {
    const card = cardElement(state.id);
    const element = board.current;
    if (!card || !element) return;
    const { scaleX, scaleY } = boardPoint(state.lastX, state.lastY);
    const x =
      (state.lastX - state.startX) / scaleX +
      element.scrollLeft -
      state.scrollLeft +
      state.originLeft -
      card.offsetLeft;
    const y =
      (state.lastY - state.startY) / scaleY +
      element.scrollTop -
      state.scrollTop +
      state.originTop -
      card.offsetTop;
    card.style.transform = `translate(${x}px, ${y}px) rotate(2.5deg) scale(1.03)`;
  }

  // Hit-test in untransformed layout coordinates so cards that are still
  // animating to their new slots cannot flip the destination back and forth.
  function boardPoint(clientX: number, clientY: number) {
    const element = board.current!;
    const rect = element.getBoundingClientRect();
    const scaleX = rect.width / element.offsetWidth || 1;
    const scaleY = rect.height / element.offsetHeight || 1;
    return {
      x: (clientX - rect.left) / scaleX + element.scrollLeft,
      y: (clientY - rect.top) / scaleY + element.scrollTop,
      scaleX,
      scaleY,
    };
  }

  function target(clientX: number, clientY: number, id: string) {
    if (!board.current) return null;
    const { x, y } = boardPoint(clientX, clientY);
    let best: HTMLElement | undefined;
    let distance = Infinity;
    board.current
      .querySelectorAll<HTMLElement>('[data-column]')
      .forEach((column) => {
        const left = column.offsetLeft;
        const right = left + column.offsetWidth;
        const gap = x < left ? left - x : x > right ? x - right : 0;
        if (gap < distance) {
          distance = gap;
          best = column;
        }
      });
    if (!best) return null;
    const index = [...best.querySelectorAll<HTMLElement>('[data-task]')]
      .filter((card) => card.dataset.task !== id)
      .filter((card) => card.offsetTop + card.offsetHeight / 2 < y).length;
    return { status: best.dataset.column as TaskStatus, index };
  }

  function begin(state: Drag) {
    state.active = true;
    setDragging(state.id);
    const task = latest.current.find((item) => item.id === state.id);
    setOver(task?.status ?? null);
    navigator.vibrate?.(8);
  }

  function cancel() {
    const state = drag.current;
    if (state) {
      window.clearTimeout(state.timer);
      cancelAnimationFrame(state.frame);
      state.release();
    }
    drag.current = null;
  }

  function track(state: Drag) {
    followPointer(state);
    const destination = target(state.lastX, state.lastY, state.id);
    if (!destination) return;
    setOver(destination.status);
    place(state.id, destination.status, destination.index);
  }

  // Scroll within the board so a held card can reach every column and slot.
  function autoScroll(state: Drag) {
    state.frame = 0;
    const element = board.current;
    if (!element || !state.active || drag.current !== state) return;
    const rect = element.getBoundingClientRect();
    const edge = Math.min(48, rect.width / 6);
    const direction =
      state.lastX > rect.right - edge
        ? 1
        : state.lastX < rect.left + edge
          ? -1
          : 0;
    const top = Math.max(rect.top, 0);
    const bottom = Math.min(rect.bottom, window.innerHeight);
    const verticalEdge = Math.min(48, (bottom - top) / 6);
    const verticalDirection =
      state.lastY > bottom - verticalEdge
        ? 1
        : state.lastY < top + verticalEdge
          ? -1
          : 0;
    if (!direction && !verticalDirection) return;
    const beforeLeft = element.scrollLeft;
    const beforeTop = element.scrollTop;
    element.scrollLeft += direction * 9;
    element.scrollTop += verticalDirection * 9;
    if (element.scrollLeft === beforeLeft && element.scrollTop === beforeTop)
      return;
    track(state);
    state.frame = requestAnimationFrame(() => live.current.autoScroll(state));
  }

  function moveTo(state: Drag, x: number, y: number) {
    state.lastX = x;
    state.lastY = y;
    const distance = Math.hypot(x - state.startX, y - state.startY);
    if (!state.active) {
      if (state.touch) {
        // Movement before the hold completes is a scroll, not a drag.
        if (distance > 8) cancel();
        return;
      }
      if (distance < 4) return;
      begin(state);
    }
    track(state);
    if (!state.frame)
      state.frame = requestAnimationFrame(() => live.current.autoScroll(state));
  }

  function finish() {
    const state = drag.current;
    cancel();
    if (!state?.active) return;
    const card = cardElement(state.id);
    const from = card?.getBoundingClientRect();
    if (card) card.style.transform = '';
    setDragging(null);
    setOver(null);
    const task = latest.current.find((item) => item.id === state.id);
    const column = statuses.find((item) => item.id === task?.status);
    if (task && column)
      setAnnouncement(`Moved ${task.title} to ${column.label}.`);
    if (card && from && !reducedMotion()) {
      const to = card.getBoundingClientRect();
      const { scaleX, scaleY } = boardPoint(0, 0);
      card.animate(
        [
          {
            transform: `translate(${(from.left - to.left) / scaleX}px, ${(from.top - to.top) / scaleY}px) rotate(2.5deg) scale(1.03)`,
          },
          { transform: 'none' },
        ],
        { duration: 380, easing: 'cubic-bezier(0.2, 0, 0, 1)' },
      );
    }
  }

  function onPointerDown(event: ReactPointerEvent<HTMLElement>, id: string) {
    if (event.button !== 0 || drag.current) return;
    const card = event.currentTarget;
    const touch = event.pointerType === 'touch';
    const state: Drag = {
      id,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      originLeft: card.offsetLeft,
      originTop: card.offsetTop,
      scrollLeft: board.current?.scrollLeft ?? 0,
      scrollTop: board.current?.scrollTop ?? 0,
      active: false,
      touch,
      timer: 0,
      frame: 0,
      release: () => {},
    };
    if (touch && event.target instanceof Element) {
      // Touch events keep targeting the original node even after the card
      // remounts in another column, so listen there rather than on window.
      // The non-passive listener exists only for this gesture.
      const node = event.target;
      const onMove = (touchEvent: Event) => {
        if (!(touchEvent instanceof TouchEvent)) return;
        const point = touchEvent.touches[0];
        if (drag.current !== state || !point) return;
        if (state.active) touchEvent.preventDefault();
        live.current.moveTo(state, point.clientX, point.clientY);
      };
      const onEnd = () => {
        if (drag.current === state) live.current.finish();
      };
      node.addEventListener('touchmove', onMove, { passive: false });
      node.addEventListener('touchend', onEnd);
      node.addEventListener('touchcancel', onEnd);
      state.release = () => {
        node.removeEventListener('touchmove', onMove);
        node.removeEventListener('touchend', onEnd);
        node.removeEventListener('touchcancel', onEnd);
      };
      state.timer = window.setTimeout(() => {
        if (drag.current !== state) return;
        begin(state);
        followPointer(state);
      }, 220);
    }
    drag.current = state;
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>, task: DemoTask) {
    const order = statuses.map((item) => item.id);
    const column = latest.current.filter(
      (item) => item.status === task.status && visible(item),
    );
    const position = column.findIndex((item) => item.id === task.id);
    let status = task.status;
    let index = position;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      const step = event.key === 'ArrowRight' ? 1 : -1;
      const next = order[order.indexOf(task.status) + step];
      if (!next) return;
      status = next;
      index = latest.current.filter(
        (item) => item.status === next && visible(item),
      ).length;
    } else if (event.key === 'ArrowUp' && position > 0) index = position - 1;
    else if (event.key === 'ArrowDown' && position < column.length - 1)
      index = position + 1;
    else return;
    event.preventDefault();
    refocus.current = task.id;
    if (place(task.id, status, index)) {
      const label = statuses.find((item) => item.id === status)!.label;
      setAnnouncement(
        status === task.status
          ? `${task.title} is now position ${index + 1} in ${label}.`
          : `Moved ${task.title} to ${label}.`,
      );
    }
  }

  useLayoutEffect(() => {
    live.current = { moveTo, autoScroll, finish, cancel };
  });

  // FLIP: animate every card from its previous box to its new one.
  useLayoutEffect(() => {
    const previous = snapshot.current;
    snapshot.current = null;
    const active = drag.current?.active ? drag.current : null;
    if (active) followPointer(active);
    if (refocus.current) {
      const card = cardElement(refocus.current);
      const element = board.current;
      if (card && element) {
        if (card.offsetLeft < element.scrollLeft)
          element.scrollLeft = card.offsetLeft;
        else if (
          card.offsetLeft + card.offsetWidth >
          element.scrollLeft + element.clientWidth
        )
          element.scrollLeft =
            card.offsetLeft + card.offsetWidth - element.clientWidth;
        if (card.offsetTop < element.scrollTop)
          element.scrollTop = card.offsetTop;
        else if (
          card.offsetTop + card.offsetHeight >
          element.scrollTop + element.clientHeight
        )
          element.scrollTop =
            card.offsetTop + card.offsetHeight - element.clientHeight;
        card
          .querySelector<HTMLElement>('button')
          ?.focus({ preventScroll: true });
      }
      refocus.current = null;
    }
    if (!previous || reducedMotion() || !board.current) return;
    const { scaleX, scaleY } = boardPoint(0, 0);
    board.current
      ?.querySelectorAll<HTMLElement>('[data-task]')
      .forEach((card) => {
        const id = card.dataset.task!;
        const before = previous.get(id);
        if (!before || id === active?.id) return;
        const after = card.getBoundingClientRect();
        const dx = (before.left - after.left) / scaleX;
        const dy = (before.top - after.top) / scaleY;
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
        card.animate(
          [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }],
          { duration: 320, easing: 'cubic-bezier(0.2, 0, 0, 1)' },
        );
      });
  });

  // Mouse and pen drags use window pointer listeners; touch drags bind their
  // own listeners in onPointerDown.
  useEffect(() => {
    function pointerMove(event: PointerEvent) {
      const state = drag.current;
      if (!state || state.touch || event.pointerId !== state.pointerId) return;
      live.current.moveTo(state, event.clientX, event.clientY);
    }
    function pointerEnd(event: PointerEvent) {
      const state = drag.current;
      if (!state || state.touch || event.pointerId !== state.pointerId) return;
      live.current.finish();
    }
    window.addEventListener('pointermove', pointerMove);
    window.addEventListener('pointerup', pointerEnd);
    window.addEventListener('pointercancel', pointerEnd);
    return () => {
      window.removeEventListener('pointermove', pointerMove);
      window.removeEventListener('pointerup', pointerEnd);
      window.removeEventListener('pointercancel', pointerEnd);
    };
  }, []);

  useEffect(() => () => live.current.cancel(), []);

  const done = tasks.filter((task) => task.status === 'done').length;
  return (
    <div className={styles.plan}>
      <div className={base.screenHead}>
        {onBack && (
          <TipButton label="Event page" className={base.back} onClick={onBack}>
            <ChevronLeft {...icon} />
          </TipButton>
        )}
        <h3>Plan</h3>
        <span className={base.headActions} aria-hidden="true">
          <span className={cx(base.primary, base.small)}>
            <Plus {...icon} />
            {view === 'run' ? 'Add item' : 'Add task'}
          </span>
          <span className={cx(base.icon, styles.desktopMore)} data-ink>
            <Ellipsis {...icon} />
          </span>
        </span>
      </div>
      <div className={cx(base.segmented, styles.tabs)}>
        {planTabs.map(([id, tab]) =>
          onView ? (
            <button
              key={id}
              type="button"
              aria-pressed={view === id}
              onClick={() => onView(id)}
            >
              {tab}
            </button>
          ) : (
            <span key={id} data-active={view === id || undefined}>
              {tab}
            </span>
          ),
        )}
        {['Budget', 'Notes'].map((tab) => (
          <span key={tab} aria-hidden="true">
            {tab}
          </span>
        ))}
      </div>
      {view === 'run' && <RunOfShow />}
      <h4 className={styles.doneCount} hidden={view === 'run'}>
        {done === tasks.length ? (
          `All ${tasks.length} done.`
        ) : (
          <>
            <b key={done} className={base.count}>
              {done}
            </b>{' '}
            of {tasks.length} done
          </>
        )}
      </h4>
      <span
        className={cx(base.track, styles.track)}
        aria-hidden="true"
        hidden={view === 'run'}
      >
        <span style={{ width: `${(done / tasks.length) * 100}%` }} />
      </span>
      {view === 'checklist' && (tasks.length > 6 || stage !== 'all') && (
        <fieldset className={styles.filters} aria-label="Filter checklist">
          {(['all', ...stages] as const).map((item) => {
            const inStage = tasks.filter((task) => task.stage === item);
            const finished =
              inStage.length > 0 &&
              inStage.every((task) => task.status === 'done');
            return (
              <button
                key={item}
                type="button"
                aria-pressed={stage === item}
                onClick={() => setStage(item)}
              >
                {item === 'all' ? 'All stages' : item}
                {finished && (
                  <Check size={14} strokeWidth={2} aria-label="done" />
                )}
              </button>
            );
          })}
        </fieldset>
      )}
      <p id={hint} hidden>
        Drag to another column, or use the arrow keys to move this task.
      </p>
      <div
        ref={board}
        className={styles.board}
        hidden={view === 'run'}
        data-dragging={dragging ? '' : undefined}
        data-studio-swipe-ignore
      >
        {statuses.map((column) => {
          const items = tasks.filter(
            (task) => task.status === column.id && visible(task),
          );
          const Icon =
            column.id === 'todo'
              ? Circle
              : column.id === 'doing'
                ? CircleDot
                : CircleCheck;
          return (
            <section
              key={column.id}
              className={styles.column}
              data-column={column.id}
              data-over={over === column.id ? '' : undefined}
              aria-label={`${column.label}, ${items.length} tasks`}
            >
              <header>
                <h5>
                  <Icon {...icon} />
                  {column.label}
                  {items.length > 0 && (
                    <span className={styles.columnCount}>{items.length}</span>
                  )}
                </h5>
              </header>
              <ul>
                {items.map((task) => (
                  // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Dragging is a pointer extra; the title's arrow keys and the options menu move cards too.
                  <li
                    key={task.id}
                    data-task={task.id}
                    data-dragging={dragging === task.id ? '' : undefined}
                    className={styles.card}
                    onPointerDown={(event) => onPointerDown(event, task.id)}
                    onContextMenu={(event) => {
                      if (drag.current) event.preventDefault();
                    }}
                  >
                    <div className={styles.cardTop}>
                      {column.id === 'done' && (
                        <Check
                          className={styles.tick}
                          size={18}
                          strokeWidth={2}
                          aria-hidden="true"
                        />
                      )}
                      <button
                        type="button"
                        className={styles.cardTitle}
                        aria-describedby={hint}
                        onKeyDown={(event) => onKeyDown(event, task)}
                      >
                        {task.title}
                      </button>
                      <TaskMenu
                        task={task}
                        onMove={(status) => {
                          refocus.current = task.id;
                          if (
                            place(
                              task.id,
                              status,
                              latest.current.filter(
                                (item) =>
                                  item.status === status && visible(item),
                              ).length,
                            )
                          )
                            setAnnouncement(
                              `Moved ${task.title} to ${statuses.find((item) => item.id === status)!.label}.`,
                            );
                        }}
                      />
                    </div>
                    <div className={styles.cardMeta}>
                      {stage === 'all' && <span>{task.stage}</span>}
                      <span>
                        <UserRound
                          size={13}
                          strokeWidth={2}
                          aria-hidden="true"
                        />
                        {task.owner}
                      </span>
                      <span>
                        <CalendarDays
                          size={13}
                          strokeWidth={2}
                          aria-hidden="true"
                        />
                        {cardDate(task.due)}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
              {items.length === 0 && (
                <p className={styles.empty} aria-hidden={over !== column.id}>
                  {over === column.id && 'Drop task here'}
                </p>
              )}
            </section>
          );
        })}
      </div>
      <output className={base.visuallyHidden}>{announcement}</output>
    </div>
  );
}

const planTabs = [
  ['checklist', 'Checklist'],
  ['run', 'Run of show'],
] as const;

/** Run of show: each item's start, a dot on the timeline, then its title and end. */
function RunOfShow() {
  const [items, setItems] = useState<DemoCue[]>(runOfShow);
  return (
    <ol className={styles.agenda}>
      {items.map((item) => (
        <li key={item.id} data-done={item.done || undefined}>
          <time>
            {item.time}
            <span>Day 1</span>
          </time>
          <span className={styles.agendaLine} aria-hidden="true" />
          <span className={styles.agendaText}>
            <strong>{item.title}</strong>
            <small>
              <span>
                {item.detail.split(' · ').map((fact) => (
                  <span key={fact}>{fact}</span>
                ))}
              </span>
            </small>
          </span>
          <TipButton
            label={(item.done ? 'Reopen ' : 'Complete ') + item.title}
            className={base.icon}
            aria-pressed={item.done}
            onClick={() =>
              setItems((current) =>
                current.map((cue) =>
                  cue.id === item.id ? { ...cue, done: !cue.done } : cue,
                ),
              )
            }
          >
            {item.done ? (
              <CheckCheck size={19} strokeWidth={2} aria-hidden="true" />
            ) : (
              <Circle size={18} strokeWidth={2} aria-hidden="true" />
            )}
          </TipButton>
        </li>
      ))}
    </ol>
  );
}

/** A card's options: move it to another column without dragging. */
function TaskMenu({
  task,
  onMove,
}: {
  task: DemoTask;
  onMove: (status: TaskStatus) => void;
}) {
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!menu.current?.parentElement?.contains(event.target as Node))
        setOpen(false);
    };
    window.addEventListener('pointerdown', close);
    menu.current?.querySelector<HTMLButtonElement>('button:enabled')?.focus();
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);
  return (
    <span className={styles.menuHost}>
      <TipButton
        label={`Options for ${task.title}`}
        side="top"
        className={base.icon}
        data-ink
        aria-expanded={open}
        aria-haspopup="menu"
        onPointerDown={(event) => event.stopPropagation()}
        onClick={() => setOpen(!open)}
      >
        <Ellipsis {...icon} />
      </TipButton>
      {open && (
        <div
          ref={menu}
          role="menu"
          tabIndex={-1}
          className={styles.menu}
          onPointerDown={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setOpen(false);
          }}
        >
          {statuses.map((status) => (
            <button
              key={status.id}
              type="button"
              role="menuitem"
              disabled={status.id === task.status}
              onClick={() => {
                setOpen(false);
                onMove(status.id);
              }}
            >
              Move to {status.label}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}
