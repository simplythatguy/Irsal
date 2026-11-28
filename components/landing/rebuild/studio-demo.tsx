'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import {
  ArrowUp,
  ChevronLeft,
  Ellipsis,
  Eye,
  ImagePlus,
  Inbox,
  MessagesSquare,
  Mic,
  Plus,
  Search,
} from 'lucide-react';
import { CanvasScreen, EventPage, Home } from './studio-demo-event';
import { GuestsScreen, type GuestMode } from './studio-demo-guests';
import { TipButton, cx } from './studio-demo-parts';
import { PlanBoard, type PlanView } from './studio-demo-plan';
import { ShareScreen } from './studio-demo-share';
import { ChatSheet, CreateSheet } from './studio-demo-sheets';
import {
  demoEvents,
  type DemoGuest,
  type DemoScreen,
  type DemoSheet,
  type DemoTask,
  type PlatformId,
} from './studio-demo-data';
import styles from './studio-demo.module.css';

export type EventState = {
  tasks: DemoTask[];
  guests: DemoGuest[];
  poster: number;
  shareTo: PlatformId[];
};

function initialState(): Record<string, EventState> {
  return Object.fromEntries(
    demoEvents.map((event) => [
      event.id,
      {
        tasks: event.tasks,
        guests: event.guests,
        poster: 0,
        shareTo: ['x', 'instagram'],
      },
    ]),
  );
}

type View = {
  screen: DemoScreen;
  eventId: string;
  sheet: DemoSheet | null;
  guestMode: GuestMode;
  /** Check in opens Scan with its camera already on. */
  camera: boolean;
  planView: PlanView;
};

const icon = { size: 16, strokeWidth: 2, 'aria-hidden': true } as const;

/**
 * An in-memory replica of Irsal Studio for the public landing: Home, the event
 * page and the screens it opens. Every control changes local React state only:
 * there are no requests, forms or saves.
 */
export function StudioDemo({
  initialScreen = 'event',
  chrome = true,
  label,
  eagerPoster = false,
}: {
  initialScreen?: DemoScreen;
  chrome?: boolean;
  label: string;
  eagerPoster?: boolean;
}) {
  const [view, setView] = useState<View>({
    screen: initialScreen,
    eventId: demoEvents[0].id,
    sheet: null,
    guestMode: 'list',
    camera: false,
    planView: 'checklist',
  });
  const [state, setState] = useState(initialState);
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const query = window.matchMedia('(max-width: 699px)');
    const updatePhone = () => setPhone(query.matches);
    updatePhone();
    query.addEventListener('change', updatePhone);
    return () => query.removeEventListener('change', updatePhone);
  }, []);
  const { screen, sheet } = view;
  const event = demoEvents.find((item) => item.id === view.eventId)!;
  const current = state[event.id];
  const update = (patch: Partial<EventState>) =>
    setState((previous) => ({
      ...previous,
      [event.id]: { ...previous[event.id], ...patch },
    }));
  const go = (patch: Partial<View>) =>
    setView((previous) => ({ ...previous, sheet: null, ...patch }));
  const openSheet = (next: DemoSheet) =>
    setView((previous) => ({ ...previous, sheet: next }));
  const back = () => go({ screen: screen === 'event' ? 'home' : 'event' });
  const column =
    screen === 'event' ? 'var(--column-event)' : 'var(--column-tool)';

  return (
    <div className={styles.demo} data-studio-demo data-chrome={chrome}>
      <section
        className={styles.frame}
        aria-label={label}
        data-demo-chat-panel={sheet === 'chat' || undefined}
      >
        {chrome && (
          <TopBar
            screen={screen}
            title={event.title}
            inert={sheet === 'create'}
            onHome={() => go({ screen: 'home' })}
            onBack={back}
            onCreate={() => openSheet('create')}
          />
        )}
        <div
          className={styles.content}
          data-screen={screen}
          inert={sheet !== null && (sheet !== 'chat' || phone)}
        >
          <div key={`${event.id}-${screen}`} className={styles.screen}>
            {screen === 'home' && (
              <Home
                state={state}
                eager={eagerPoster}
                onOpen={(eventId) => go({ screen: 'event', eventId })}
                onCreate={() => openSheet('create')}
                onCheckIn={() =>
                  go({
                    screen: 'guests',
                    eventId: demoEvents[0].id,
                    guestMode: 'scan',
                    camera: true,
                  })
                }
              />
            )}
            {screen === 'event' && (
              <EventPage
                event={event}
                state={current}
                eager={eagerPoster}
                onTasks={(tasks) => update({ tasks })}
                onPoster={() => go({ screen: 'poster' })}
                onPlan={() => go({ screen: 'plan', planView: 'checklist' })}
                onRunOfShow={() => go({ screen: 'plan', planView: 'run' })}
                onCheckIn={() =>
                  go({ screen: 'guests', guestMode: 'scan', camera: true })
                }
                onWalkIn={() => go({ screen: 'guests', guestMode: 'list' })}
                onShare={() => go({ screen: 'share' })}
              />
            )}
            {screen === 'poster' && (
              <CanvasScreen
                event={event}
                index={current.poster}
                eager={eagerPoster}
                onIndex={(poster) => update({ poster })}
                onBack={back}
              />
            )}
            {screen === 'plan' && (
              <PlanBoard
                tasks={current.tasks}
                onChange={(tasks) => update({ tasks })}
                onBack={chrome ? back : undefined}
                view={view.planView}
                onView={
                  event.moment.kind === 'today'
                    ? (planView) => setView((previous) => ({ ...previous, planView }))
                    : undefined
                }
              />
            )}
            {screen === 'guests' && (
              <GuestsScreen
                guests={current.guests}
                mode={view.guestMode}
                camera={view.camera}
                onMode={(guestMode) =>
                  setView((previous) => ({
                    ...previous,
                    guestMode,
                    camera: false,
                  }))
                }
                onChange={(guests) => update({ guests })}
                onBack={back}
              />
            )}
            {screen === 'share' && (
              <ShareScreen
                event={event}
                selected={current.shareTo}
                onSelect={(shareTo) => update({ shareTo })}
                onBack={back}
              />
            )}
          </div>
          {chrome && screen !== 'home' && sheet !== 'chat' && (
            <div
              className={styles.dock}
              style={{ '--column': column } as CSSProperties}
            >
              <Composer onOpen={() => openSheet('chat')} />
            </div>
          )}
        </div>
        {sheet === 'create' && (
          <CreateSheet event={demoEvents[0]} onClose={() => go({})} />
        )}
        {sheet === 'chat' && (
          <ChatSheet
            event={event}
            onClose={() => go({})}
            onPoster={() => go({ screen: 'poster' })}
          />
        )}
      </section>
    </div>
  );
}

