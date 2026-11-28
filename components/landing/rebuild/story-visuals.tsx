'use client';

import { useId, useState, type CSSProperties } from 'react';
import {
  ArrowUp,
  CalendarDays,
  Check,
  ChevronDown,
  Image as ImageIcon,
  ImagePlus,
  LoaderCircle,
  LocateFixed,
  MapPin,
  Mic,
  X,
} from 'lucide-react';
import { PosterImage } from './poster-image';
import { revealChoice } from './reveal-choice';
import { SuccessCheck } from './success-check';
import { LoopToggle, useLoop } from './use-loop';
import styles from './landing-story.module.css';

/**
 * Product pictures for the landing, drawn with Studio's own surfaces so a
 * panel can crop them like a window. Each shows one outcome from a different
 * example event, so no poster appears twice. Nothing here saves, sends or
 * requests anything.
 */

type Placement = { className?: string; style?: CSSProperties };

const expenses = [
  { item: 'Courtyard permit', amount: '$350', state: 'Paid' },
  { item: 'Pizza and\u00a0drinks', amount: '$620', state: 'Paid' },
  { item: 'DJ and\u00a0sound', amount: '$450', state: 'Paid' },
  { item: 'Printed club\u00a0signs', amount: '$120', state: 'Due Fri' },
  { item: 'Photo booth', amount: '$200', state: 'Estimate' },
];

export function BudgetCard() {
  return (
    <figure
      className={`${styles.window} ${styles.card} ${styles.budget}`}
      aria-label="Example budget"
    >
      <div className={styles.cardHead}>
        <strong>Budget</strong>
        <span>$1,540 of $2,400</span>
      </div>
      <div className={styles.meter} aria-hidden="true">
        <span style={{ width: '64.2%' }} />
      </div>
      <ul className={styles.rows}>
        {expenses.map(({ item, amount, state }) => (
          <li key={item}>
            <span>{item}</span>
            <span className={styles.amount}>{amount}</span>
            <span className={styles.state} data-state={state}>
              {state}
            </span>
          </li>
        ))}
      </ul>
      <figcaption className={`${styles.cardFoot} ${styles.facts}`}>
        <span>
          {[
            '$1,420 paid',
            '$120 due Friday',
            '$860 left',
            'Example budget',
          ].map((fact) => (
            <span key={fact}>{fact}</span>
          ))}
        </span>
      </figcaption>
    </figure>
  );
}

const platformIcons = [
  { id: 'instagram', name: 'Instagram' },
  { id: 'whatsapp', name: 'WhatsApp' },
  { id: 'x', name: 'X' },
  { id: 'youtube', name: 'YouTube' },
  { id: 'linkedin', name: 'LinkedIn' },
  { id: 'discord', name: 'Discord' },
  { id: 'slack', name: 'Slack' },
  { id: 'tiktok', name: 'TikTok' },
] as const;

function PlatformIcon({ id, size = 20 }: { id: string; size?: number }) {
  const platform = platformIcons.find((item) => item.id === id)!;
  return (
    <picture className={styles.platformIcon}>
      {/* oxlint-disable-next-line next/no-img-element */}
      <img
        src={`/landing/platform-icons/${id}.svg`}
        alt={platform.name}
        width={size}
        height={size}
        loading="lazy"
        draggable={false}
      />
    </picture>
  );
}

