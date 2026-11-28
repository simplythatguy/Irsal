'use client';
import { useEffect, useState } from 'react';
import { CalendarDays, Check, Copy } from 'lucide-react';
import { ArrivalGuide } from './arrival-guide';
import type { PublicEvent, RsvpReceipt } from '@/lib/event-operations';
import { useEventDateLine } from '@/components/event-page/use-event-date-line';
import { wrapBeforeSeparators } from '@/lib/moment-label';
import { EventMoreMenu, type MoreMenuItem } from '@/components/event-page/event-more-menu';

/** "3152 ef4b … f07d": the code's start and end in groups of four, enough to recognise it. */
export function ticketCodeLabel(code: string) {
  const plain = code.replace(/-/g, '');
  if (plain.length <= 12) return plain.replace(/(.{4})(?=.)/g, '$1 ');
  return `${plain.slice(0, 4)} ${plain.slice(4, 8)} … ${plain.slice(-4)}`;
}

/**
 * The typed code, as a quiet row under the QR: grouped and shortened in tabular monospace, and
 * a tap copies the exact code the host's Find ticket accepts. The QR is the ticket; this row is
 * the fallback the guest can paste or read out. It is never a management link.
 */
function TicketCode({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <button
      type="button"
      className="public-ticket-code-row"
      title={code}
      aria-label={`Copy ticket code ${code}`}
      onClick={() => {
        void navigator.clipboard?.writeText(code).then(() => setCopied(true));
      }}
    >
      <span className="public-ticket-code-label">Ticket code</span>
      <span className="public-ticket-code-value" aria-hidden="true">
        {copied ? 'Copied' : ticketCodeLabel(code)}
      </span>
      {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
      <output className="public-sr-only">{copied ? 'Ticket code copied.' : ''}</output>
    </button>
  );
}

/**
 * A pass: the event, then the admission QR as the hero, the guest's name under it and the typed
 * code as one quiet copyable row. Directions and Add to calendar follow as outlined equals.
 */
export function AttendeeTicket({
  event,
  receipt,
  menuItems = [],
}: {
  event: PublicEvent;
  receipt: RsvpReceipt;
  menuItems?: MoreMenuItem[];
}) {
  const [qr, setQr] = useState<{ code: string; image: string } | null>(null);
  const [saving, setSaving] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    if (receipt.checkInCode)
      void import('qrcode')
        .then((qrcode) =>
          qrcode.toDataURL('irsal-ticket:' + receipt.checkInCode, {
            width: 240,
            margin: 2,
            errorCorrectionLevel: 'M',
          }),
        )
        .then((value) => {
          if (active) setQr({ code: receipt.checkInCode!, image: value });
        })
        .catch(() => {
          if (active) setQr(null);
        });
    return () => {
      active = false;
    };
  }, [receipt.checkInCode]);
  const admitted = receipt.status === 'going' && !!receipt.checkInCode;
  const items: MoreMenuItem[] = [
    ...(admitted
      ? [
          {
            label: saving ? 'Saving ticket…' : 'Save ticket image',
            disabled: saving,
            onSelect: () => {
              setSaving(true);
              setError('');
              void import('@/lib/ticket-image')
                .then((module) => module.downloadTicketImage(event, receipt))
                .catch((cause) => setError(cause.message))
                .finally(() => setSaving(false));
            },
          },
          { label: 'Print ticket', onSelect: () => window.print() },
        ]
      : []),
    ...menuItems,
  ];
  const dateLine = wrapBeforeSeparators(useEventDateLine(event));
  return (
    <article className="public-attendee-ticket" aria-label="Ticket">
      <header className="public-ticket-top">
        {event.cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={event.cover} alt="" />
        ) : (
          <span className="public-ticket-thumb" aria-hidden="true">
            <CalendarDays size={22} strokeWidth={1.5} />
          </span>
        )}
        <div className="public-ticket-facts">
          <strong>{event.title}</strong>
          {dateLine && <span>{dateLine}</span>}
          {event.venue && <span>{event.venue}</span>}
        </div>
        {/* The ticket's own options sit on its header, so Directions and Add to calendar split
            their row evenly at every width. */}
        {!!items.length && <EventMoreMenu items={items} label="Ticket options" className="ep-icon" />}
      </header>
      {admitted ? (
        <div className="public-ticket-admission">
          {/* A data URL generated locally; it contains no management capability. */}
          {qr && qr.code === receipt.checkInCode ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={qr.image} alt="Admission QR code" width={240} height={240} />
          ) : (
            <span className="public-ticket-qr-space" aria-hidden="true" />
          )}
          <Who receipt={receipt} />
          <TicketCode code={receipt.checkInCode!} />
        </div>
      ) : (
        <Who receipt={receipt} />
      )}
      {receipt.confirmationMessage && (
        <p className="public-ticket-message">{receipt.confirmationMessage}</p>
      )}
      {receipt.status !== 'cancelled' && (
        <ArrivalGuide event={event} onlineUrl={receipt.onlineUrl} />
      )}
      {error && (
        <p role="alert" className="public-event-error">
          {error}
        </p>
      )}
    </article>
  );
}

function Who({ receipt }: { receipt: RsvpReceipt }) {
  return (
    <p className="public-ticket-who">
      <span>
        {receipt.name} · {receipt.ticketName || 'General admission'}
      </span>
      {receipt.partySize > 1 && <span>Admits {receipt.partySize}</span>}
    </p>
  );
}