/* Shell: one 56px top bar. Desktop shows the mark (Home), the event title,
   View as guest, New event, Search, Inbox and the profile picture; Home leaves
   out the event's own controls. Phones show Back, the centred title, Search
   and More on event screens, and the profile picture, Search, Inbox and New
   event on Home. */

function TopBar({
  screen,
  title,
  inert,
  onHome,
  onBack,
  onCreate,
}: {
  screen: DemoScreen;
  title: string;
  inert: boolean;
  onHome: () => void;
  onBack: () => void;
  onCreate: () => void;
}) {
  const home = screen === 'home';
  const decorative = (Icon: typeof Search, className = styles.icon) => (
    <span className={className} aria-hidden="true">
      <Icon {...icon} />
    </span>
  );
  const avatar = (
    <span className={styles.avatar} aria-hidden="true">
      <span>S</span>
    </span>
  );
  return (
    <div className={styles.topBar} inert={inert}>
      <span className={styles.desktopOnly}>
        <TipButton label="Home" className={styles.mark} onClick={onHome}>
          {/* oxlint-disable-next-line next/no-img-element */}
          <img src="/landing/irsal-mark.png" width={28} height={25} alt="" />
        </TipButton>
        <span className={styles.barTitle}>{home ? '' : title}</span>
        {!home && decorative(Eye)}
        {!home && (
          <TipButton
            label="New event"
            className={styles.icon}
            onClick={onCreate}
          >
            <Plus {...icon} />
          </TipButton>
        )}
        <span className={styles.search} aria-hidden="true">
          <Search {...icon} />
          <span>Search</span>
          <kbd>⌘K</kbd>
        </span>
        {decorative(Inbox)}
        {avatar}
      </span>
      <span className={styles.phoneOnly}>
        {home ? (
          avatar
        ) : (
          <TipButton label="Back" className={styles.icon} onClick={onBack}>
            <ChevronLeft {...icon} />
          </TipButton>
        )}
        <span className={styles.barTitle}>{home ? '' : title}</span>
        <span className={styles.barEnd} data-home={home || undefined}>
          {decorative(Search)}
          {home ? (
            <>
              {decorative(Inbox)}
              <TipButton
                label="New event"
                className={cx(styles.icon, styles.newEvent)}
                onClick={onCreate}
              >
                <span>
                  <Plus {...icon} />
                </span>
              </TipButton>
            </>
          ) : (
            <span className={styles.icon} data-ink aria-hidden="true">
              <Ellipsis {...icon} />
            </span>
          )}
        </span>
      </span>
    </div>
  );
}

function Composer({ onOpen }: { onOpen: () => void }) {
  return (
    <div className={styles.composer}>
      <TipButton
        label="Conversation"
        side="top"
        className={styles.composerAction}
        onClick={onOpen}
      >
        <MessagesSquare {...icon} />
      </TipButton>
      <span className={styles.composerAction} aria-hidden="true">
        <ImagePlus {...icon} />
      </span>
      <button type="button" className={styles.composerField} onClick={onOpen}>
        Ask Irsal…
      </button>
      <span className={styles.composerAction} aria-hidden="true">
        <Mic {...icon} />
      </span>
      <span className={styles.send} aria-hidden="true">
        <ArrowUp {...icon} />
      </span>
    </div>
  );
}
