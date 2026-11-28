'use client';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/client';
import {
  eventSessionSchema,
  sessionsDraftSchema,
  sessionsHostWriteSchema,
  eventSessionsRecordSchema,
  sessionTime,
  type EventSession,
  type SessionsDraft,
  type SessionsHostWrite,
  type EventSessionsRecord,
} from '@/lib/event-sessions';
import {
  eventEndLocal,
  eventEndCandidates,
  resolveEventEnd,
} from '@/lib/event-management';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { LoadingIndicator } from '@/components/loading-indicator';
import { useReadCache } from './read-cache';
import styles from '../events/event-sessions.module.css';
import { DateField } from './date-field';

type Retained = {
  draft: SessionsDraft;
  baseRevision: number;
  edited: boolean;
  pending: SessionsHostWrite | null;
};
export function EventSessions(props: { eventId: string; archived?: boolean }) {
  return <Sessions key={props.eventId} {...props} />;
}
function Sessions({
  eventId,
  archived = false,
}: {
  eventId: string;
  archived?: boolean;
}) {
  const cache = useReadCache(),
    endpoint = '/api/events/' + encodeURIComponent(eventId) + '/sessions',
    stateKey = 'event-sessions-draft:' + eventId;
  const [record, setRecord] = useState<EventSessionsRecord | null>(
    () => cache.peek<EventSessionsRecord>(endpoint) ?? null,
  );
  const [retained, setRetained] = useState<Retained>(
    () =>
      cache.peekState<Retained>(stateKey) ?? {
        draft:
          cache.peek<EventSessionsRecord>(endpoint)?.draft ??
          sessionsDraftSchema.parse({}),
        pending: null,
        baseRevision: cache.peek<EventSessionsRecord>(endpoint)?.revision ?? 0,
        edited: false,
      },
  );
  const [busy, setBusy] = useState(!record),
    [error, setError] = useState(''),
    [status, setStatus] = useState('');
  const [review, setReview] = useState<SessionsHostWrite | null>(null),
    [editor, setEditor] = useState<EventSession | 'new' | null>(null);
  const active = useRef(true),
    sequence = useRef(0),
    lock = useRef(false),
    edited = useRef(retained.edited),
    retainedRef = useRef(retained);
  const draft = retained.draft;
  function retain(next: Retained) {
    retainedRef.current = next;
    edited.current = next.edited;
    cache.rememberState(stateKey, next);
    setRetained(next);
  }
  function change(next: SessionsDraft) {
    setReview(null);
    retain({ ...retainedRef.current, draft: next, edited: true });
  }
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useEffect(() => {
    let current = true;
    const token = sequence.current;
    void cache
      .read<unknown>(endpoint, (signal) => api(endpoint, { signal }), true)
      .then((raw) => {
        if (!current || token !== sequence.current) return;
        const next = eventSessionsRecordSchema.parse(raw);
        setRecord(next);
        if (!edited.current && !retainedRef.current.pending) {
          const value: Retained = {
            draft: next.draft,
            baseRevision: next.revision,
            edited: false,
            pending: null,
          };
          retainedRef.current = value;
          cache.rememberState(stateKey, value);
          setRetained(value);
        }
      })
      .catch((cause) => {
        if (current && token === sequence.current)
          setError(
            cause instanceof Error
              ? cause.message
              : 'The schedule could not be loaded.',
          );
      })
      .finally(() => {
        if (current && token === sequence.current) setBusy(false);
      });
    return () => {
      current = false;
    };
  }, [cache, endpoint, stateKey]);
  async function refresh() {
    if (lock.current) return;
    lock.current = true;
    const token = ++sequence.current;
    setBusy(true);
    setError('');
    setReview(null);
    try {
      const next = eventSessionsRecordSchema.parse(await api(endpoint));
      if (!active.current || token !== sequence.current) return;
      setRecord(next);
      cache.remember(endpoint, next);
      if (!edited.current && !retainedRef.current.pending)
        retain({
          draft: next.draft,
          baseRevision: next.revision,
          edited: false,
          pending: null,
        });
    } catch (cause) {
      if (active.current && token === sequence.current)
        setError(
          cause instanceof Error
            ? cause.message
            : 'The schedule could not be loaded.',
        );
    } finally {
      lock.current = false;
      if (active.current && token === sequence.current) setBusy(false);
    }
  }
  async function write(input: SessionsHostWrite) {
    if (lock.current || archived) return;
    lock.current = true;
    const token = ++sequence.current;
    retain({ ...retainedRef.current, pending: input });
    setBusy(true);
    setError('');
    setReview(null);
    try {
      const next = eventSessionsRecordSchema.parse(
        await api(endpoint, { method: 'PUT', body: JSON.stringify(input) }),
      );
      cache.remember(endpoint, next);
      cache.rememberState(stateKey, {
        draft: next.draft,
        baseRevision: next.revision,
        edited: false,
        pending: null,
      });
      if (!active.current || token !== sequence.current) return;
      setRecord(next);
      retain({
        draft: next.draft,
        baseRevision: next.revision,
        edited: false,
        pending: null,
      });
      setStatus(
        input.action === 'save'
          ? 'Private schedule saved. Attendees still see the reviewed schedule.'
          : 'Reviewed schedule published. Existing bookings are retained. No notifications were sent.',
      );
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
      )
        retain({ ...retainedRef.current, pending: null });
    } finally {
      lock.current = false;
      if (active.current && token === sequence.current) setBusy(false);
    }
  }
  function prepare(action: 'save' | 'publish') {
    if (!record) return;
    if (retained.baseRevision !== record.revision) {
      setError(
        'The saved schedule changed while you were editing. Your draft is kept. Discard draft changes to load the latest saved schedule before editing again.',
      );
      return;
    }
    const parsed = sessionsHostWriteSchema.safeParse({
      action,
      requestId: crypto.randomUUID(),
      revision: retained.baseRevision,
      draft,
    });
    if (!parsed.success) {
      setError(
        parsed.error.issues[0]?.message ?? 'Review the schedule fields.',
      );
      return;
    }
    if (action === 'publish') setReview(parsed.data);
    else void write(parsed.data);
  }
  async function discardDraft() {
    if (lock.current || retainedRef.current.pending) return;
    lock.current = true;
    const token = ++sequence.current;
    setBusy(true);
    setError('');
    setReview(null);
    try {
      const next = eventSessionsRecordSchema.parse(await api(endpoint));
      if (!active.current || token !== sequence.current) return;
      cache.remember(endpoint, next);
      setRecord(next);
      retain({
        draft: next.draft,
        baseRevision: next.revision,
        edited: false,
        pending: null,
      });
      setStatus('Draft changes discarded. Latest saved schedule loaded.');
    } catch (cause) {
      if (active.current && token === sequence.current)
        setError(
          cause instanceof Error
            ? cause.message
            : 'The latest saved schedule could not be loaded. Your draft is kept.',
        );
    } finally {
      lock.current = false;
      if (active.current && token === sequence.current) setBusy(false);
    }
  }
  const frozen = busy || archived || !!retained.pending;
  const stale = !!record && retained.baseRevision !== record.revision;
  const saved =
    !!record &&
    !stale &&
    JSON.stringify(draft) === JSON.stringify(record.draft) &&
    record.revision > 0;
  return (
    <section
      className={styles.root + ' v2m-section'}
      aria-label="Event sessions"
      aria-busy={busy}
    >
      <header className={styles.header + ' v2m-section-head'}>
        <h2>Sessions</h2>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Refresh sessions"
          title="Refresh sessions"
          disabled={busy || !!retained.pending}
          onClick={() => void refresh()}
        >
          <RefreshCw size={16} className={busy ? 'animate-spin' : ''} />
        </Button>
      </header>
      {busy && !record && <LoadingIndicator label="Loading sessions" />}
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      {stale && !retained.pending && !error && (
        <p className={styles.notice}>
          The saved schedule changed while you were editing. Your draft is kept.
          Discard draft changes to load the latest saved schedule.
        </p>
      )}
      {record && retained.edited && (
        <div>
          <Button
            variant="outline"
            disabled={busy || !!retained.pending}
            onClick={() => void discardDraft()}
          >
            Discard draft changes
          </Button>
        </div>
      )}
      {archived && (
        <p className={styles.notice}>
          Restore this event before editing sessions.
        </p>
      )}
      {retained.pending && !busy && (
        <div className={styles.notice}>
          <p>The result is unconfirmed. Retry the exact saved request.</p>
          <Button
            variant="outline"
            onClick={() => {
              if (retained.pending) void write(retained.pending);
            }}
          >
            Retry exact request
          </Button>
        </div>
      )}
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={draft.enabled}
          disabled={frozen}
          onChange={(e) => change({ ...draft, enabled: e.target.checked })}
        />
        Enable attendee agenda
      </label>
      <label htmlFor="event-agenda-expiry" className={styles.field}>
        Agenda expiry (UTC)
        <DateField id="event-agenda-expiry"
          mode="datetime"
          label="Agenda expiry (UTC)"
          optional
          value={draft.expiresAt?.slice(0, 16) ?? ''}
          disabled={frozen}
          onValueChange={(value) => change({
              ...draft,
              expiresAt: value
                ? new Date(value + 'Z').toISOString()
                : null,
            })}
        />
      </label>
      <p className={styles.muted}>
        Only confirmed tickets can book. Legacy group RSVPs without individual
        tickets cannot book sessions.
      </p>
      {!draft.sessions.length && <p>No sessions added.</p>}
      {draft.sessions.map((session) => (
        <article className={styles.row} key={session.id}>
          <h2>{session.title}</h2>
          <p>{sessionTime(session)}</p>
          <p className={styles.muted}>
            {[session.speaker, session.room].filter(Boolean).join(' · ')}
          </p>
          <p className={styles.muted}>
            {record?.counts.find((count) => count.sessionId === session.id)
              ?.booked ?? 0}{' '}
            booked
            {session.capacity === null
              ? ' · No capacity limit'
              : ' · Capacity ' + session.capacity}
          </p>
          <div className={styles.actions}>
            <Button
              variant="outline"
              disabled={frozen}
              onClick={() => setEditor(session)}
              aria-label={'Edit ' + session.title}
            >
              Edit session
            </Button>
            <Button
              variant="ghost"
              disabled={frozen}
              onClick={() =>
                change({
                  ...draft,
                  sessions: draft.sessions.filter(
                    (row) => row.id !== session.id,
                  ),
                })
              }
            >
              Remove from draft
            </Button>
          </div>
        </article>
      ))}
      <div className={styles.actions}>
        <Button
          variant="outline"
          disabled={frozen || draft.sessions.length >= 80}
          onClick={() => setEditor('new')}
        >
          Add session
        </Button>
        <Button variant="outline" disabled={frozen || !record} onClick={() => prepare('save')}>
          Save schedule draft
        </Button>
        <Button
          variant="outline"
          disabled={frozen || !saved}
          onClick={() => prepare('publish')}
        >
          Review publication
        </Button>
      </div>
      <p className={styles.muted}>
        Booked sessions cannot be removed, rescheduled or reduced below their
        booking count. Title, room and speaker changes require publication. No
        attendee notifications are sent.
      </p>
      <output className={styles.muted}>{status}</output>
      <Dialog
        open={!!review}
        onOpenChange={(open) => {
          if (!open) setReview(null);
        }}
      >
        <DialogContent className={`${styles.dialog} event-reviewed-dialog`}>
          <DialogHeader>
            <DialogTitle>Publish reviewed sessions?</DialogTitle>
            <DialogDescription>
              Attendees will see these exact details. Existing bookings stay in
              place. No notifications will be sent.
            </DialogDescription>
          </DialogHeader>
          {review && (
            <div className={styles.root}>
              <div className={styles.review}>
                <p>
                  {review.draft.enabled
                    ? 'Attendee agenda enabled'
                    : 'Attendee agenda hidden'}
                </p>
                <p>Expiry: {review.draft.expiresAt ?? 'None'}</p>
                {review.draft.sessions.map((s) => (
                  <div className={styles.row} key={s.id}>
                    <h2>{s.title}</h2>
                    <p>{sessionTime(s)}</p>
                    <p>{[s.speaker, s.room].filter(Boolean).join(' · ')}</p>
                    <p>
                      {s.capacity === null
                        ? 'No capacity limit'
                        : 'Capacity ' + s.capacity}
                    </p>
                  </div>
                ))}
              </div>
              <div className={styles.actions}>
                <Button variant="outline" onClick={() => setReview(null)}>
                  Back
                </Button>
                <Button onClick={() => void write(review)}>
                  Publish sessions
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
      {editor && (
        <SessionEditor
          session={editor === 'new' ? null : editor}
          onClose={() => setEditor(null)}
          onSave={(session) => {
            change({
              ...draft,
              sessions:
                editor === 'new'
                  ? [...draft.sessions, session]
                  : draft.sessions.map((row) =>
                      row.id === session.id ? session : row,
                    ),
            });
            setEditor(null);
          }}
        />
      )}
    </section>
  );
}
function SessionEditor({
  session,
  onClose,
  onSave,
}: {
  session: EventSession | null;
  onClose: () => void;
  onSave: (session: EventSession) => void;
}) {
  const [title, setTitle] = useState(session?.title ?? ''),
    [speaker, setSpeaker] = useState(session?.speaker ?? ''),
    [room, setRoom] = useState(session?.room ?? '');
  const [zone, setZone] = useState(session?.timeZone ?? 'UTC'),
    [start, setStart] = useState(
      session
        ? eventEndLocal(session.startsAt, session.timeZone).slice(0, 16)
        : '',
    ),
    [end, setEnd] = useState(
      session
        ? eventEndLocal(session.endsAt, session.timeZone).slice(0, 16)
        : '',
    );
  const [startOccurrence, setStartOccurrence] = useState(
    session?.startsAt ?? '',
  );
  const [endOccurrence, setEndOccurrence] = useState(session?.endsAt ?? '');
  function occurrences(local: string) {
    try {
      return eventEndCandidates(local, zone);
    } catch {
      return [];
    }
  }
  const startCandidates = occurrences(start),
    endCandidates = occurrences(end);
  const [capacity, setCapacity] = useState(session?.capacity?.toString() ?? ''),
    [error, setError] = useState('');
  function submit(event: { preventDefault(): void }) {
    event.preventDefault();
    try {
      onSave(
        eventSessionSchema.parse({
          id: session?.id ?? crypto.randomUUID(),
          title,
          speaker,
          room,
          startsAt: resolveEventEnd(start, zone, startOccurrence),
          endsAt: resolveEventEnd(end, zone, endOccurrence),
          timeZone: zone,
          capacity: capacity ? Number(capacity) : null,
        }),
      );
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Review the session fields.',
      );
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className={`${styles.dialog} event-reviewed-dialog`}>
        <DialogHeader>
          <DialogTitle>{session ? 'Edit session' : 'Add session'}</DialogTitle>
          <DialogDescription>
            Dates and times use the named time zone. Save the draft and review
            before publishing.
          </DialogDescription>
        </DialogHeader>
        <form className={styles.root} onSubmit={submit}>
          {error && (
            <p role="alert" className={styles.error}>
              {error}
            </p>
          )}
          <label className={styles.field}>
            Session title
            <input
              required
              maxLength={160}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <div className={styles.grid}>
            <label className={styles.field}>
              Speaker
              <input
                maxLength={160}
                value={speaker}
                onChange={(e) => setSpeaker(e.target.value)}
              />
            </label>
            <label className={styles.field}>
              Room
              <input
                maxLength={160}
                value={room}
                onChange={(e) => setRoom(e.target.value)}
              />
            </label>
            <label htmlFor="event-session-start" className={styles.field}>
              Session start
              <DateField id="event-session-start"
                mode="datetime"
                label="Session start"
                value={start}
                onValueChange={(value) => {
                  setStart(value);
                  setStartOccurrence('');
                }}
              />
            </label>
            <label htmlFor="event-session-end" className={styles.field}>
              Session end
              <DateField id="event-session-end"
                mode="datetime"
                label="Session end"
                value={end}
                onValueChange={(value) => {
                  setEnd(value);
                  setEndOccurrence('');
                }}
              />
            </label>
            <label className={styles.field}>
              Session time zone
              <input
                required
                maxLength={100}
                value={zone}
                onChange={(e) => setZone(e.target.value)}
              />
            </label>
            {startCandidates.length > 1 && (
              <label className={styles.field}>
                Start occurrence
                <select
                  required
                  value={startOccurrence}
                  onChange={(e) => setStartOccurrence(e.target.value)}
                >
                  <option value="">Choose an occurrence</option>
                  {startCandidates.map((instant, index) => (
                    <option key={instant} value={instant}>
                      {index === 0 ? 'First' : 'Second'} · {instant}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {endCandidates.length > 1 && (
              <label className={styles.field}>
                End occurrence
                <select
                  required
                  value={endOccurrence}
                  onChange={(e) => setEndOccurrence(e.target.value)}
                >
                  <option value="">Choose an occurrence</option>
                  {endCandidates.map((instant, index) => (
                    <option key={instant} value={instant}>
                      {index === 0 ? 'First' : 'Second'} · {instant}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className={styles.field}>
              Capacity (blank for no limit)
              <input
                type="number"
                min="1"
                max="100000"
                value={capacity}
                onChange={(e) => setCapacity(e.target.value)}
              />
            </label>
          </div>
          <div className={styles.actions}>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit">Use session details</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
