'use client';

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Ellipsis,
  ListFilter,
  MapPin,
  Maximize2,
  MessageCirclePlus,
  Play,
  Plus,
  SquareDashedMousePointer,
  Timer,
  UserPlus,
} from 'lucide-react';
import { PosterImage } from './poster-image';
import { guestCounts } from './studio-demo-guests';
import { GlowPoster, TipButton, cx } from './studio-demo-parts';
import {
  demoEvents,
  dueLabel,
  otherEvents,
  type DemoEvent,
  type DemoTask,
} from './studio-demo-data';
import type { EventState } from './studio-demo';
import base from './studio-demo.module.css';
import styles from './studio-demo-event.module.css';

const icon = { size: 16, strokeWidth: 2, 'aria-hidden': true } as const;

/* Home: the next event leads with its poster, count and one action; every
   other event follows by day with its one trailing value. */

export function Home({
  state,
  eager,
  onOpen,
  onCheckIn,
  onCreate,
}: {
  state: Record<string, EventState>;
  eager: boolean;
  onOpen: (eventId: string) => void;
  onCheckIn: () => void;
  onCreate: () => void;
}) {
  const [lead, ...rest] = demoEvents;
  const counts = guestCounts(state[lead.id].guests);
  return (
    <div className={styles.home}>
      <div className={base.screenHead}>
        <h3>Events</h3>
        <span className={styles.orgPicker} aria-hidden="true">
          <span>All organizations</span>
          <ChevronDown {...icon} />
        </span>
        <span className={base.icon} aria-hidden="true">
          <ListFilter {...icon} />
        </span>
        <button
          type="button"
          className={cx(base.outlined, styles.homeNew)}
          onClick={onCreate}
        >
          <Plus {...icon} />
          New event
        </button>
      </div>
      <article className={styles.lead} aria-label={lead.title}>
        <button
          type="button"
          className={styles.leadPoster}
          tabIndex={-1}
          aria-hidden="true"
          onClick={() => onOpen(lead.id)}
        >
          <GlowPoster
            poster={lead.posters[0]}
            sizes="(max-width: 699px) 30vw, 200px"
            eager={eager}
          />
        </button>
        <div className={styles.leadBody}>
          <button
            type="button"
            className={styles.leadTitle}
            onClick={() => onOpen(lead.id)}
          >
            <h4>{lead.title}</h4>
          </button>
          <p className={styles.leadWhen}>Today · {lead.time}</p>
          <p className={styles.leadPlace}>
            {lead.venue}
            <span className={styles.ownerDot} aria-hidden="true">
              {' · '}
            </span>
            <span className={styles.owner}>{lead.organization}</span>
          </p>
          <p className={styles.leadCount}>
            <b className={base.count}>{counts.arrived}</b>
            <span>of {counts.going} in</span>
          </p>
          <span className={base.track} aria-hidden="true">
            <span
              style={{ width: `${(counts.arrived / counts.going) * 100}%` }}
            />
          </span>
          <button
            type="button"
            className={cx(base.primary, styles.leadAction)}
            onClick={onCheckIn}
          >
            Check in
          </button>
        </div>
      </article>
      {rest.map((event) => (
        <section key={event.id} aria-label={event.day.label}>
          <h4 className={styles.dayHead}>
            {event.day.label} <span>{event.day.weekday}</span>
          </h4>
          <button
            type="button"
            className={styles.row}
            onClick={() => onOpen(event.id)}
          >
            <RowBody
              title={event.title}
              artwork={event.posters[0].artwork}
              line={`${event.time} · ${event.venue}`}
              organization={event.organization}
              trailing={`${guestCounts(state[event.id].guests).going} going`}
            />
          </button>
        </section>
      ))}
      {otherEvents.map((event) => (
        <section key={event.title} aria-label={event.day.label}>
          <h4 className={styles.dayHead}>
            {event.day.label} <span>{event.day.weekday}</span>
          </h4>
          <div className={styles.row}>
            <RowBody {...event} />
          </div>
        </section>
      ))}
    </div>
  );
}

