'use client';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/client';
import {
  attendeeHubSchema,
  type AttendeeHubData,
  type EngagementCapability,
  type EngagementPublicInput,
} from '@/lib/event-engagement';
import { LoadingIndicator } from '@/components/loading-indicator';
import styles from './attendee-hub.module.css';

type Submission = Exclude<EngagementPublicInput, { action: 'read' }>;
export function AttendeeHub(props: {
  slug: string;
  capability: EngagementCapability;
}) {
  return (
    <Hub
      key={props.slug + props.capability.kind + props.capability.manageToken}
      {...props}
    />
  );
}
function Hub({
  slug,
  capability,
}: {
  slug: string;
  capability: EngagementCapability;
}) {
  const [hub, setHub] = useState<AttendeeHubData | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [pending, setPending] = useState<Submission | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [question, setQuestion] = useState('');
  const [status, setStatus] = useState('');
  const sequence = useRef(0),
    lock = useRef(false);
  const active = useRef(true);
  const endpoint = '/api/events/public/' + encodeURIComponent(slug) + '/hub';
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  async function request(input: EngagementPublicInput) {
    if (lock.current) return;
    lock.current = true;
    const serial = ++sequence.current;
    setBusy(true);
    setError('');
    try {
      const response = await api<{ hub: unknown }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(input),
      });
      const result = attendeeHubSchema.parse(response.hub);
      if (!active.current || serial !== sequence.current) return;
      setHub(result);
      if (input.action !== 'read') {
        setPending(null);
        setStatus(
          input.action === 'respond'
            ? 'Response saved for this registration.'
            : 'Question sent privately to the organizer.',
        );
        if (input.action === 'question') setQuestion('');
      }
    } catch (cause) {
      if (!active.current || serial !== sequence.current) return;
      setError(
        cause instanceof Error
          ? cause.message
          : 'The attendee hub could not be loaded.',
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
        if (cause.status === 403 || cause.status === 404) setHub(null);
      }
    } finally {
      lock.current = false;
      if (active.current && serial === sequence.current) setBusy(false);
    }
  }
  useEffect(() => {
    let current = true;
    const token = sequence.current;
    void api<{ hub: unknown }>(endpoint, {
      method: 'POST',
      body: JSON.stringify({
        action: 'read',
        kind: capability.kind,
        manageToken: capability.manageToken,
      }),
    })
      .then((response) => {
        if (current && token === sequence.current)
          setHub(attendeeHubSchema.parse(response.hub));
      })
      .catch((cause) => {
        if (current && token === sequence.current)
          setError(
            cause instanceof Error
              ? cause.message
              : 'The attendee hub could not be loaded.',
          );
      })
      .finally(() => {
        if (current && token === sequence.current) setBusy(false);
      });
    return () => {
      current = false;
    };
  }, [endpoint, capability.kind, capability.manageToken]);
  function submit(input: Submission) {
    if (lock.current) return;
    setPending(input);
    void request(input);
  }
  if (hub && !hub.available && !pending && !error) return null;
  return (
    <section className={styles.root} aria-label="Attendee hub" aria-busy={busy}>
      <header className={styles.header}>
        <h2>Attendee hub</h2>
        <button
          type="button"
          className={styles.secondary}
          disabled={busy || !!pending}
          onClick={() => void request({ action: 'read', ...capability })}
        >
          Refresh hub
        </button>
      </header>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      {pending && !busy && (
        <div className={styles.notice}>
          <p>The result is unconfirmed. Retry this exact submission.</p>
          <button
            type="button"
            className={styles.primary}
            onClick={() => void request(pending)}
          >
            Retry submission
          </button>
        </div>
      )}
      {!hub && busy && <LoadingIndicator label="Loading attendee hub" />}
      {hub && !hub.available && (
        <p>The organizer has not opened an attendee hub, or it has closed.</p>
      )}
      {hub?.available && (
        <>
          <p className={styles.muted}>
            Response round {hub.round}. Responses count once per registration or
            order, including group orders.
            {hub.expiresAt
              ? ' Closes ' + new Date(hub.expiresAt).toLocaleString() + '.'
              : ''}
          </p>
          {!!hub.resources.length && (
            <div className={styles.section}>
              <h3>Resources</h3>
              {hub.resources.map((resource) => (
                <article key={resource.id} className={styles.row}>
                  <h3>{resource.title}</h3>
                  {resource.body && (
                    <p className={styles.copy}>{resource.body}</p>
                  )}
                  {resource.url && (
                    <a
                      href={resource.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      referrerPolicy="no-referrer"
                    >
                      Open {resource.title}
                    </a>
                  )}
                </article>
              ))}
            </div>
          )}
          {hub.polls.map((poll) => (
            <div className={styles.section} key={poll.id}>
              <fieldset
                disabled={
                  busy || !!pending || !poll.open || poll.response !== null
                }
              >
                <legend>{poll.question}</legend>
                {poll.kind === 'text' ? (
                  <>
                    <label className={styles.field}>
                      Your private response
                      <textarea
                        value={answers[poll.id] ?? ''}
                        maxLength={1000}
                        onChange={(e) =>
                          setAnswers({ ...answers, [poll.id]: e.target.value })
                        }
                      />
                    </label>
                    <p className={styles.muted}>
                      Only the organizer can read survey responses.
                    </p>
                  </>
                ) : (
                  poll.options.map((option) => (
                    <label key={option.id} className={styles.option}>
                      <input
                        type="radio"
                        name={poll.id}
                        value={option.id}
                        checked={
                          (poll.response ?? answers[poll.id]) === option.id
                        }
                        onChange={() =>
                          setAnswers({ ...answers, [poll.id]: option.id })
                        }
                      />
                      {option.label}
                    </label>
                  ))
                )}
              </fieldset>
              {poll.response !== null ? (
                <p className={styles.muted}>
                  Response saved.
                  {poll.kind === 'text' ? ' ' + poll.response : ''}
                </p>
              ) : !poll.open ? (
                <p className={styles.muted}>Responses closed</p>
              ) : (
                <div>
                  <button
                    type="button"
                    className={styles.primary}
                    disabled={busy || !!pending || !answers[poll.id]?.trim()}
                    onClick={() =>
                      submit({
                        action: 'respond',
                        ...capability,
                        requestId: crypto.randomUUID(),
                        round: hub.round,
                        pollId: poll.id,
                        answer: answers[poll.id].trim(),
                      })
                    }
                  >
                    Send response
                  </button>
                </div>
              )}
              {poll.kind === 'choice' && poll.results && (
                <div>
                  <p className={styles.muted}>
                    Responses by registration or order
                  </p>
                  <ul className={styles.counts}>
                    {poll.options.map((option) => (
                      <li key={option.id}>
                        <span>{option.label}</span>
                        <span>
                          {poll.results?.find(
                            (result) => result.optionId === option.id,
                          )?.count ?? 0}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ))}
          {hub.qaEnabled && (
            <div className={styles.section}>
              <h3>Questions &amp; answers</h3>
              {hub.questions.map((item) => (
                <article key={item.id} className={styles.row}>
                  <h3>{item.question}</h3>
                  <p className={styles.copy}>{item.answer}</p>
                </article>
              ))}
              <label className={styles.field}>
                Ask the organizer
                <textarea
                  maxLength={1000}
                  disabled={busy || !!pending || hub.ownQuestions.length >= 5}
                  value={question}
                  onChange={(event) => setQuestion(event.target.value)}
                />
              </label>
              <p className={styles.muted}>
                Your question is private until the organizer reviews public
                wording and an answer. Up to five questions per registration.
              </p>
              <div>
                <button
                  type="button"
                  className={styles.primary}
                  disabled={
                    busy ||
                    !!pending ||
                    !question.trim() ||
                    hub.ownQuestions.length >= 5
                  }
                  onClick={() =>
                    submit({
                      action: 'question',
                      ...capability,
                      requestId: crypto.randomUUID(),
                      round: hub.round,
                      question: question.trim(),
                    })
                  }
                >
                  Send question
                </button>
              </div>
              {!!hub.ownQuestions.length && (
                <div className={styles.fields}>
                  <h3>Your questions</h3>
                  {hub.ownQuestions.map((item) => (
                    <div className={styles.row} key={item.id}>
                      <p className={styles.copy}>{item.question}</p>
                      <p className={styles.muted}>
                        {item.status === 'pending'
                          ? 'Awaiting review'
                          : item.status === 'approved'
                            ? 'Reviewed and answered'
                            : 'Not published'}{' '}
                        · Round {item.round}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
      <output className={styles.muted}>{status}</output>
    </section>
  );
}
