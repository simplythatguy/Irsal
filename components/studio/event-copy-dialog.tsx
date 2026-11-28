'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { Check, LoaderCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { LoadingIndicator } from '@/components/loading-indicator';
import { api } from '@/lib/client';
import type { Campaign } from '@/lib/document';
import type {
  EventCopyPreview,
  EventCopyRequest,
  EventCopyResult,
} from '@/lib/event-copy';
import { assertEventCopySourceReady } from '@/lib/event-copy-client';
import { useReadCache } from './read-cache';

type Draft = { name: string; includePosters: boolean };
type CopyState =
  | { kind: 'editing'; draft: Draft }
  | { kind: 'submitted'; request: EventCopyRequest; preview: EventCopyPreview }
  | { kind: 'created'; campaign: Campaign };

const countLabel = (count: number, label: string) =>
  `${count} ${label}${count === 1 ? '' : 's'}`;

export function EventCopyDialog({
  eventId,
  onClose,
  onCopied,
}: {
  eventId: string;
  onClose: () => void;
  onCopied: (campaign: Campaign) => Promise<void>;
}) {
  const cache = useReadCache();
  const stateKey = 'event-copy-draft:' + eventId;
  const [state, setState] = useState<CopyState | null>(
    () => cache.peekState<CopyState>(stateKey) ?? null,
  );
  const [preview, setPreview] = useState<EventCopyPreview | null>(() =>
    state?.kind === 'submitted' ? state.preview : null,
  );
  const [open, setOpen] = useState(true);
  const [loading, setLoading] = useState(!state || state.kind === 'editing');
  const [busy, setBusy] = useState(false);
  const [copyUnavailable, setCopyUnavailable] = useState(false);
  const [error, setError] = useState('');
  const [readVersion, setReadVersion] = useState(0);
  const lock = useRef(false);
  const live = useRef(true);
  const nameId = useId();
  const posterId = useId();

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  useEffect(() => {
    const retained = cache.peekState<CopyState>(stateKey);
    if (retained && retained.kind !== 'editing') return;
    let current = true;
    const controller = new AbortController();
    void api<EventCopyPreview>('/api/events/' + eventId + '/copy', {
      signal: controller.signal,
    })
      .then((value) => {
        if (!current) return;
        setPreview(value);
        const existing = cache.peekState<CopyState>(stateKey);
        if (!existing) {
          const initial: CopyState = {
            kind: 'editing',
            draft: {
              name: (value.source.name + ' copy').slice(0, 150),
              includePosters: value.counts.posters > 0,
            },
          };
          cache.rememberState(stateKey, initial);
          setState(initial);
        }
      })
      .catch((cause: unknown) => {
        if (current)
          setError(
            cause instanceof Error
              ? cause.message
              : 'Could not read this event.',
          );
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
      controller.abort();
    };
  }, [cache, eventId, stateKey, readVersion]);

  function remember(next: CopyState) {
    cache.rememberState(stateKey, next);
    if (live.current) setState(next);
  }
  function edit(patch: Partial<Draft>) {
    if (state?.kind === 'editing')
      remember({ kind: 'editing', draft: { ...state.draft, ...patch } });
  }
  async function openCopy(campaign: Campaign) {
    await onCopied(campaign);
    cache.rememberState(stateKey, null);
    if (live.current) setOpen(false);
  }
  async function submit() {
    if (lock.current || !state) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      if (state.kind === 'created') {
        let latest: Campaign;
        try {
          latest = await api<Campaign>('/api/designs/' + state.campaign.id);
        } catch (cause) {
          if (
            live.current &&
            cause instanceof Error &&
            'status' in cause &&
            cause.status === 404
          )
            setCopyUnavailable(true);
          throw cause;
        }
        await openCopy(latest);
        return;
      }
      if (!preview || loading) return;
      if (state.kind === 'editing') assertEventCopySourceReady(cache, eventId);
      const request: EventCopyRequest =
        state.kind === 'submitted'
          ? state.request
          : {
              requestId: crypto.randomUUID(),
              name: state.draft.name.trim(),
              includePosters: state.draft.includePosters,
              revisions: preview.revisions,
            };
      remember({ kind: 'submitted', request, preview });
      let result: EventCopyResult;
      try {
        result = await api<EventCopyResult>(
          '/api/events/' + eventId + '/copy',
          {
            method: 'POST',
            body: JSON.stringify(request),
          },
        );
      } catch (cause) {
        if (
          state.kind === 'editing' &&
          cause instanceof Error &&
          'status' in cause &&
          typeof cause.status === 'number' &&
          cause.status >= 400 &&
          cause.status < 500
        ) {
          remember({
            kind: 'editing',
            draft: {
              name: request.name,
              includePosters: request.includePosters,
            },
          });
          if (live.current) setPreview(null);
        }
        throw cause;
      }
      remember({ kind: 'created', campaign: result.campaign });
      cache.invalidate('/api/workspace');
      if (live.current) await openCopy(result.campaign);
    } catch (cause) {
      if (live.current)
        setError(
          cause instanceof Error ? cause.message : 'Could not copy this event.',
        );
    } finally {
      lock.current = false;
      if (live.current) setBusy(false);
    }
  }

  const draft =
    state?.kind === 'editing'
      ? state.draft
      : state?.kind === 'submitted'
        ? state.request
        : null;
  const frozen = state?.kind === 'submitted';
  const counts = preview?.counts;
  const rows = counts
    ? [
        [
          'Plan',
          `${countLabel(counts.tasks, 'task')} · ${countLabel(counts.agenda, 'run-of-show item')}`,
        ],
        ['Budget', countLabel(counts.budgetItems, 'estimate')],
        [
          'Tickets & form',
          `${countLabel(counts.tickets, 'ticket type')} · ${countLabel(counts.questions, 'question')}`,
        ],
        [
          'Event page',
          `${countLabel(counts.faqs, 'FAQ')} · ${countLabel(counts.pageAgenda, 'agenda item')}`,
        ],
      ]
    : [];

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!lock.current) setOpen(value);
      }}
      onOpenChangeComplete={(value) => {
        if (!value) onClose();
      }}
    >
      <DialogContent className="studio-dialog event-copy-dialog">
        <DialogHeader>
          <DialogTitle>
            {copyUnavailable
              ? 'Copy unavailable'
              : state?.kind === 'created'
                ? 'Event copied'
                : 'Copy event'}
          </DialogTitle>
          <DialogDescription>
            {state?.kind === 'created'
              ? state.campaign.name
              : preview
                ? `${preview.source.name} · ${preview.source.organizationName}${preview.source.teamName ? ' / ' + preview.source.teamName : ''}`
                : 'Read the saved event setup before copying.'}
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
          aria-busy={busy || loading}
        >
          {loading && !preview && (
            <LoadingIndicator label="Reading event setup" />
          )}
          {draft && (
            <label className="field" htmlFor={nameId}>
              New event name
              <Input
                id={nameId}
                value={draft.name}
                maxLength={150}
                required
                readOnly={frozen || busy}
                onChange={(event) => edit({ name: event.target.value })}
              />
            </label>
          )}
          {preview && draft && (
            <>
              <dl
                className="event-copy-summary"
                aria-label="Saved setup to copy"
              >
                {rows.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              {counts && counts.posters > 0 && (
                <label
                  className="event-copy-posters"
                  htmlFor={posterId}
                  aria-label={
                    counts.posters === 1
                      ? 'Include poster'
                      : `Include ${counts.posters} posters`
                  }
                >
                  <input
                    id={posterId}
                    type="checkbox"
                    checked={draft.includePosters}
                    disabled={frozen || busy}
                    onChange={(event) =>
                      edit({ includePosters: event.target.checked })
                    }
                  />
                  <span>
                    <strong>
                      Include{' '}
                      {counts.posters === 1
                        ? 'poster'
                        : `${counts.posters} posters`}
                    </strong>
                    <span>Existing artwork keeps its text and dates.</span>
                  </span>
                </label>
              )}
              <p className="event-copy-reset">
                Creates an unpublished event with fresh ticket availability.
                Tasks return to To do; dates, deadlines and recorded spending
                reset. Guests, orders and conversations stay with the original.
                Only saved setup is copied.
              </p>
            </>
          )}
          {state?.kind === 'created' && !copyUnavailable && (
            <p className="event-copy-created">
              <Check size={18} /> Your copied event is saved.
            </p>
          )}
          {frozen && !busy && (
            <output className="event-copy-reset">
              This copy has not been confirmed. Retry checks the same request so
              it cannot create a second event.
            </output>
          )}
          {error && (
            <p className="workspace-action-error" role="alert">
              {copyUnavailable
                ? 'The copied event is no longer available.'
                : error}
            </p>
          )}
          {!preview && !loading && state?.kind !== 'created' && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setLoading(true);
                setError('');
                setReadVersion((value) => value + 1);
              }}
            >
              Review latest setup
            </Button>
          )}
          <div className="dialog-actions">
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
              disabled={busy}
            >
              {frozen || state?.kind === 'created' ? 'Close' : 'Cancel'}
            </Button>
            <Button
              type={copyUnavailable ? 'button' : 'submit'}
              onClick={
                copyUnavailable
                  ? () => {
                      cache.rememberState(stateKey, null);
                      setState(null);
                      setPreview(null);
                      setCopyUnavailable(false);
                      setLoading(true);
                      setError('');
                      setReadVersion((value) => value + 1);
                    }
                  : undefined
              }
              disabled={
                busy ||
                (state?.kind !== 'created' &&
                  (loading || !preview || !draft?.name.trim()))
              }
            >
              {busy && <LoaderCircle size={15} className="animate-spin" />}
              {copyUnavailable
                ? 'Review new copy'
                : state?.kind === 'created'
                ? 'Open event'
                : frozen
                  ? 'Retry copy'
                  : 'Create copy'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
