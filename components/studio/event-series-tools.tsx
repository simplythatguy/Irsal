'use client';
import { useEffect, useState } from 'react';
import type { Campaign } from '@/lib/document';
import { api } from '@/lib/client';
import { eventEndCandidates, eventEndLocal } from '@/lib/event-management';
import { assertEventCopySourceReady } from '@/lib/event-copy-client';
import type { EventCopyPreview } from '@/lib/event-copy';
import {
  eventSeriesRequestSchema,
  generateSeriesSchedule,
  resolveEventSeries,
  type EventSeriesInstance,
  type EventSeriesRequest,
  type EventSeriesResult,
  type NativeEventSeries,
} from '@/lib/event-series';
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
import { useReadCache } from './read-cache';
import styles from './event-plan-tools.module.css';
import { DateField } from './date-field';
import { eventClockInstant } from '@/lib/event-dates';

type Draft = {
  title: string;
  mode: 'dates' | 'timed-entry';
  timeZone: string;
  firstStart: string;
  count: string;
  duration: string;
  interval: string;
  includePosters: boolean;
  rows: EventSeriesInstance[];
};
type State =
  | { kind: 'editing'; draft: Draft }
  | { kind: 'review'; draft: Draft; request: EventSeriesRequest }
  | { kind: 'submitted'; draft: Draft; request: EventSeriesRequest }
  | { kind: 'created'; result: EventSeriesResult; refreshError: string };
type Read = { preview: EventCopyPreview; series: NativeEventSeries[] };
type Operation = {
  promise: Promise<EventSeriesResult>;
  submitted: Extract<State, { kind: 'submitted' }>;
};

