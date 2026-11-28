'use client';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/client';
import {
  attendeeSessionsSchema,
  sessionTime,
  type AttendeeSessionsData,
  type SessionCapability,
  type SessionsPublicInput,
} from '@/lib/event-sessions';
import { LoadingIndicator } from '@/components/loading-indicator';
import styles from './event-sessions.module.css';
type Submission = Extract<SessionsPublicInput, { action: 'book' | 'cancel' }>;
export function AttendeeSessions(props: {
  slug: string;
  capability: SessionCapability;
}) {
  return (
    <Agenda
      key={props.slug + props.capability.kind + props.capability.manageToken}
      {...props}
    />
  );
}
function Agenda({
  slug,
  capability,
}: {
  slug: string;
  capability: SessionCapability;
}) {
  const endpoint =
    '/api/events/public/' + encodeURIComponent(slug) + '/sessions';
  const [agenda, setAgenda] = useState<AttendeeSessionsData | null>(null),
    [busy, setBusy] = useState(true),
    [error, setError] = useState(''),
    [status, setStatus] = useState('');
  const [ticketId, setTicketId] = useState(''),
    [pending, setPending] = useState<Submission | null>(null);
  const active = useRef(true),
    sequence = useRef(0),
    lock = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useEffect(() => {
    let current = true;
    const token = sequence.current;
    void api<{ agenda: unknown }>(endpoint, {
      method: 'POST',
      body: JSON.stringify({
        action: 'read',
        kind: capability.kind,
        manageToken: capability.manageToken,
      }),
    })
      .then((response) => {
        if (current && token === sequence.current)
          setAgenda(attendeeSessionsSchema.parse(response.agenda));
      })
      .catch((cause) => {
        if (current && token === sequence.current)
          setError(
            cause instanceof Error
              ? cause.message
              : 'Your agenda could not be loaded.',
          );
      })
      .finally(() => {
        if (current && token === sequence.current) setBusy(false);
      });
    return () => {
      current = false;
    };
  }, [endpoint, capability.kind, capability.manageToken]);
  async function request(input: SessionsPublicInput) {
    if (lock.current) return;
    lock.current = true;
    const token = ++sequence.current;
    setBusy(true);
    setError('');
    try {
      const response = await api<{ agenda: unknown; calendar: string | null }>(
        endpoint,
        { method: 'POST', body: JSON.stringify(input) },
      );
      const next = attendeeSessionsSchema.parse(response.agenda);
      if (!active.current || token !== sequence.current) return;
      setAgenda(next);
      if (input.action === 'book' || input.action === 'cancel') {
        setPending(null);
        setStatus(
          input.action === 'book'
            ? 'Session added to this ticket’s agenda.'
            : 'Session booking cancelled for this ticket.',
        );
      }
      if (input.action === 'calendar' && response.calendar) {
        const url = URL.createObjectURL(
          new Blob([response.calendar], {
            type: 'text/calendar;charset=utf-8',
          }),
        );
        const link = document.createElement('a');
        link.href = url;
        link.download = 'personal-agenda.ics';
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        setStatus(
          'Private agenda calendar downloaded. Download again after schedule changes.',
        );
      }
    } catch (cause) {
      if (!active.current || token !== sequence.current) return;
      setError(
        cause instanceof Error
          ? cause.message
          : 'The result could not be confirmed.',
      );
      if (
        cause instanceof Error &&
        'status' in cause &&
        typeof cause.status === 'number' &&
        cause.status >= 400 &&
        cause.status < 500 &&
        cause.status !== 429
      ) {
        setPending(null);
        if (cause.status === 403 || cause.status === 404) setAgenda(null);
      }
    } finally {
      lock.current = false;
      if (active.current && token === sequence.current) setBusy(false);
    }
  }
  const selected =
    agenda?.tickets.find(
      (ticket) => ticket.guestId + ':' + ticket.admissionId === ticketId,
    ) ?? agenda?.tickets[0];
  function submit(action: 'book' | 'cancel', sessionId: string) {
    if (!agenda || !selected || lock.current) return;
    const input: Submission = {
      action,
      ...capability,
      requestId: crypto.randomUUID(),
      publishedRevision: agenda.publishedRevision,
      sessionId,
      guestId: selected.guestId,
      admissionId: selected.admissionId,
    };
    setPending(input);
    void request(input);
  }
  if (agenda && !agenda.available && !agenda.legacyGroup && !pending && !error) return null;
  return (
    <section
      className={styles.root}
      aria-label="Personal session agenda"
      aria-busy={busy}
    >
      <header className={styles.header}>
        <h2>Sessions &amp; your agenda</h2>
        <button
          className={styles.secondary}
          type="button"
          disabled={busy || !!pending}
          onClick={() => void request({ action: 'read', ...capability })}
        >
          Refresh sessions
        </button>
      </header>
      {busy && !agenda && <LoadingIndicator label="Loading your agenda" />}
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      {pending && !busy && (
        <div className={styles.notice}>
          <p>
            The result is unconfirmed. Retry this exact request before changing
            your agenda.
          </p>
          <button
            type="button"
            className={styles.secondary}
            onClick={() => void request(pending)}
          >
            Retry exact request
          </button>
        </div>
      )}
      {agenda?.legacyGroup && (
        <p className={styles.notice}>
          This group RSVP has no individual admission identities. Personal
          session booking is unavailable for that group. Contact the organizer
          for individual tickets.
        </p>
      )}
      {agenda && !agenda.available && (
        <p>No reviewed session agenda is available.</p>
      )}
      {agenda?.available && (
        <>
          {!!agenda.tickets.length && (
            <label className={styles.field}>
              Ticket for this agenda
              <select
                value={
                  selected ? selected.guestId + ':' + selected.admissionId : ''
                }
                disabled={busy || !!pending}
                onChange={(e) => setTicketId(e.target.value)}
              >
                {agenda.tickets.map((ticket, index) => (
                  <option
                    key={ticket.guestId + ':' + ticket.admissionId}
                    value={ticket.guestId + ':' + ticket.admissionId}
                  >
                    {ticket.name} · {ticket.ticketName} · Ticket {index + 1}
                  </option>
                ))}
              </select>
            </label>
          )}
          <p className={styles.muted}>
            A booking reserves one place for the selected ticket. Overlapping
            bookings are blocked. No notifications are sent when the organizer
            updates session details.
          </p>
          {agenda.sessions.map((session) => {
            const booked =
              !!selected &&
              agenda.bookings.some(
                (b) =>
                  b.sessionId === session.id &&
                  b.guestId === selected.guestId &&
                  b.admissionId === selected.admissionId,
              );
            const full =
              session.capacity !== null && session.booked >= session.capacity;
            const started = session.started;
            return (
              <article className={styles.row} key={session.id}>
                <h3>{session.title}</h3>
                <p>{sessionTime(session)}</p>
                <p className={styles.muted}>
                  {[session.speaker, session.room].filter(Boolean).join(' · ')}
                </p>
                <p className={styles.muted}>
                  {booked
                    ? 'In this ticket’s agenda'
                    : full
                      ? 'Session full'
                      : started
                        ? 'Session started'
                        : session.capacity === null
                          ? 'Places available'
                          : session.capacity -
                            session.booked +
                            ' places available'}
                </p>
                <div>
                  {booked ? (
                    <button
                      type="button"
                      className={styles.secondary}
                      disabled={busy || !!pending}
                      onClick={() => submit('cancel', session.id)}
                    >
                      Cancel booking for {session.title}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={styles.primary}
                      disabled={
                        busy || !!pending || !selected || full || started
                      }
                      onClick={() => submit('book', session.id)}
                    >
                      Book {session.title}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
          <div>
            <button
              type="button"
              className={styles.secondary}
              disabled={busy || !!pending || !agenda.bookings.length}
              onClick={() =>
                void request({ action: 'calendar', ...capability })
              }
            >
              Download private agenda calendar
            </button>
          </div>
          <p className={styles.muted}>
            The calendar includes booked sessions for all tickets in this
            confirmation. It contains no management links. Refresh and download
            again after organizer changes.
          </p>
        </>
      )}
      <output className={styles.muted}>{status}</output>
    </section>
  );
}