function RowBody({
  title,
  artwork,
  line,
  organization,
  trailing,
}: {
  title: string;
  artwork: DemoEvent['posters'][number]['artwork'];
  line: string;
  organization: string;
  trailing: string;
}) {
  return (
    <>
      <span className={styles.thumb}>
        <PosterImage id={artwork} sizes="56px" />
      </span>
      <span className={styles.rowText}>
        <strong>{title}</strong>
        <span>
          {line}
          <span className={styles.ownerDot} aria-hidden="true">
            {' · '}
          </span>
          <span className={styles.owner}>{organization}</span>
        </span>
      </span>
      <span className={styles.trailing}>{trailing}</span>
    </>
  );
}

/* The event page: the poster beside the event's facts, its count, actions and
   the moment's own rows, then About, Location and Hosted by. */

export function EventPage({
  event,
  state,
  eager,
  onTasks,
  onPoster,
  onPlan,
  onRunOfShow,
  onCheckIn,
  onWalkIn,
  onShare,
}: {
  event: DemoEvent;
  state: EventState;
  eager: boolean;
  onTasks: (tasks: DemoTask[]) => void;
  onPoster: () => void;
  onPlan: () => void;
  onRunOfShow: () => void;
  onCheckIn: () => void;
  onWalkIn: () => void;
  onShare: () => void;
}) {
  const { moment } = event;
  const counts = guestCounts(state.guests);
  const today = moment.kind === 'today';
  return (
    <div className={styles.event}>
      <div className={styles.posterColumn}>
        <TipButton
          label="Open poster"
          className={styles.poster}
          onClick={onPoster}
        >
          <GlowPoster
            poster={event.posters[0]}
            sizes="(max-width: 699px) 40vw, 420px"
            eager={eager}
          />
        </TipButton>
      </div>
      <div className={styles.body}>
        <h3 className={styles.title}>{event.title}</h3>
        <div className={styles.facts}>
          <p className={styles.date}>{event.dateLine}</p>
          <p className={styles.place}>{event.venue}</p>
        </div>
        {today ? (
          <div className={styles.stats}>
            <p className={styles.statRow}>
              <span className={styles.stat}>
                <b
                  key={counts.arrived}
                  className={cx(base.count, styles.number)}
                >
                  {counts.arrived}
                </b>
                of {counts.going} in
              </span>
            </p>
            <span className={base.track} aria-hidden="true">
              <span
                style={{ width: `${(counts.arrived / counts.going) * 100}%` }}
              />
            </span>
          </div>
        ) : (
          <div className={styles.stats}>
            <p className={styles.statRow}>
              <span className={styles.stat}>
                <b className={styles.number}>{counts.going}</b>going
              </span>
              <span className={styles.stat}>
                <b className={styles.number}>
                  {moment.capacity - counts.going}
                </b>
                spots left
              </span>
              <span className={styles.stat}>
                <b className={styles.number}>{moment.postsLive}</b>posts live
              </span>
            </p>
            <span className={base.track} aria-hidden="true">
              <span
                style={{ width: `${(counts.going / moment.capacity) * 100}%` }}
              />
            </span>
          </div>
        )}
        <div className={styles.actions}>
          <button
            type="button"
            className={cx(base.primary, styles.main)}
            onClick={today ? onCheckIn : onShare}
          >
            {today ? 'Check in' : 'Share'}
          </button>
          {(today ? ['Message everyone'] : ['Invite', 'Message']).map(
            (name) => (
              <span key={name} className={base.outlined} aria-hidden="true">
                {name}
              </span>
            ),
          )}
          <span
            className={cx(base.outlined, styles.phoneManage)}
            aria-hidden="true"
          >
            Manage
          </span>
          <span className={styles.more} aria-hidden="true">
            <Ellipsis size={18} strokeWidth={2} />
          </span>
        </div>
        <section className={styles.group}>
          <h4>{today ? 'Run of show' : 'This week'}</h4>
          {today ? (
            <ul className={styles.rows}>
              <li>
                <StageRow
                  icon={<Play size={18} strokeWidth={1.75} />}
                  label={`Now · ${moment.now.title}`}
                  value={moment.now.time}
                  onClick={onRunOfShow}
                />
              </li>
              <li>
                <StageRow
                  icon={<Timer size={18} strokeWidth={1.75} />}
                  label={`Next · ${moment.next.title}`}
                  value={moment.next.time}
                  onClick={onRunOfShow}
                />
              </li>
              <li>
                <StageRow
                  icon={<UserPlus size={18} strokeWidth={1.75} />}
                  label="Walk-in guest"
                  value="Add guest"
                  onClick={onWalkIn}
                />
              </li>
            </ul>
          ) : (
            <ul className={styles.rows}>
              <li>
                <NextTask
                  tasks={state.tasks}
                  onTasks={onTasks}
                  onPlan={onPlan}
                />
              </li>
            </ul>
          )}
        </section>
        <span className={styles.manage} aria-hidden="true">
          Manage
          <ChevronRight size={14} strokeWidth={2} />
        </span>
        <section className={styles.section}>
          <h4>About</h4>
          <p className={styles.about}>{event.about}</p>
        </section>
        <section className={styles.section}>
          <h4>Location</h4>
          <div className={styles.map} aria-hidden="true">
            <MapPin className={styles.pin} size={30} strokeWidth={1.4} />
          </div>
          <div className={styles.placeRow}>
            <span className={styles.placeText}>
              <span>{event.venue}</span>
              <span>{event.entrance}</span>
            </span>
            <span className={styles.placeAction} aria-hidden="true">
              Directions
              <ArrowUpRight size={16} strokeWidth={2} />
            </span>
          </div>
        </section>
        <section className={styles.section}>
          <h4>Hosted by</h4>
          <p className={styles.host}>
            <span aria-hidden="true">NS</span>
            {event.organization}
          </p>
        </section>
      </div>
    </div>
  );
}

