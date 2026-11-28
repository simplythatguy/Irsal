'use client';
import { useEffect, useRef, useState } from 'react';
import { Plus, RefreshCw, Trash2 } from 'lucide-react';
import { api } from '@/lib/client';
import {
  engagementDraftSchema,
  engagementHostWriteSchema,
  type EngagementDraft,
  type EngagementHostWrite,
  type EngagementPoll,
  type EngagementQuestion,
  type EngagementRecord,
} from '@/lib/event-engagement';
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
import styles from '../events/attendee-hub.module.css';
import { DateField } from './date-field';

type Retained = { draft: EngagementDraft; baseRevision: number; edited: boolean; pending: EngagementHostWrite | null };
type Review =
  | {
      kind: 'publish';
      input: Extract<EngagementHostWrite, { action: 'save' | 'publish' }>;
    }
  | {
      kind: 'moderate';
      input: Extract<EngagementHostWrite, { action: 'moderate' }>;
    };
export function EventEngagement(props: {
  eventId: string;
  archived?: boolean;
}) {
  return <Engagement key={props.eventId} {...props} />;
}
function Engagement({
  eventId,
  archived = false,
}: {
  eventId: string;
  archived?: boolean;
}) {
  const cache = useReadCache(),
    stateKey = 'event-engagement-draft:' + eventId;
  const endpoint = '/api/events/' + encodeURIComponent(eventId) + '/engagement';
  const [record, setRecord] = useState(
    () => cache.peek<EngagementRecord>(endpoint) ?? null,
  );
  const [retained, setRetained] = useState<Retained>(
    () =>
      cache.peekState<Retained>(stateKey) ?? {
        draft:
          cache.peek<EngagementRecord>(endpoint)?.draft ??
          engagementDraftSchema.parse({}),
        pending: null,
        baseRevision: cache.peek<EngagementRecord>(endpoint)?.revision ?? 0,
        edited: false,
      },
  );
  const [busy, setBusy] = useState(!record),
    [error, setError] = useState(''),
    [status, setStatus] = useState('');
  const [review, setReview] = useState<Review | null>(null);
  const [round, setRound] = useState<number | undefined>(undefined),
    [page, setPage] = useState(1);
  const serial = useRef(0),
    lock = useRef(false),
    active = useRef(true),
    edited = useRef(retained.edited);
  const retainedRef = useRef(retained);
  const draft = retained.draft;
  function retain(next: Retained) {
    retainedRef.current = next;
    cache.rememberState(stateKey, next);
    setRetained(next);
  }
  function change(next: EngagementDraft) {
    edited.current = true;
    setReview(null);
    retain({ ...retainedRef.current, draft: next, edited: true });
  }
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  async function load(nextRound = round, nextPage = page) {
    if (lock.current) return;
    const request = ++serial.current;
    setBusy(true);
    setError('');
    try {
      const query =
        '?page=' +
        nextPage +
        (nextRound === undefined ? '' : '&round=' + nextRound);
      const next = await api<EngagementRecord>(endpoint + query);
      if (!active.current || serial.current !== request) return;
      setRecord(next);
      setRound(nextRound);
      setPage(nextPage);
      cache.remember(endpoint, next);
      if (!edited.current && !retainedRef.current.pending) retain({ draft: next.draft, baseRevision: next.revision, edited: false, pending: null });
    } catch (cause) {
      if (active.current && serial.current === request)
        setError(
          cause instanceof Error
            ? cause.message
            : 'The hub could not be loaded.',
        );
    } finally {
      if (active.current && serial.current === request) setBusy(false);
    }
  }
  useEffect(() => {
    let current = true;
    const token = serial.current;
    void cache
      .read<EngagementRecord>(
        endpoint,
        (signal) => api(endpoint, { signal }),
        true,
      )
      .then((next) => {
        if (!current || token !== serial.current) return;
        setRecord(next);
        if (!edited.current && !retainedRef.current.pending) {
          const state = { draft: next.draft, baseRevision: next.revision, edited: false, pending: null };
          retainedRef.current = state;
          cache.rememberState(stateKey, state);
          setRetained(state);
        }
      })
      .catch((cause) => {
        if (current && token === serial.current)
          setError(
            cause instanceof Error
              ? cause.message
              : 'The hub could not be loaded.',
          );
      })
      .finally(() => {
        if (current && token === serial.current) setBusy(false);
      });
    return () => {
      current = false;
    };
  }, [cache, endpoint, stateKey]);
  async function write(input: EngagementHostWrite) {
    if (lock.current || archived) return;
    lock.current = true;
    ++serial.current;
    const token = serial.current;
    retain({ ...retainedRef.current, pending: input });
    setBusy(true);
    setError('');
    setReview(null);
    try {
      const result = await api<EngagementRecord>(endpoint, {
        method: 'PUT',
        body: JSON.stringify(input),
      });
      cache.remember(endpoint, result);
      const keepEdited = input.action === 'moderate' && retainedRef.current.edited;
      const nextDraft = keepEdited ? retainedRef.current.draft : result.draft;
      const stillEdited = keepEdited && JSON.stringify(nextDraft) !== JSON.stringify(result.draft);
      const ownModerationOnly = retainedRef.current.baseRevision === record?.revision && JSON.stringify(record.draft) === JSON.stringify(result.draft);
      const next: Retained = {
        draft: nextDraft,
        baseRevision: stillEdited && !ownModerationOnly ? retainedRef.current.baseRevision : result.revision,
        edited: stillEdited,
        pending: null,
      };
      cache.rememberState(stateKey, next);
      if (!active.current || token !== serial.current) return;
      setRecord(result);
      setRound(undefined);
      setPage(1);
      setRetained(next);
      retainedRef.current = next;
      edited.current = next.edited;
      setStatus(
        input.action === 'save'
          ? 'Draft saved. Attendees still see the published round.'
          : input.action === 'publish'
            ? 'Response round ' + result.publishedRevision + ' published.'
            : 'Question review saved.',
      );
    } catch (cause) {
      if (active.current && token === serial.current) {
        setError(
          cause instanceof Error
            ? cause.message
            : 'The operation could not be confirmed.',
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
      }
    } finally {
      lock.current = false;
      if (active.current && token === serial.current) setBusy(false);
    }
  }
  function prepare(action: 'save' | 'publish') {
    if (!record) return;
    if (retained.baseRevision !== record.revision) {
      setError('The saved hub changed while you were editing. Your draft is kept. Discard draft changes to load the latest saved version before editing again.');
      return;
    }
    const parsed = engagementHostWriteSchema.safeParse({
      action,
      requestId: crypto.randomUUID(),
      revision: retained.baseRevision,
      draft,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Review the draft fields.');
      return;
    }
    if (parsed.data.action === 'moderate') return;
    if (action === 'publish')
      setReview({ kind: 'publish', input: parsed.data });
    else void write(parsed.data);
  }
  function pollChange(
    id: string,
    update: (poll: EngagementPoll) => EngagementPoll,
  ) {
    change({
      ...draft,
      polls: draft.polls.map((poll) => (poll.id === id ? update(poll) : poll)),
    });
  }
  const disabled = archived || !record || !!retained.pending;
  const dirty =
    !record || JSON.stringify(draft) !== JSON.stringify(record.draft);
  const history = record?.rounds.find(
    (item) => item.round === record.selectedRound,
  )?.snapshot;
  return (
    <section
      className={styles.root}
      aria-label="Attendee hub settings"
      aria-busy={busy}
    >
      <header className={styles.header}>
        <p
          className="v2m-publication-state"
          data-state={record?.published ? 'open' : 'draft'}
        >
          {record?.published
            ? 'Published response round ' + record.publishedRevision
            : 'Unpublished'}
        </p>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Refresh hub"
          title="Refresh hub"
          disabled={busy || !!retained.pending}
          onClick={() => void load()}
        >
          <RefreshCw size={16} className={busy ? 'animate-spin' : ''} />
        </Button>
      </header>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      {record && retained.edited && <Button variant="outline" disabled={busy || !!retained.pending} onClick={() => {
        edited.current = false;
        setReview(null);
        setError('');
        retain({ draft: record.draft, baseRevision: record.revision, edited: false, pending: null });
        setStatus('Latest saved hub loaded.');
      }}>Discard draft changes</Button>}
      {retained.pending && !busy && (
        <div className={styles.notice}>
          <p>The result is unconfirmed. Retry the original operation.</p>
          <Button
            onClick={() => {
              if (retained.pending) void write(retained.pending);
            }}
          >
            Retry original operation
          </Button>
        </div>
      )}
      {!record && busy && (
        <LoadingIndicator label="Loading attendee hub settings" />
      )}
      {record && (
        <>
          <fieldset disabled={disabled} className={styles.fields}>
            <legend>Published access</legend>
            <label className={styles.check}>
              <input
                type="checkbox"
                checked={draft.enabled}
                onChange={(e) =>
                  change({ ...draft, enabled: e.target.checked })
                }
              />
              Enable attendee hub
            </label>
            <label htmlFor="event-hub-expiry" className={styles.field}>
              Hub expiry, UTC
              <DateField id="event-hub-expiry"
                mode="datetime"
                label="Hub expiry, UTC"
                optional
                value={draft.expiresAt?.slice(0, 16) ?? ''}
                onValueChange={(value) => change({
                    ...draft,
                    expiresAt: value
                      ? new Date(value + 'Z').toISOString()
                      : null,
                  })}
              />
            </label>
            <p className={styles.muted}>
              Only confirmed registrations and orders can open the hub from
              their private confirmation. A group order has one response per
              poll.
            </p>
            <label className={styles.check}>
              <input
                type="checkbox"
                checked={draft.qaEnabled}
                onChange={(e) =>
                  change({ ...draft, qaEnabled: e.target.checked })
                }
              />
              Accept private questions for review
            </label>
          </fieldset>
          <div className={styles.section}>
            <div className={styles.header}>
              <h2>Resources</h2>
              <Button
                variant="outline"
                disabled={disabled || draft.resources.length >= 12}
                onClick={() =>
                  change({
                    ...draft,
                    resources: [
                      ...draft.resources,
                      { id: crypto.randomUUID(), title: '', body: '', url: '' },
                    ],
                  })
                }
              >
                <Plus size={16} />
                Add resource
              </Button>
            </div>
            {draft.resources.map((resource, index) => (
              <fieldset
                key={resource.id}
                disabled={disabled}
                className={styles.row}
              >
                <legend>Resource {index + 1}</legend>
                <label className={styles.field}>
                  Resource title
                  <input
                    value={resource.title}
                    maxLength={120}
                    onChange={(e) =>
                      change({
                        ...draft,
                        resources: draft.resources.map((row) =>
                          row.id === resource.id
                            ? { ...row, title: e.target.value }
                            : row,
                        ),
                      })
                    }
                  />
                </label>
                <label className={styles.field}>
                  Resource notes
                  <textarea
                    value={resource.body}
                    maxLength={2000}
                    onChange={(e) =>
                      change({
                        ...draft,
                        resources: draft.resources.map((row) =>
                          row.id === resource.id
                            ? { ...row, body: e.target.value }
                            : row,
                        ),
                      })
                    }
                  />
                </label>
                <label className={styles.field}>
                  HTTPS resource link
                  <input
                    type="url"
                    value={resource.url}
                    maxLength={2000}
                    onChange={(e) =>
                      change({
                        ...draft,
                        resources: draft.resources.map((row) =>
                          row.id === resource.id
                            ? { ...row, url: e.target.value }
                            : row,
                        ),
                      })
                    }
                  />
                </label>
                <div>
                  <Button
                    variant="ghost"
                    onClick={() =>
                      change({
                        ...draft,
                        resources: draft.resources.filter(
                          (row) => row.id !== resource.id,
                        ),
                      })
                    }
                  >
                    <Trash2 size={16} />
                    Remove resource
                  </Button>
                </div>
              </fieldset>
            ))}
          </div>
          <div className={styles.section}>
            <div className={styles.header}>
              <h2>Polls &amp; private surveys</h2>
              <div className={styles.actions}>
                <Button
                  variant="outline"
                  disabled={disabled || draft.polls.length >= 8}
                  onClick={() =>
                    change({
                      ...draft,
                      polls: [
                        ...draft.polls,
                        {
                          id: crypto.randomUUID(),
                          kind: 'choice',
                          question: '',
                          open: true,
                          showResults: false,
                          options: [
                            { id: crypto.randomUUID(), label: '' },
                            { id: crypto.randomUUID(), label: '' },
                          ],
                        },
                      ],
                    })
                  }
                >
                  Add poll
                </Button>
                <Button
                  variant="outline"
                  disabled={disabled || draft.polls.length >= 8}
                  onClick={() =>
                    change({
                      ...draft,
                      polls: [
                        ...draft.polls,
                        {
                          id: crypto.randomUUID(),
                          kind: 'text',
                          question: '',
                          open: true,
                        },
                      ],
                    })
                  }
                >
                  Add private survey
                </Button>
              </div>
            </div>
            {draft.polls.map((poll, index) => (
              <fieldset
                className={styles.row}
                key={poll.id}
                disabled={disabled}
              >
                <legend>
                  {poll.kind === 'choice' ? 'Poll' : 'Private survey'}{' '}
                  {index + 1}
                </legend>
                <label className={styles.field}>
                  Question
                  <input
                    value={poll.question}
                    maxLength={240}
                    onChange={(e) =>
                      pollChange(poll.id, (current) => ({
                        ...current,
                        question: e.target.value,
                      }))
                    }
                  />
                </label>
                {poll.kind === 'choice' && (
                  <>
                    <div className={styles.fields}>
                      {poll.options.map((option, optionIndex) => (
                        <div className={styles.options} key={option.id}>
                          <label className={styles.field}>
                            Option {optionIndex + 1}
                            <input
                              value={option.label}
                              maxLength={120}
                              onChange={(e) =>
                                pollChange(poll.id, (current) =>
                                  current.kind === 'choice'
                                    ? {
                                        ...current,
                                        options: current.options.map((row) =>
                                          row.id === option.id
                                            ? { ...row, label: e.target.value }
                                            : row,
                                        ),
                                      }
                                    : current,
                                )
                              }
                            />
                          </label>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={'Remove option ' + (optionIndex + 1)}
                            disabled={poll.options.length <= 2}
                            onClick={() =>
                              pollChange(poll.id, (current) =>
                                current.kind === 'choice'
                                  ? {
                                      ...current,
                                      options: current.options.filter(
                                        (row) => row.id !== option.id,
                                      ),
                                    }
                                  : current,
                              )
                            }
                          >
                            <Trash2 size={16} />
                          </Button>
                        </div>
                      ))}
                    </div>
                    <div>
                      <Button
                        variant="outline"
                        disabled={poll.options.length >= 8}
                        onClick={() =>
                          pollChange(poll.id, (current) =>
                            current.kind === 'choice'
                              ? {
                                  ...current,
                                  options: [
                                    ...current.options,
                                    { id: crypto.randomUUID(), label: '' },
                                  ],
                                }
                              : current,
                          )
                        }
                      >
                        Add option
                      </Button>
                    </div>
                    <label className={styles.check}>
                      <input
                        type="checkbox"
                        checked={poll.showResults}
                        onChange={(e) =>
                          pollChange(poll.id, (current) =>
                            current.kind === 'choice'
                              ? { ...current, showResults: e.target.checked }
                              : current,
                          )
                        }
                      />
                      Show totals to attendees
                    </label>
                  </>
                )}
                <label className={styles.check}>
                  <input
                    type="checkbox"
                    checked={poll.open}
                    onChange={(e) =>
                      pollChange(poll.id, (current) => ({
                        ...current,
                        open: e.target.checked,
                      }))
                    }
                  />
                  Accept responses
                </label>
                <div>
                  <Button
                    variant="ghost"
                    onClick={() =>
                      change({
                        ...draft,
                        polls: draft.polls.filter((row) => row.id !== poll.id),
                      })
                    }
                  >
                    <Trash2 size={16} />
                    Remove question
                  </Button>
                </div>
              </fieldset>
            ))}
          </div>
          <div className={styles.actions}>
            <Button
              disabled={disabled || !dirty}
              onClick={() => prepare('save')}
            >
              Save hub draft
            </Button>
            <Button
              variant="outline"
              disabled={disabled || dirty || record.revision === 0}
              onClick={() => prepare('publish')}
            >
              Review &amp; publish hub
            </Button>
          </div>
          <p className={styles.muted}>
            Publishing starts a new response round. Previous responses remain in
            history. Draft changes stay private until reviewed and published.
          </p>
          <div className={styles.section}>
            <h2>Response history</h2>
            <div className={styles.history}>
              <label className={styles.field}>
                Response round
                <select
                  disabled={busy || !!retained.pending || !record.rounds.length}
                  value={record.selectedRound}
                  onChange={(e) => void load(Number(e.target.value), 1)}
                >
                  {!record.rounds.length && (
                    <option value={0}>No published rounds</option>
                  )}
                  {record.rounds.map((item) => (
                    <option key={item.round} value={item.round}>
                      Round {item.round} ·{' '}
                      {new Date(item.publishedAt).toLocaleString()}
                    </option>
                  ))}
                </select>
              </label>
              <p className={styles.muted}>{record.responseCount} responses</p>
            </div>
            {!record.responses.length && (
              <p className={styles.muted}>No responses in this round.</p>
            )}
            {record.responses.map((response) => {
              const poll = history?.polls.find(
                (item) => item.id === response.pollId,
              );
              return (
                <article key={response.id} className={styles.row}>
                  <p>{poll?.question ?? 'Question from this round'}</p>
                  <p className={styles.copy}>
                    {poll?.kind === 'choice'
                      ? (poll.options.find(
                          (option) => option.id === response.answer,
                        )?.label ?? response.answer)
                      : response.answer}
                  </p>
                </article>
              );
            })}
            {record.responsePages > 1 && (
              <div className={styles.actions}>
                <Button
                  variant="outline"
                  disabled={busy || page <= 1}
                  onClick={() => void load(round, page - 1)}
                >
                  Previous responses
                </Button>
                <span className={styles.muted}>
                  Page {page} of {record.responsePages}
                </span>
                <Button
                  variant="outline"
                  disabled={busy || page >= record.responsePages}
                  onClick={() => void load(round, page + 1)}
                >
                  Next responses
                </Button>
              </div>
            )}
          </div>
          <div className={styles.section}>
            <h2>Question moderation</h2>
            <p className={styles.muted}>
              Submitted wording stays private. Only the public question and
              answer you approve appear in that response round.
            </p>
            {!record.questions.length && (
              <p className={styles.muted}>No questions submitted.</p>
            )}
            {record.questions.map((item) => (
              <QuestionReview
                key={item.id + ':' + item.revision}
                question={item}
                disabled={disabled}
                onReview={(input) => setReview({ kind: 'moderate', input })}
              />
            ))}
          </div>
        </>
      )}
      <output className={styles.muted}>{status}</output>
      <Dialog
        open={!!review}
        onOpenChange={(open) => {
          if (!open) setReview(null);
        }}
      >
        {review && (
          <DialogContent className="event-reviewed-dialog max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>
                {review?.kind === 'publish'
                  ? 'Publish attendee hub?'
                  : review?.input.decision === 'approve'
                    ? 'Publish this answer?'
                    : 'Hide this question?'}
              </DialogTitle>
              <DialogDescription>
                {review?.kind === 'publish'
                  ? 'This exact saved draft starts response round ' +
                    ((record?.publishedRevision ?? 0) + 1) +
                    '. Previous responses stay in history. Confirmed registrations and orders will see these resources and questions.'
                  : review?.input.decision === 'approve'
                    ? 'Attendees in this response round will see only the public wording and answer below.'
                    : 'The question stays private and any published answer is removed.'}
              </DialogDescription>
            </DialogHeader>
            {review?.kind === 'publish' && (
              <div className={styles.review}>
                <p>
                  {review.input.draft.enabled ? 'Hub enabled' : 'Hub closed'}
                </p>
                <p>
                  {review.input.draft.expiresAt
                    ? 'Expires ' +
                      new Date(review.input.draft.expiresAt).toLocaleString()
                    : 'No automatic expiry'}
                </p>
                {review.input.draft.resources.map((resource) => (
                  <div key={resource.id}>
                    <strong>{resource.title}</strong>
                    <p className={styles.copy}>{resource.body}</p>
                    <p>{resource.url}</p>
                  </div>
                ))}
                {review.input.draft.polls.map((poll) => (
                  <div key={poll.id}>
                    <strong>{poll.question}</strong>
                    {poll.kind === 'choice' ? (
                      <>
                        <p>
                          {poll.options
                            .map((option) => option.label)
                            .join(' · ')}
                        </p>
                        <p>
                          {poll.showResults
                            ? 'Attendees see response totals.'
                            : 'Totals stay private.'}
                        </p>
                      </>
                    ) : (
                      <p>Private text survey</p>
                    )}
                    <p>{poll.open ? 'Responses open' : 'Responses closed'}</p>
                  </div>
                ))}
                <p>
                  {review.input.draft.qaEnabled
                    ? 'Private questions open for moderation.'
                    : 'Questions closed.'}
                </p>
              </div>
            )}
            {review?.kind === 'moderate' &&
              review.input.decision === 'approve' && (
                <div className={styles.review}>
                  <strong>{review.input.publicQuestion}</strong>
                  <p className={styles.copy}>{review.input.answer}</p>
                </div>
              )}
            <div className={styles.actions}>
              <Button variant="outline" onClick={() => setReview(null)}>
                Cancel
              </Button>
              <Button
                disabled={busy || archived}
                onClick={() => {
                  if (review) void write(review.input);
                }}
              >
                {review?.kind === 'publish'
                  ? 'Publish response round'
                  : 'Confirm question review'}
              </Button>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </section>
  );
}
function QuestionReview({
  question,
  disabled,
  onReview,
}: {
  question: EngagementQuestion;
  disabled: boolean;
  onReview: (
    input: Extract<EngagementHostWrite, { action: 'moderate' }>,
  ) => void;
}) {
  const cache = useReadCache(),
    key =
      'event-engagement-moderation:' + question.id + ':' + question.revision;
  const [draft, setDraft] = useState(
    () =>
      cache.peekState<{ publicQuestion: string; answer: string }>(key) ?? {
        publicQuestion: question.publicQuestion,
        answer: question.answer,
      },
  );
  const { publicQuestion, answer } = draft;
  function change(next: typeof draft) {
    cache.rememberState(key, next);
    setDraft(next);
  }
  return (
    <article className={styles.row}>
      <p className={styles.muted}>
        Round {question.round} ·{' '}
        {question.status === 'pending'
          ? 'Awaiting review'
          : question.status === 'approved'
            ? 'Published'
            : 'Not published'}
      </p>
      <p className={styles.copy}>Private submission: {question.question}</p>
      <fieldset disabled={disabled} className={styles.fields}>
        <label className={styles.field}>
          Public question
          <textarea
            value={publicQuestion}
            maxLength={1000}
            onChange={(e) =>
              change({ ...draft, publicQuestion: e.target.value })
            }
          />
        </label>
        <label className={styles.field}>
          Public answer
          <textarea
            value={answer}
            maxLength={2000}
            onChange={(e) => change({ ...draft, answer: e.target.value })}
          />
        </label>
        <div className={styles.actions}>
          <Button
            variant="outline"
            disabled={!publicQuestion.trim() || !answer.trim()}
            onClick={() =>
              onReview({
                action: 'moderate',
                requestId: crypto.randomUUID(),
                questionId: question.id,
                revision: question.revision,
                decision: 'approve',
                publicQuestion: publicQuestion.trim(),
                answer: answer.trim(),
              })
            }
          >
            Review public answer
          </Button>
          <Button
            variant="ghost"
            disabled={question.status === 'rejected'}
            onClick={() =>
              onReview({
                action: 'moderate',
                requestId: crypto.randomUUID(),
                questionId: question.id,
                revision: question.revision,
                decision: 'reject',
                publicQuestion: '',
                answer: '',
              })
            }
          >
            Keep private
          </Button>
        </div>
      </fieldset>
    </article>
  );
}