export function ShareFanout({ className, style }: Placement) {
  const tooltipId = useId();
  const [selected, setSelected] = useState<string[]>(['instagram', 'linkedin']);
  return (
    <div
      className={`${styles.window} ${styles.share} ${className ?? ''}`}
      style={style}
    >
      <h3>Where should this go?</h3>
      <ul className={styles.platforms} aria-label="Choose example accounts">
        {platformIcons.map(({ id, name }) => (
          <li key={id}>
            <button
              type="button"
              aria-label={name}
              aria-describedby={`${tooltipId}-${id}`}
              aria-pressed={selected.includes(id)}
              onFocus={(event) => revealChoice(event.currentTarget)}
              onClick={() =>
                setSelected((current) =>
                  current.includes(id)
                    ? current.filter((item) => item !== id)
                    : [...current, id],
                )
              }
            >
              <PlatformIcon id={id} size={22} />
              {selected.includes(id) && (
                <span className={styles.platformCheck} aria-hidden="true">
                  <Check size={12} strokeWidth={2.5} />
                </span>
              )}
              <span
                id={`${tooltipId}-${id}`}
                role="tooltip"
                className={styles.platformTooltip}
              >
                {name}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

const guests = [
  { name: 'Maya Chen', party: 2, status: 'Going' },
  { name: 'Elliot Brooks', party: 1, status: 'Going' },
  { name: 'Samira Patel', party: 3, status: 'Going' },
  { name: 'Jonah Reyes', party: 1, status: 'Waitlist' },
];

export function RsvpPhone() {
  return (
    <div className={styles.rsvp}>
      <figure
        className={styles.phone}
        aria-label="Example RSVP page on a phone"
      >
        <div className={styles.phoneScreen}>
          <span className={styles.rsvpCover}>
            <PosterImage id="club-fair" sizes="220px" />
          </span>
          <div className={styles.rsvpBody}>
            <strong>Student Club Fair</strong>
            <span>
              <CalendarDays size={14} strokeWidth={1.7} aria-hidden="true" />
              {'Tue 27 Oct ·\u00a011:00 AM'}
            </span>
            <span>
              <MapPin size={14} strokeWidth={1.7} aria-hidden="true" />
              Main Quad
            </span>
            <span className={styles.reserve} aria-hidden="true">
              Register
            </span>
          </div>
        </div>
      </figure>
      <figure
        className={`${styles.window} ${styles.card} ${styles.guestCard}`}
        aria-label="Example guest list"
      >
        <div className={styles.cardHead}>
          <strong>Guests</strong>
          <span>132 going</span>
        </div>
        <ul className={styles.rows}>
          {guests.map((guest) => (
            <li key={guest.name}>
              <span className={styles.initial} aria-hidden="true">
                {guest.name[0]}
              </span>
              <span>{guest.name}</span>
              <span className={styles.state} data-state={guest.status}>
                {guest.status}
              </span>
            </li>
          ))}
        </ul>
      </figure>
    </div>
  );
}

/* Arrive: the precise-place picker at building zoom, pinned on the side door. */
const blocks = [
  'M18 0H128V26H18Z',
  'M146 0H240V30H146Z',
  'M282 0H398V24H282Z',
  'M414 0H510V28H414Z',
  'M396 62H510V106H396Z',
  'M548 62H600V138H548Z',
  'M548 154H600V262H548Z',
  'M548 334H600V400H548Z',
  'M16 336H112V400H16Z',
  'M126 332H240V384H190V400H126Z',
  'M282 336H372V400H282Z',
  'M388 332H510V382H388Z',
];
const trees: [number, number, number][] = [
  [20, 70, 7],
  [38, 64, 6],
  [58, 72, 7],
  [210, 66, 7],
  [230, 76, 6],
  [16, 270, 7],
  [34, 280, 6],
  [214, 284, 6],
  [232, 270, 7],
  [140, 286, 6],
  [300, 278, 5],
  [330, 282, 5],
  [420, 280, 5],
  [446, 278, 5],
];

function StreetMap() {
  return (
    <svg className={styles.streetMap} viewBox="0 0 600 400" aria-hidden="true">
      <rect className={styles.land} width="600" height="400" />
      <path className={styles.park} d="M0 56H246V294H0Z" />
      <path
        className={styles.footpath}
        d="M0 236C70 226 120 196 160 160S220 104 246 98"
      />
      <path className={styles.footpath} d="M124 56C116 120 118 220 132 294" />
      <ellipse className={styles.water} cx="66" cy="132" rx="34" ry="19" />
      {trees.map(([x, y, r]) => (
        <circle key={`${x}-${y}`} className={styles.tree} cx={x} cy={y} r={r} />
      ))}
      <path className={styles.plaza} d="M290 266H462V294H290Z" />
      <g className={styles.casing}>
        <path d="M0 311H600" strokeWidth="24" />
        <path d="M0 43H600" strokeWidth="16" />
        <path d="M260 0V400" strokeWidth="18" />
        <path d="M529 0V400" strokeWidth="16" />
      </g>
      <g className={styles.road}>
        <path d="M0 311H600" strokeWidth="22" />
        <path d="M0 43H600" strokeWidth="14" />
        <path d="M260 0V400" strokeWidth="16" />
        <path d="M529 0V400" strokeWidth="14" />
      </g>
      <path className={styles.zebra} d="M252 291H268" strokeWidth="9" />
      {blocks.map((d) => (
        <path key={d} className={styles.building} d={d} />
      ))}
      <path
        className={styles.venue}
        d="M282 74H380V120H470V150H504V240H470V262H282Z"
      />
      <rect
        className={styles.door}
        x="278"
        y="188"
        width="5"
        height="16"
        rx="1"
      />
      <path
        className={styles.racks}
        d="M276 212h4M276 217h4M276 222h4M276 227h4"
      />
      <path className={styles.route} d="M196 297H271V196H279" />
      <g transform="translate(196 297)">
        <circle className={styles.stop} r="7" />
        <rect x="-3.2" y="-3.4" width="6.4" height="5.4" rx="1.2" fill="#fff" />
        <circle cx="-1.6" cy="3" r="0.9" fill="#fff" />
        <circle cx="1.6" cy="3" r="0.9" fill="#fff" />
      </g>
      <g className={styles.labels}>
        <text x="96" y="315">
          College Ave
        </text>
        <text x="314" y="47">
          Mercer St
        </text>
        <text transform="translate(264 236) rotate(-90)">Blake St</text>
        <text transform="translate(533 230) rotate(-90)">Hale St</text>
        <text className={styles.parkLabel} x="148" y="214">
          Union Lawn
        </text>
        <text className={styles.venueLabel} x="296" y="232">
          <tspan x="296">Student</tspan>
          <tspan x="296" dy="16">
            Union
          </tspan>
        </text>
      </g>
    </svg>
  );
}

export function EntranceMap() {
  return (
    <figure
      className={`${styles.window} ${styles.picker}`}
      aria-label="Example precise pin: the Student Union side entrance on Blake St, next to the bike racks, with a walking route from the bus stop."
    >
      <div className={styles.pickerHead} aria-hidden="true">
        <MapPin size={15} strokeWidth={1.8} />
        <span>Student Union, 210 Blake St</span>
        <span className={styles.segmented}>
          <span data-on>2D</span>
          <span>3D</span>
        </span>
      </div>
      <div className={styles.mapArea} aria-hidden="true">
        <StreetMap />
        <span className={styles.pinAt}>
          <svg className={styles.pin} viewBox="-15 -38 30 42">
            <ellipse cx="0" cy="1" rx="6" ry="2.4" fill="#0003" />
            <path
              d="M0 0C-4 -9 -12 -14 -12 -24A12 12 0 1 1 12 -24C12 -14 4 -9 0 0Z"
              fill="#5266eb"
              stroke="#fff"
              strokeWidth="2"
            />
            <circle cx="0" cy="-24" r="4.4" fill="#fff" />
          </svg>
          <span className={styles.pinLabel}>
            <strong>Side entrance</strong>
            Blake St, next to the bike racks
          </span>
        </span>
        <span className={styles.recenter}>
          <LocateFixed size={15} strokeWidth={1.8} />
          Recenter
        </span>
      </div>
    </figure>
  );
}

/* Host: a guest's ticket and the host's check-in, in a short loop. The code
   is a real QR code for the payload below, in Irsal's ticket format. */
const TICKET_PAYLOAD = 'irsal-ticket:5f0c2a1e-9b7d-4e3a-8c61-2d4f7a9b0e13';
const TICKET_SIZE = 33;
const TICKET_PATH =
  'M0 0h7v1H0zM8 0h2v1H8zM13 0h1v1H13zM15 0h1v1H15zM18 0h1v1H18zM20 0h1v1H20zM22 0h3v1H22zM26 0h7v1H26zM0 1h1v1H0zM6 1h1v1H6zM10 1h2v1H10zM13 1h2v1H13zM16 1h1v1H16zM18 1h2v1H18zM21 1h1v1H21zM24 1h1v1H24zM26 1h1v1H26zM32 1h1v1H32zM0 2h1v1H0zM2 2h3v1H2zM6 2h1v1H6zM9 2h4v1H9zM14 2h2v1H14zM17 2h2v1H17zM20 2h3v1H20zM26 2h1v1H26zM28 2h3v1H28zM32 2h1v1H32zM0 3h1v1H0zM2 3h3v1H2zM6 3h1v1H6zM8 3h1v1H8zM12 3h1v1H12zM15 3h3v1H15zM22 3h1v1H22zM26 3h1v1H26zM28 3h3v1H28zM32 3h1v1H32zM0 4h1v1H0zM2 4h3v1H2zM6 4h1v1H6zM8 4h2v1H8zM11 4h1v1H11zM13 4h1v1H13zM16 4h2v1H16zM19 4h1v1H19zM22 4h2v1H22zM26 4h1v1H26zM28 4h3v1H28zM32 4h1v1H32zM0 5h1v1H0zM6 5h1v1H6zM8 5h1v1H8zM11 5h1v1H11zM14 5h2v1H14zM20 5h1v1H20zM22 5h1v1H22zM26 5h1v1H26zM32 5h1v1H32zM0 6h7v1H0zM8 6h1v1H8zM10 6h1v1H10zM12 6h1v1H12zM14 6h1v1H14zM16 6h1v1H16zM18 6h1v1H18zM20 6h1v1H20zM22 6h1v1H22zM24 6h1v1H24zM26 6h7v1H26zM8 7h1v1H8zM12 7h1v1H12zM14 7h1v1H14zM17 7h5v1H17zM23 7h1v1H23zM0 8h1v1H0zM4 8h1v1H4zM6 8h6v1H6zM15 8h1v1H15zM17 8h2v1H17zM20 8h4v1H20zM25 8h5v1H25zM32 8h1v1H32zM0 9h3v1H0zM5 9h1v1H5zM12 9h1v1H12zM14 9h4v1H14zM23 9h3v1H23zM27 9h1v1H27zM30 9h2v1H30zM1 10h7v1H1zM9 10h1v1H9zM11 10h1v1H11zM13 10h4v1H13zM18 10h1v1H18zM20 10h4v1H20zM25 10h1v1H25zM27 10h5v1H27zM1 11h1v1H1zM4 11h1v1H4zM10 11h4v1H10zM15 11h1v1H15zM21 11h4v1H21zM28 11h1v1H28zM0 12h1v1H0zM2 12h3v1H2zM6 12h3v1H6zM11 12h1v1H11zM13 12h1v1H13zM16 12h1v1H16zM19 12h1v1H19zM21 12h2v1H21zM25 12h2v1H25zM28 12h2v1H28zM31 12h1v1H31zM3 13h3v1H3zM13 13h2v1H13zM17 13h4v1H17zM23 13h2v1H23zM27 13h1v1H27zM30 13h1v1H30zM4 14h1v1H4zM6 14h6v1H6zM13 14h3v1H13zM17 14h1v1H17zM20 14h1v1H20zM23 14h2v1H23zM26 14h2v1H26zM30 14h2v1H30zM0 15h3v1H0zM7 15h2v1H7zM10 15h1v1H10zM14 15h5v1H14zM21 15h3v1H21zM25 15h1v1H25zM27 15h3v1H27zM31 15h1v1H31zM0 16h1v1H0zM2 16h2v1H2zM6 16h2v1H6zM9 16h1v1H9zM13 16h1v1H13zM16 16h2v1H16zM19 16h1v1H19zM21 16h1v1H21zM26 16h4v1H26zM31 16h1v1H31zM0 17h1v1H0zM4 17h2v1H4zM7 17h2v1H7zM10 17h2v1H10zM14 17h2v1H14zM18 17h1v1H18zM20 17h1v1H20zM22 17h2v1H22zM25 17h1v1H25zM27 17h1v1H27zM30 17h1v1H30zM1 18h4v1H1zM6 18h7v1H6zM14 18h2v1H14zM17 18h1v1H17zM20 18h2v1H20zM23 18h3v1H23zM28 18h1v1H28zM30 18h1v1H30zM1 19h1v1H1zM4 19h1v1H4zM7 19h7v1H7zM15 19h1v1H15zM17 19h2v1H17zM21 19h1v1H21zM23 19h2v1H23zM31 19h1v1H31zM0 20h2v1H0zM3 20h2v1H3zM6 20h1v1H6zM9 20h1v1H9zM11 20h1v1H11zM15 20h1v1H15zM18 20h4v1H18zM24 20h1v1H24zM26 20h3v1H26zM0 21h3v1H0zM7 21h2v1H7zM12 21h3v1H12zM16 21h1v1H16zM19 21h1v1H19zM22 21h2v1H22zM25 21h1v1H25zM29 21h3v1H29zM2 22h1v1H2zM4 22h5v1H4zM10 22h1v1H10zM12 22h1v1H12zM14 22h1v1H14zM16 22h1v1H16zM19 22h1v1H19zM21 22h4v1H21zM28 22h4v1H28zM2 23h4v1H2zM7 23h8v1H7zM17 23h1v1H17zM19 23h4v1H19zM24 23h3v1H24zM29 23h1v1H29zM31 23h1v1H31zM0 24h2v1H0zM4 24h4v1H4zM13 24h3v1H13zM17 24h2v1H17zM20 24h3v1H20zM24 24h6v1H24zM31 24h2v1H31zM8 25h1v1H8zM10 25h1v1H10zM13 25h1v1H13zM15 25h1v1H15zM17 25h1v1H17zM24 25h1v1H24zM28 25h1v1H28zM30 25h2v1H30zM0 26h7v1H0zM8 26h2v1H8zM12 26h1v1H12zM14 26h3v1H14zM18 26h1v1H18zM21 26h2v1H21zM24 26h1v1H24zM26 26h1v1H26zM28 26h1v1H28zM0 27h1v1H0zM6 27h1v1H6zM9 27h1v1H9zM11 27h3v1H11zM15 27h1v1H15zM19 27h1v1H19zM21 27h1v1H21zM24 27h1v1H24zM28 27h1v1H28zM31 27h1v1H31zM0 28h1v1H0zM2 28h3v1H2zM6 28h1v1H6zM8 28h2v1H8zM11 28h2v1H11zM16 28h1v1H16zM19 28h3v1H19zM24 28h5v1H24zM31 28h2v1H31zM0 29h1v1H0zM2 29h3v1H2zM6 29h1v1H6zM9 29h2v1H9zM18 29h3v1H18zM22 29h2v1H22zM26 29h1v1H26zM28 29h1v1H28zM30 29h1v1H30zM0 30h1v1H0zM2 30h3v1H2zM6 30h1v1H6zM10 30h1v1H10zM13 30h3v1H13zM18 30h1v1H18zM20 30h1v1H20zM22 30h3v1H22zM26 30h3v1H26zM0 31h1v1H0zM6 31h1v1H6zM9 31h3v1H9zM13 31h7v1H13zM21 31h1v1H21zM24 31h2v1H24zM27 31h3v1H27zM0 32h7v1H0zM8 32h1v1H8zM12 32h2v1H12zM17 32h1v1H17zM19 32h1v1H19zM21 32h1v1H21zM24 32h2v1H24zM27 32h2v1H27zM32 32h1v1H32z';

/* The guest's ticket arrives, the host's scan finds it, Check in is
   pressed, and the sheet confirms. */
const checkInSteps = [1100, 1700, 500, 3600] as const;

export function CheckInScene({
  toggleClassName,
}: {
  toggleClassName?: string;
}) {
  const { ref, step, moving, held, paused, setPaused } =
    useLoop<HTMLDivElement>(checkInSteps);
  const found = step >= 1;
  const admitted = step >= 3;
  const arrived = admitted ? 118 : 117;
  return (
    <div
      ref={ref}
      className={styles.checkInScene}
      data-step={step}
      data-paused={held || undefined}
    >
      <figure
        className={`${styles.window} ${styles.ticket}`}
        aria-label="Example ticket for Welcome Back Night: Maya Chen, general admission, with its admission QR code."
      >
        <div className={styles.ticketEvent}>
          <strong>Welcome Back Night</strong>
          <span>{'Fri 30 Oct ·\u00a07:00 PM'}</span>
          <span>Student Union Courtyard</span>
        </div>
        <div className={styles.ticketGuest}>
          <span className={styles.ticketCode}>
            <svg
              viewBox={`-2 -2 ${TICKET_SIZE + 4} ${TICKET_SIZE + 4}`}
              aria-hidden="true"
              data-payload={TICKET_PAYLOAD}
            >
              <rect
                x="-2"
                y="-2"
                width={TICKET_SIZE + 4}
                height={TICKET_SIZE + 4}
                fill="#fff"
              />
              <path d={TICKET_PATH} fill="#111" />
            </svg>
          </span>
          <span className={styles.ticketName}>
            <strong>Maya Chen</strong>
            General admission
          </span>
        </div>
      </figure>
      <figure
        className={`${styles.window} ${styles.checkIn}`}
        data-pending={!found || undefined}
        aria-label="Example check-in: Maya Chen, general admission, checked in now by Sam; 118 of 132 guests checked in."
      >
        <span className={styles.sheetX} aria-hidden="true">
          <X />
        </span>
        <span
          className={styles.guestMark}
          data-in={admitted || undefined}
          aria-hidden="true"
        >
          {admitted ? <SuccessCheck size={56} /> : 'MC'}
        </span>
        <strong>Maya Chen</strong>
        <span className={styles.guestFacts}>
          <span>General admission</span>
          <span>Registered 14 October</span>
        </span>
        {admitted && (
          <span className={styles.admittedLine}>
            {'Checked in ·\u00a0Now ·\u00a0By Sam'}
          </span>
        )}
        <span
          className={styles.admit}
          data-pressing={step === 2 || undefined}
          data-done={admitted || undefined}
          aria-hidden="true"
        >
          {admitted ? (
            'Undo check in'
          ) : (
            <>
              <Check />
              Check in
            </>
          )}
        </span>
        <span className={styles.arrivals} aria-hidden="true">
          <span className={styles.bar}>
            <span style={{ width: `${(arrived / 132) * 100}%` }} />
          </span>
          {arrived} of 132 checked in
        </span>
      </figure>
      {moving && (
        <LoopToggle
          paused={paused}
          onChange={setPaused}
          className={toggleClassName}
        />
      )}
    </div>
  );
}

/* Create: one sentence in, a finished poster out, then a story size. */
const createSteps = [1400, 1700, 2400, 1700, 3600] as const;

function ToolRow({
  label,
  working,
  done,
}: {
  label: string;
  working: boolean;
  done: boolean;
}) {
  return (
    <span className={styles.toolRow}>
      <ImageIcon aria-hidden="true" />
      <span className={working ? styles.shimmer : undefined}>{label}</span>
      <span className={styles.toolStatus}>
        {done ? 'Completed' : 'Working'}
      </span>
      <ChevronDown className={styles.disclosure} aria-hidden="true" />
    </span>
  );
}

export function CreateScene({
  className,
  style,
  toggleClassName,
}: Placement & { toggleClassName?: string }) {
  const { ref, step, moving, held, paused, setPaused } =
    useLoop<HTMLElement>(createSteps);
  return (
    <>
      <figure
        ref={ref}
        data-fill
        className={`${styles.window} ${styles.createScene} ${className ?? ''}`}
        style={style}
        aria-label="Example: “Your Move, a game night at The Common Room in Denver, Friday 23 Oct at 7” becomes a finished poster, then a story version."
        data-step={step}
        data-paused={held || undefined}
      >
        <div className={styles.chatHead} aria-hidden="true">
          <span>Your Move</span>
          <X />
        </div>
        <div className={styles.chatBody} aria-hidden="true">
          <p className={styles.userTurn}>
            Your Move, a game night at The Common Room in Denver, Friday 23 Oct
            at 7.
          </p>
          <div
            className={styles.assistantTurn}
            data-pending={step < 1 || undefined}
          >
            <div className={styles.runHeading}>
              {step === 1 ? (
                <LoaderCircle className={styles.spin} />
              ) : (
                <Check />
              )}
              <span>{step === 1 ? 'Working' : 'Completed'}</span>
            </div>
            <ToolRow
              label="Create poster"
              working={step === 1}
              done={step >= 2}
            />
            <span
              className={styles.created}
              data-pending={step < 2 || undefined}
            >
              <PosterImage id="game-night" sizes="160px" preload />
            </span>
          </div>
          <p className={styles.userTurn} data-pending={step < 3 || undefined}>
            Make a story version.
          </p>
          <div
            className={styles.assistantTurn}
            data-pending={step < 3 || undefined}
          >
            <div className={styles.runHeading}>
              {step === 3 ? (
                <LoaderCircle className={styles.spin} />
              ) : (
                <Check />
              )}
              <span>{step === 3 ? 'Working' : 'Completed'}</span>
            </div>
            <ToolRow
              label="Create story size"
              working={step === 3}
              done={step >= 4}
            />
            <span
              className={styles.created}
              data-pending={step < 4 || undefined}
            >
              <PosterImage
                id="game-night"
                format="story"
                sizes="110px"
                preload
              />
            </span>
          </div>
        </div>
        <div className={styles.chatComposer} aria-hidden="true">
          <span className={styles.chatAction}>
            <ImagePlus />
          </span>
          <span className={styles.chatField}>Ask Irsal…</span>
          <span className={styles.chatAction} data-mic>
            <Mic />
          </span>
          <span className={styles.chatSend}>
            <ArrowUp />
          </span>
        </div>
      </figure>
      {moving && (
        <LoopToggle
          paused={paused}
          onChange={setPaused}
          className={toggleClassName}
        />
      )}
    </>
  );
}

const views = [
  { platform: 'instagram', name: 'Instagram', value: 2410 },
  { platform: 'x', name: 'X', value: 1120 },
  { platform: 'linkedin', name: 'LinkedIn', value: 860 },
];

export function ResultsCard() {
  const max = Math.max(...views.map((item) => item.value));
  return (
    <figure
      className={`${styles.window} ${styles.card} ${styles.results}`}
      aria-label="Example results"
    >
      <div className={styles.cardHead}>
        <strong>Post views</strong>
        <span>Since Monday</span>
      </div>
      <ul className={styles.bars}>
        {views.map((item) => (
          <li key={item.platform}>
            <PlatformIcon id={item.platform} size={18} />
            <span className={styles.bar} aria-hidden="true">
              <span style={{ width: `${(item.value / max) * 100}%` }} />
            </span>
            <span className={styles.amount}>
              {item.value.toLocaleString('en-US')}
            </span>
          </li>
        ))}
      </ul>
      <div className={styles.split}>
        <span>
          <strong>132</strong>registered
        </span>
        <span>
          <strong>118</strong>checked in
        </span>
        <span>
          <strong>14</strong>no-shows
        </span>
      </div>
      <figcaption className={styles.cardFoot}>Example numbers</figcaption>
    </figure>
  );
}