function StageRow({
  icon: glyph,
  label,
  value,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  onClick: () => void;
}) {
  return (
    <button type="button" className={styles.stageRow} onClick={onClick}>
      <span className={styles.stageIcon} aria-hidden="true">
        {glyph}
      </span>
      <span className={styles.stageLabel}>{label}</span>
      <span className={styles.stageValue}>{value}</span>
      <ChevronRight className={styles.chevron} {...icon} />
    </button>
  );
}

/** The next Plan task. Its circle completes it in place, then the next one
 *  slides in; its title opens Plan. */
function NextTask({
  tasks,
  onTasks,
  onPlan,
}: {
  tasks: DemoTask[];
  onTasks: (tasks: DemoTask[]) => void;
  onPlan: () => void;
}) {
  const [justDone, setJustDone] = useState<string | null>(null);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const done = tasks.filter((task) => task.status === 'done').length;
  const task =
    tasks.find((item) => item.id === justDone) ??
    tasks.find((item) => item.status !== 'done');
  if (!task)
    return (
      <div className={styles.next} data-complete>
        <span className={styles.nextMark} data-done aria-hidden="true">
          <Check size={12} strokeWidth={3} />
        </span>
        <button type="button" className={styles.nextOpen} onClick={onPlan}>
          <span className={styles.nextText}>
            <span className={styles.nextTitle}>All {tasks.length} done</span>
          </span>
          <ChevronRight className={styles.chevron} {...icon} />
        </button>
      </div>
    );
  const completed = task.id === justDone;
  const value = completed
    ? `${done} of ${tasks.length} done`
    : task.due
      ? dueLabel(task.due)
      : task.owner.trim() || null;
  return (
    <div
      key={task.id}
      className={styles.next}
      data-done={completed || undefined}
    >
      <TipButton
        label={`Complete ${task.title}`}
        className={styles.nextMark}
        data-done={completed || undefined}
        disabled={completed}
        onClick={() => {
          onTasks(
            tasks.map((item) =>
              item.id === task.id ? { ...item, status: 'done' } : item,
            ),
          );
          setJustDone(task.id);
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => setJustDone(null), 1300);
        }}
      >
        {completed && <Check size={12} strokeWidth={3} />}
      </TipButton>
      <button type="button" className={styles.nextOpen} onClick={onPlan}>
        <span className={styles.nextText}>
          <span className={styles.nextTitle}>{task.title}</span>
          {value ? (
            <span className={styles.nextDue}>{value}</span>
          ) : (
            <span className={styles.nextMeta}>{task.stage}</span>
          )}
        </span>
        <ChevronRight className={styles.chevron} {...icon} />
      </button>
    </div>
  );
}

