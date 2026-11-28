'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Check,
  ChevronLeft,
  Ellipsis,
  Image,
  List,
  QrCode,
  ScanLine,
  UserPlus,
  X,
} from 'lucide-react';
import { TipButton, cx, reducedMotion, useSheet } from './studio-demo-parts';
import type { DemoGuest, GuestState } from './studio-demo-data';
import { SuccessCheck } from './success-check';
import base from './studio-demo.module.css';
import styles from './studio-demo-guests.module.css';

export type GuestMode = 'list' | 'scan';

const checkedIn = (guest: DemoGuest) =>
  guest.state === 'in' || guest.state === 'in-now';

export function guestCounts(guests: DemoGuest[]) {
  const going = guests.filter((guest) => guest.state !== 'waitlist').length;
  const arrived = guests.filter(checkedIn).length;
  return {
    going,
    arrived,
    waiting: going - arrived,
    waitlist: guests.length - going,
  };
}

const filters = [
  { id: 'going', label: 'Going', count: 'going' },
  { id: 'in', label: 'Checked in', count: 'arrived' },
  { id: 'not-yet', label: 'Not yet', count: 'waiting' },
  { id: 'waitlist', label: 'Waitlist', count: 'waitlist' },
] as const;
type Filter = (typeof filters)[number]['id'];

const inFilter: Record<Filter, (state: GuestState) => boolean> = {
  going: (state) => state !== 'waitlist',
  in: (state) => state === 'in' || state === 'in-now',
  'not-yet': (state) => state === 'going',
  waitlist: (state) => state === 'waitlist',
};

const stateLabel: Record<GuestState, string> = {
  going: 'Going',
  in: 'Checked in',
  'in-now': 'Checked in · Now',
  waitlist: 'Waitlist',
};

const initials = (name: string) =>
  name
    .split(' ')
    .map((part) => part[0])
    .join('');

const icon = { size: 16, strokeWidth: 2, 'aria-hidden': true } as const;

/* Guests: the door count over its track, then the list or Scan. */
export function GuestsScreen({
  guests,
  mode,
  camera,
  onMode,
  onChange,
  onBack,
}: {
  guests: DemoGuest[];
  mode: GuestMode;
  camera: boolean;
  onMode: (mode: GuestMode) => void;
  onChange: (guests: DemoGuest[]) => void;
  onBack: () => void;
}) {
  const [filter, setFilter] = useState<Filter>('going');
  const [open, setOpen] = useState<{ id: string; scanned: boolean } | null>(
    null,
  );
  const [toast, setToast] = useState(false);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach(window.clearTimeout), []);
  const counts = guestCounts(guests);
  const guest = guests.find((item) => item.id === open?.id);

  function setState(id: string, state: GuestState) {
    onChange(
      guests.map((item) => (item.id === id ? { ...item, state } : item)),
    );
  }

  function admit(id: string) {
    setState(id, 'in-now');
    timers.current.forEach(window.clearTimeout);
    timers.current = [
      window.setTimeout(() => {
        setOpen(null);
        setToast(true);
      }, 2000),
      window.setTimeout(() => setToast(false), 5200),
    ];
  }

  function undo(id: string) {
    timers.current.forEach(window.clearTimeout);
    setState(id, 'going');
    setToast(false);
    setOpen(null);
  }

  const progress = (
    <div className={styles.progress}>
      <p>
        <b key={counts.arrived} className={base.count}>
          {counts.arrived}
        </b>{' '}
        of {counts.going} in
      </p>
      <span className={base.track} aria-hidden="true">
        <span style={{ width: `${(counts.arrived / counts.going) * 100}%` }} />
      </span>
    </div>
  );
  const card = guest && open && (
    <GuestCard
      guest={guest}
      scanned={open.scanned}
      onClose={() => setOpen(null)}
      onCheckIn={() => admit(guest.id)}
      onUndo={() => undo(guest.id)}
    />
  );

  return (
    <div className={cx(base.toolScreen, styles.guests)}>
      <div className={base.screenHead}>
        <TipButton label="Event page" className={base.back} onClick={onBack}>
          <ChevronLeft {...icon} />
        </TipButton>
        <h3>
          <output className={styles.title} data-toast={toast || undefined}>
            {toast ? 'Guest checked in.' : 'Guests'}
          </output>
        </h3>
        <span className={base.headActions} aria-hidden="true">
          <span className={base.icon} data-ink>
            <QrCode {...icon} />
          </span>
          <span className={base.icon} data-ink>
            <UserPlus {...icon} />
          </span>
          <span className={cx(base.icon, styles.desktopMore)} data-ink>
            <Ellipsis {...icon} />
          </span>
        </span>
        <fieldset
          className={cx(base.segmented, styles.modes)}
          aria-label="Guests view"
        >
          <button
            type="button"
            aria-pressed={mode === 'list'}
            aria-label="List"
            onClick={() => onMode('list')}
          >
            <List {...icon} />
            <span className={styles.modeLabel}>List</span>
          </button>
          <button
            type="button"
            aria-pressed={mode === 'scan'}
            aria-label="Scan"
            onClick={() => onMode('scan')}
          >
            <ScanLine {...icon} />
            <span className={styles.modeLabel}>Scan</span>
          </button>
        </fieldset>
      </div>
      {mode === 'list' ? (
        <>
          {progress}
          <fieldset className={styles.filters} aria-label="Filter guests">
            {filters.map((item) =>
              counts[item.count] === 0 ? null : (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={filter === item.id}
                  onClick={() => setFilter(item.id)}
                >
                  {item.label}
                  <span key={counts[item.count]} className={base.count}>
                    {counts[item.count]}
                  </span>
                </button>
              ),
            )}
          </fieldset>
          <ul className={styles.list}>
            {guests
              .filter((item) => inFilter[filter](item.state))
              .map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className={styles.row}
                    onClick={() => setOpen({ id: item.id, scanned: false })}
                  >
                    <span className={styles.initials} aria-hidden="true">
                      {initials(item.name)}
                    </span>
                    <span className={styles.who}>
                      <strong>{item.name}</strong>
                      <small>{item.email}</small>
                    </span>
                    <span
                      className={styles.state}
                      data-tone={checkedIn(item) ? 'in' : undefined}
                    >
                      {stateLabel[item.state]}
                    </span>
                  </button>
                </li>
              ))}
          </ul>
        </>
      ) : (
        <Scanner
          camera={camera}
          progress={progress}
          card={card}
          next={guests.find((item) => item.state === 'going')}
          onFound={(id) => setOpen({ id, scanned: true })}
        />
      )}
      {mode === 'list' && card}
    </div>
  );
}