export function EventSeriesTools({
  campaign,
  disabled = false,
  onCreated,
}: {
  campaign: Campaign;
  disabled?: boolean;
  onCreated?: (campaigns: Campaign[]) => void | Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        className="v2m-start"
        disabled={disabled || campaign.revision === 0 || !!campaign.archived}
        onClick={() => setOpen(true)}
      >
        Dates & timed entry
      </Button>
      {open && (
        <SeriesDialog
          key={campaign.id}
          campaign={campaign}
          onCreated={onCreated}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
function SeriesDialog({
  campaign,
  onCreated,
  onClose,
}: {
  campaign: Campaign;
  onCreated?: (campaigns: Campaign[]) => void | Promise<void>;
  onClose: () => void;
}) {
  const cache = useReadCache();
  const key = 'event-series-draft:' + campaign.id;
  const operationKey = key + ':operation';
  const url = '/api/events/' + campaign.id + '/instances';
  const [state, setState] = useState<State>(
    () =>
      cache.peekState<State>(key) ?? {
        kind: 'editing',
        draft: {
          title: campaign.event.title || campaign.name,
          mode: 'dates',
          timeZone: campaign.lifecycle?.timeZone || 'UTC',
          firstStart: campaign.lifecycle?.startsAt
            ? eventEndLocal(
                campaign.lifecycle.startsAt,
                campaign.lifecycle.timeZone || 'UTC',
              ).slice(0, 16)
            : '',
          count: '4',
          duration: '60',
          interval: '10080',
          includePosters: false,
          rows: [],
        },
      },
  );
  const [read, setRead] = useState<Read | null>(
    () => cache.peek<Read>(url) ?? null,
  );
  const [loading, setLoading] = useState(() => !cache.peek<Read>(url)),
    [error, setError] = useState(
      state.kind === 'created' ? state.refreshError : '',
    );
  const [operation, setOperation] = useState<Operation | null>(
    () => cache.peekState<Operation>(operationKey) ?? null,
  );
  const [readVersion, setReadVersion] = useState(0);
  function remember(next: State) {
    cache.rememberState(key, next);
    setState(next);
    setError('');
  }
  useEffect(() => {
    if (state.kind !== 'editing') return;
    const controller = new AbortController();
    let current = true;
    void api<Read>(url, { signal: controller.signal })
      .then((value) => {
        if (current) {
          cache.remember(url, value);
          setRead(value);
        }
      })
      .catch((cause) => {
        if (current)
          setError(
            cause instanceof Error
              ? cause.message
              : 'Could not read event setup.',
          );
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
      controller.abort();
    };
  }, [cache, url, readVersion, state.kind]);
  useEffect(() => {
    if (!operation) return;
    let current = true;
    void operation.promise
      .then((result) => {
        if (!current) return;
        const saved = cache.peekState<State>(key);
        const created: State =
          saved?.kind === 'created'
            ? saved
            : { kind: 'created', result, refreshError: '' };
        setState(created);
        setError(created.refreshError);
      })
      .catch((cause) => {
        if (current) {
          setState(cache.peekState<State>(key) ?? operation.submitted);
          setError(
            cause instanceof Error
              ? cause.message
              : 'The request outcome is unknown. Retry the same request.',
          );
        }
      })
      .finally(() => {
        if (current) setOperation(null);
      });
    return () => {
      current = false;
    };
  }, [operation, cache, key]);
  const frozen = state.kind === 'submitted';
  const busy = operation !== null;
  const draft = state.kind === 'created' ? null : state.draft;
  function edit(patch: Partial<Draft>) {
    if (state.kind === 'editing')
      remember({ kind: 'editing', draft: { ...state.draft, ...patch } });
  }
  function preview() {
    if (state.kind !== 'editing' || !read || loading) return;
    try {
      assertEventCopySourceReady(cache, campaign.id);
      const request = eventSeriesRequestSchema.parse({
        requestId: crypto.randomUUID(),
        title: state.draft.title,
        mode: state.draft.mode,
        timeZone: state.draft.timeZone,
        includePosters: state.draft.includePosters,
        revisions: read.preview.revisions,
        instances: state.draft.rows,
      });
      resolveEventSeries(request);
      remember({ kind: 'review', draft: state.draft, request });
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Check every instance.',
      );
    }
  }
  function submit() {
    if (
      busy ||
      cache.peekState(operationKey) ||
      (state.kind !== 'review' && state.kind !== 'submitted')
    )
      return;
    if (state.kind === 'review') {
      try {
        assertEventCopySourceReady(cache, campaign.id);
      } catch (cause) {
        setError(
          cause instanceof Error ? cause.message : 'Save the source first.',
        );
        return;
      }
    }
    const submitted: State = {
      kind: 'submitted',
      request: state.request,
      draft: state.draft,
    };
    cache.rememberState(key, submitted);
    setState(submitted);
    setError('');
    const next: Operation = {
      submitted,
      promise: Promise.resolve()
        .then(() =>
          api<EventSeriesResult>(url, {
            method: 'POST',
            body: JSON.stringify(submitted.request),
          }),
        )
        .then(async (result) => {
          if (cache.peekState(key) !== submitted) return result;
          const created: State = { kind: 'created', result, refreshError: '' };
          cache.rememberState(key, created);
          cache.invalidate('/api/workspace');
          cache.invalidate(url);
          try {
            await onCreated?.(result.campaigns);
          } catch (cause) {
            const failedRefresh: State = {
              kind: 'created',
              result,
              refreshError:
                cause instanceof Error
                  ? cause.message
                  : 'Instances exist. Refresh the event list.',
            };
            if (cache.peekState(key) === created)
              cache.rememberState(key, failedRefresh);
          }
          return result;
        })
        .catch((cause) => {
          if (
            state.kind === 'review' &&
            cause instanceof Error &&
            'status' in cause &&
            typeof cause.status === 'number' &&
            cause.status >= 400 &&
            cause.status < 500 &&
            cache.peekState(key) === submitted
          )
            cache.rememberState(key, { kind: 'editing', draft: state.draft });
          throw cause;
        })
        .finally(() => {
          if (cache.peekState(operationKey) === next)
            cache.rememberState(operationKey, null);
        }),
    };
    cache.rememberState(operationKey, next);
    setOperation(next);
  }
  const request =
    state.kind === 'review' || state.kind === 'submitted'
      ? state.request
      : null;
  let resolved: ReturnType<typeof resolveEventSeries> = [];
  if (request) {
    try {
      resolved = resolveEventSeries(request);
    } catch {
      /* Submitted requests replay their original bytes even if time-zone rules change. */
    }
  }
  function rowPatch(index: number, patch: Partial<EventSeriesInstance>) {
    if (draft)
      edit({
        rows: draft.rows.map((row, at) =>
          at === index ? { ...row, ...patch } : row,
        ),
      });
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent className="event-product-dialog event-reviewed-dialog">
        <DialogHeader>
          <DialogTitle>Dates & timed entry</DialogTitle>
          <DialogDescription>
            Create up to 24 unpublished events from this saved setup. Each has
            its own guests, ticket inventory and schedule. Publishing remains a
            separate review for each event.
          </DialogDescription>
        </DialogHeader>
        <div className={'event-product-form ' + styles.form}>
          {loading && !read && <LoadingIndicator label="Reading event setup" />}
          {error && (
            <p role="alert" className="event-product-error">
              {error}
            </p>
          )}
          {state.kind === 'created' ? (
            <>
              <output>
                {state.result.series.instances.length} unpublished event
                instances created. Each can be edited independently.
              </output>
              <SeriesLinks series={[state.result.series]} />
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  cache.rememberState(key, null);
                  onClose();
                }}
              >
                Done
              </Button>
            </>
          ) : (
            <>
              {draft && state.kind === 'editing' && (
                <>
                  <label htmlFor="series-title" className={styles.field}>
                    Series name
                    <Input
                      id="series-title"
                      value={draft.title}
                      maxLength={150}
                      onChange={(event) =>
                        edit({ title: event.target.value, rows: [] })
                      }
                    />
                  </label>
                  <div className={styles.fields}>
                    <label htmlFor="series-mode" className={styles.field}>
                      Schedule type
                      <select
                        id="series-mode"
                        value={draft.mode}
                        onChange={(event) =>
                          edit({
                            mode:
                              event.target.value === 'timed-entry'
                                ? 'timed-entry'
                                : 'dates',
                            interval:
                              event.target.value === 'timed-entry'
                                ? '60'
                                : '10080',
                            rows: [],
                          })
                        }
                      >
                        <option value="dates">Repeated dates</option>
                        <option value="timed-entry">Timed-entry slots</option>
                      </select>
                    </label>
                    <label htmlFor="series-zone" className={styles.field}>
                      Named time zone
                      <Input
                        id="series-zone"
                        value={draft.timeZone}
                        maxLength={100}
                        onChange={(event) =>
                          edit({
                            timeZone: event.target.value,
                            rows: draft.rows.map((row) => ({
                              ...row,
                              startChoice: null,
                              endChoice: null,
                            })),
                          })
                        }
                      />
                    </label>
                    <label htmlFor="series-start" className={styles.field}>
                      First local start
                      <DateField
                        mode="datetime"
                        label="First local start"
                        id="series-start"
                        value={draft.firstStart}
                        onValueChange={(value) => edit({ firstStart: value, rows: [] })}
                      />
                    </label>
                    <label htmlFor="series-count" className={styles.field}>
                      Number of instances
                      <Input
                        id="series-count"
                        type="number"
                        min={1}
                        max={24}
                        value={draft.count}
                        onChange={(event) =>
                          edit({ count: event.target.value, rows: [] })
                        }
                      />
                    </label>
                    <label htmlFor="series-duration" className={styles.field}>
                      Local duration · minutes
                      <Input
                        id="series-duration"
                        type="number"
                        min={1}
                        max={10080}
                        value={draft.duration}
                        onChange={(event) =>
                          edit({ duration: event.target.value, rows: [] })
                        }
                      />
                    </label>
                    <label htmlFor="series-interval" className={styles.field}>
                      {draft.mode === 'dates'
                        ? 'Repeat every'
                        : 'Slot interval'}{' '}
                      · minutes
                      <select
                        id="series-interval"
                        value={draft.interval}
                        onChange={(event) =>
                          edit({ interval: event.target.value, rows: [] })
                        }
                      >
                        {(draft.mode === 'dates'
                          ? [
                              ['1440', 'Day'],
                              ['10080', 'Week'],
                              ['20160', 'Two weeks'],
                            ]
                          : [
                              ['15', '15 minutes'],
                              ['30', '30 minutes'],
                              ['60', 'Hour'],
                              ['120', 'Two hours'],
                            ]
                        ).map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <label className={styles.selectLesson}>
                    <input
                      type="checkbox"
                      checked={draft.includePosters}
                      onChange={(event) =>
                        edit({ includePosters: event.target.checked })
                      }
                    />
                    Reuse existing posters with their original wording and dates
                  </label>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      try {
                        edit({
                          rows: generateSeriesSchedule({
                            title: draft.title,
                            firstStart: draft.firstStart,
                            count: Number(draft.count),
                            duration: Number(draft.duration),
                            interval: Number(draft.interval),
                          }),
                        });
                      } catch (cause) {
                        setError(
                          cause instanceof Error
                            ? cause.message
                            : 'Check the schedule.',
                        );
                      }
                    }}
                  >
                    Generate instance draft
                  </Button>
                  {!!draft.rows.length && (
                    <div className={styles.scroll}>
                      {draft.rows.map((row, index) => (
                        <div className={styles.lesson} key={index}>
                          <label
                            htmlFor={'instance-name-' + index}
                            className={styles.field}
                          >
                            Instance {index + 1} name
                            <Input
                              id={'instance-name-' + index}
                              value={row.name}
                              maxLength={150}
                              onChange={(event) =>
                                rowPatch(index, { name: event.target.value })
                              }
                            />
                          </label>
                          <div className={styles.fields}>
                            {(['localStart', 'localEnd'] as const).map(
                              (field) => (
                                <div className={styles.field} key={field}>
                                  <label
                                    htmlFor={'instance-' + field + '-' + index}
                                  >
                                    {field === 'localStart' ? 'Start' : 'End'} ·{' '}
                                    {index + 1}
                                  </label>
                                  <DateField
                                    mode="datetime"
                                    optional={field === 'localEnd'}
                                    label={(field === 'localStart' ? 'Start' : 'End') + ' · ' + (index + 1)}
                                    id={'instance-' + field + '-' + index}
                                    value={row[field]}
                                    onValueChange={(value) => rowPatch(index, {
                                        [field]: value,
                                        ...(field === 'localStart'
                                          ? { startChoice: null }
                                          : { endChoice: null }),
                                      })}
                                  />
                                  <Occurrence
                                    local={row[field]}
                                    zone={draft.timeZone}
                                    value={
                                      field === 'localStart'
                                        ? row.startChoice
                                        : row.endChoice
                                    }
                                    label={
                                      (field === 'localStart'
                                        ? 'Start'
                                        : 'End') +
                                      ' occurrence for instance ' +
                                      (index + 1)
                                    }
                                    onChange={(value) =>
                                      rowPatch(
                                        index,
                                        field === 'localStart'
                                          ? { startChoice: value }
                                          : { endChoice: value },
                                      )
                                    }
                                  />
                                </div>
                              ),
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  <p className={styles.hint}>
                    Dates repeat in this named time zone. Review daylight-saving
                    changes and each exact start/end. The draft creates no
                    ongoing recurrence rule. Guests, orders, payments,
                    conversation, publication history, task deadlines and
                    recorded spending are excluded.
                  </p>
                  <div className={styles.actions}>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={loading}
                      onClick={() => {
                        setLoading(true);
                        setReadVersion((value) => value + 1);
                      }}
                    >
                      Refresh source review
                    </Button>
                    <Button
                      type="button"
                      disabled={loading || !read || !draft.rows.length}
                      onClick={preview}
                    >
                      Review {draft.rows.length || ''} instances
                    </Button>
                  </div>
                  {!!read?.series.length && (
                    <SeriesLinks series={read.series} />
                  )}
                </>
              )}
              {request && (
                <>
                  <p>
                    {request.instances.length}{' '}
                    {request.mode === 'dates'
                      ? 'dated events'
                      : 'timed-entry slots'}{' '}
                    · {request.timeZone}
                  </p>
                  <p className={styles.hint}>
                    {request.includePosters
                      ? 'Posters retain all source wording, including old dates.'
                      : 'No posters will be copied.'}{' '}
                    Tasks reset to To do, costs retain estimates, registration
                    starts unpublished, and guest lists and order records start
                    empty.
                  </p>
                  <div className={styles.scroll}>
                    <table className={styles.table}>
                      <thead>
                        <tr>
                          <th scope="col">Instance</th>
                          <th scope="col">Exact schedule</th>
                        </tr>
                      </thead>
                      <tbody>
                        {resolved.map((row, index) => (
                          <tr key={index}>
                            <th scope="row">{row.name}</th>
                            <td>
                              {new Date(row.startsAt).toLocaleString([], {
                                timeZone: request.timeZone,
                                timeZoneName: 'short',
                              })}
                              <br />
                              {new Date(row.endsAt).toLocaleString([], {
                                timeZone: request.timeZone,
                                timeZoneName: 'short',
                              })}
                              <br />
                              {(Date.parse(row.endsAt) -
                                Date.parse(row.startsAt)) /
                                60000}{' '}
                              elapsed minutes
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {frozen && (
                    <p className={styles.hint}>
                      This submitted request is retained exactly. Retry recovers
                      its original instances without creating another set.
                    </p>
                  )}
                  <div className={styles.actions}>
                    {!frozen && (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          remember({ kind: 'editing', draft: state.draft })
                        }
                      >
                        Back
                      </Button>
                    )}
                    <Button type="button" disabled={busy} onClick={submit}>
                      {busy
                        ? 'Creating instances…'
                        : frozen
                          ? 'Retry same request'
                          : 'Create unpublished instances'}
                    </Button>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
function Occurrence({
  local,
  zone,
  value,
  label,
  onChange,
}: {
  local: string;
  zone: string;
  value: string | null;
  label: string;
  onChange: (value: string | null) => void;
}) {
  let candidates: string[];
  try {
    candidates = eventEndCandidates(local, zone);
  } catch {
    return null;
  }
  if (!candidates.length)
    return (
      <span className={styles.hint}>
        This local time does not exist because the clocks change.
      </span>
    );
  if (candidates.length === 1) return null;
  return (
    <select
      aria-label={label}
      value={value ?? ''}
      onChange={(event) => onChange(event.target.value || null)}
    >
      <option value="">Choose first or second occurrence</option>
      {candidates.map((at, index) => (
        <option key={at} value={at}>
          {index === 0 ? 'First' : 'Second'} ·{' '}
          {new Date(at).toLocaleTimeString([], {
            timeZone: zone,
            timeZoneName: 'short',
          })}
        </option>
      ))}
    </select>
  );
}
function SeriesLinks({ series }: { series: NativeEventSeries[] }) {
  return (
    <div className={styles.form}>
      {series.map((item) => (
        <section key={item.id}>
          <h3>{item.title}</h3>
          <ol>
            {item.instances.map((instance) => (
              <li key={instance.eventId}>
                <a
                  className="underline underline-offset-4"
                  href={'#plan/' + instance.eventId}
                >
                  {instance.name}
                </a>{' '}
                ·{' '}
                {instance.state === 'draft'
                  ? 'Unpublished'
                  : instance.state === 'open'
                    ? 'Registration open'
                    : 'Registration closed'}
                {instance.startsAt
                  ? ' · ' +
                    new Date(eventClockInstant(instance.startsAt, instance.timeZone || 'UTC')).toLocaleString([], {
                      timeZone: instance.timeZone || 'UTC',
                    })
                  : ''}
                {instance.archived ? ' · Archived' : ''}
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