/* Poster: Back, the title and ratio, one centred complete poster and one row
   of tools under it. Several posters page from the header. */

export function CanvasScreen({
  event,
  index,
  eager,
  onIndex,
  onBack,
}: {
  event: DemoEvent;
  index: number;
  eager: boolean;
  onIndex: (index: number) => void;
  onBack: () => void;
}) {
  const [displayedIndex, setDisplayedIndex] = useState(index);
  const requestedIndex = useRef(index);
  useLayoutEffect(() => {
    requestedIndex.current = index;
  }, [index]);
  const poster = event.posters[displayedIndex];
  const pending = index !== displayedIndex;
  const count = event.posters.length;
  const tools = [
    { label: 'Add comment point', Icon: MessageCirclePlus, active: true },
    { label: 'Select rectangle to comment', Icon: SquareDashedMousePointer },
    { label: 'View poster full screen', Icon: Maximize2 },
    { label: 'Download design', Icon: Download },
    { label: 'New size', Icon: Plus },
    { label: 'Poster options', Icon: Ellipsis, desktop: true },
  ];
  return (
    <div className={styles.canvas} aria-busy={pending}>
      <div className={base.screenHead}>
        <TipButton label="Event page" className={base.back} onClick={onBack}>
          <ChevronLeft {...icon} />
        </TipButton>
        <h3 className={styles.posterTitle}>
          Poster <span>{poster.ratio}</span>
        </h3>
        {count > 1 && (
          <fieldset className={styles.pager} aria-label="Posters">
            <TipButton
              label="Previous poster"
              className={base.icon}
              disabled={index === 0}
              onClick={() => onIndex(index - 1)}
            >
              <ChevronLeft size={17} strokeWidth={2} aria-hidden="true" />
            </TipButton>
            <output aria-live="polite">
              {index + 1} / {count}
            </output>
            <TipButton
              label="Next poster"
              className={base.icon}
              disabled={index === count - 1}
              onClick={() => onIndex(index + 1)}
            >
              <ChevronRight size={17} strokeWidth={2} aria-hidden="true" />
            </TipButton>
          </fieldset>
        )}
      </div>
      {pending && (
        <div
          key={index}
          className={styles.preparing}
          aria-hidden="true"
          onLoadCapture={(load) => {
            if (!(load.target instanceof HTMLImageElement)) return;
            void load.target.decode().then(
              () => {
                if (requestedIndex.current === index) setDisplayedIndex(index);
              },
              () => {},
            );
          }}
        >
          <PosterImage
            id={event.posters[index].artwork}
            format={event.posters[index].format}
            eager
            sizes="(max-width: 699px) 90vw, 720px"
          />
        </div>
      )}
      <figure
        className={styles.canvasPoster}
        style={{ '--aspect': poster.aspect } as CSSProperties}
      >
        <PosterImage
          id={poster.artwork}
          format={poster.format}
          eager={eager && displayedIndex === 0}
          sizes="(max-width: 699px) 90vw, 720px"
        />
        <figcaption className={base.visuallyHidden}>
          {event.title}, {poster.ratio}
        </figcaption>
      </figure>
      <div className={styles.tools} aria-hidden="true">
        {tools.map(({ label, Icon, active, desktop }) => (
          <span
            key={label}
            className={base.composerAction}
            data-active={active || undefined}
            data-desktop={desktop || undefined}
          >
            <Icon {...icon} />
          </span>
        ))}
      </div>
    </div>
  );
}