/** Check in opens Scan with the camera on; reached from List, Scan starts it
 *  from Start camera. A tap on the viewfinder stands in for holding up the
 *  next guest's ticket. */
function Scanner({
  camera,
  progress,
  card,
  next,
  onFound,
}: {
  camera: boolean;
  progress: ReactNode;
  card: ReactNode;
  next: DemoGuest | undefined;
  onFound: (id: string) => void;
}) {
  const [armed, setArmed] = useState(camera);
  const [found, setFound] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <section className={styles.scan} aria-label="Scan tickets">
      {progress}
      <div className={styles.cameraSlot}>
        <div className={styles.camera} data-covered={!!card || undefined}>
          {armed ? (
            <button
              type="button"
              className={styles.viewfinder}
              disabled={!next || found}
              aria-label={
                next ? 'Hold up a ticket' : 'Everyone is checked in'
              }
              onClick={() => {
                if (!next) return;
                setFound(true);
                timer.current = window.setTimeout(
                  () => {
                    setFound(false);
                    onFound(next.id);
                  },
                  reducedMotion() ? 0 : 600,
                );
              }}
            >
              <span className={styles.frame} data-found={found || undefined}>
                {found && <span className={styles.ticket} />}
              </span>
            </button>
          ) : (
            <button
              type="button"
              className={base.primary}
              onClick={() => setArmed(true)}
            >
              Start camera
            </button>
          )}
          <output className={styles.status}>
            {armed &&
              (found
                ? 'Ticket found'
                : next
                  ? 'Point at a ticket'
                  : 'Everyone is checked in')}
          </output>
        </div>
        {card}
      </div>
      <div className={styles.codeForm} aria-hidden="true">
        <span className={styles.input}>Ticket code</span>
        <span className={base.outlined} data-disabled>
          Find ticket
        </span>
        <span className={base.outlined}>
          <Image {...icon} />
          <span className={styles.modeLabel}>Photo</span>
        </span>
      </div>
    </section>
  );
}

/** One guest's card: their ticket, then Check in; after it, the tick, who
 *  admitted them and Undo. */
function GuestCard({
  guest,
  scanned,
  onClose,
  onCheckIn,
  onUndo,
}: {
  guest: DemoGuest;
  scanned: boolean;
  onClose: () => void;
  onCheckIn: () => void;
  onUndo: () => void;
}) {
  const { first, onKeyDown } = useSheet<HTMLButtonElement>(onClose);
  const admitted = guest.state === 'in-now';
  return (
    <div
      role="presentation"
      className={styles.cardLayer}
      data-scanned={scanned || undefined}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={onKeyDown}
    >
      {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- The replica's sheet stays inside its frame; a native dialog would leave the scaled canvas. */}
      <div className={styles.card} role="dialog" aria-label={guest.name}>
        <TipButton
          ref={first}
          label="Close"
          className={cx(base.icon, styles.close)}
          onClick={onClose}
        >
          <X {...icon} />
        </TipButton>
        <span
          className={styles.cardInitials}
          data-admitted={admitted || undefined}
          aria-hidden="true"
        >
          {admitted ? (
            <SuccessCheck size={64} />
          ) : (
            initials(guest.name)
          )}
        </span>
        <div className={styles.cardHead}>
          <strong>{guest.name}</strong>
          <span>General admission · Registered {guest.registered}</span>
        </div>
        {checkedIn(guest) && (
          <output className={styles.checkedLine}>
            {admitted ? 'Checked in · Now · By Sam' : 'Checked in'}
          </output>
        )}
        {guest.state === 'waitlist' && (
          <p className={styles.note}>On the waitlist</p>
        )}
        <div className={styles.cardActions}>
          {guest.state === 'going' && (
            <button type="button" className={base.primary} onClick={onCheckIn}>
              <Check {...icon} />
              Check in
            </button>
          )}
          {checkedIn(guest) && (
            <button type="button" className={base.outlined} onClick={onUndo}>
              Undo check in
            </button>
          )}
          {!scanned && !admitted && (
            <span className={base.outlined} aria-hidden="true">
              Edit guest
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
