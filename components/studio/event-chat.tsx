'use client';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  Fragment,
} from 'react';
import {
  ArrowDown,
  ArrowUpRight,
  Check,
  ChevronDown,
  Copy,
  LoaderCircle,
  Mic,
} from 'lucide-react';
import type { Campaign } from '@/lib/document';
import { canvasesFor } from '@/lib/canvases';
import { ChatImages } from './chat-images';
import { Poster } from './poster';
import { PosterChoices } from './poster-choices';
import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { useReadCache } from './read-cache';
import { EventConversationHistory } from '@/lib/event-conversation-history';
import { canReadEventConversation } from '@/lib/event-conversation-client';
import {
  mergeEventConversation,
  mergeStoredEventMessages,
  voiceTaskResults,
  type StoredEventMessage,
} from '@/lib/event-conversation';
import {
  captureConversationAnchor,
  restoreConversationAnchor,
  type ConversationScrollAnchor,
} from '@/lib/event-conversation-scroll';
import type { StudioAgentConfirmation } from '@/lib/studio-agent-client';
import type { StudioMediaReviewEvidence } from '@/lib/studio-native-review';
import { StudioShareConfirmation } from './studio-share-confirmation';
import type { StudioAgentRun } from '@/lib/studio-agent-runs';
import {
  AgentRunActivity,
  SearchSources,
  SubagentConversation,
  ToolIcon,
} from './agent-run-activity';
import { useChatFollow } from '@/hooks/use-chat-follow';
import { ChatMarkdown } from './chat-markdown';
import { BrandQuestion, type BrandClarification } from './design-direction';

/** Saved generation results say "design"; the organizer's word for it is "poster". */
function assistantWords(text: string) {
  return text === 'Your design is ready.' ? 'Your poster is ready.' : text;
}

function CopyMessage({ text }: { text: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'error'>('idle');
  useEffect(() => {
    if (state === 'idle') return;
    const timer = window.setTimeout(() => setState('idle'), 2000);
    return () => window.clearTimeout(timer);
  }, [state]);
  return (
    <span className="event-chat-copy" data-state={state}>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={
                state === 'copied' ? 'Message copied' : 'Copy message'
              }
              onClick={() => {
                void navigator.clipboard.writeText(text).then(
                  () => setState('copied'),
                  () => setState('error'),
                );
              }}
            />
          }
        >
          {state === 'copied' ? <Check size={14} /> : <Copy size={14} />}
        </TooltipTrigger>
        <TooltipContent role="tooltip">
          {state === 'copied' ? 'Message copied' : 'Copy message'}
        </TooltipContent>
      </Tooltip>
      {state === 'error' && <output>Could not copy</output>}
    </span>
  );
}

/** Provider tool activity journaled by voice (see lib/studio-grok-activity). */
const TOOL_NOTICE =
  /^(Web search|Human transfer) (requested|failed|completed|reported connected|result received)\b/;
function ToolNotice({ text }: { text: string }) {
  const [heading, ...rest] = text.split('\n');
  const body = rest.join('\n').trim();
  const tool = heading.startsWith('Human') ? 'call_human' : 'search_web';
  const state = /failed/.test(heading)
    ? 'failed'
    : /requested/.test(heading)
      ? 'requested'
      : 'completed';
  if (!body)
    return (
      <p className="event-chat-notice" data-status={state}>
        <ToolIcon tool={tool} />
        <span>{heading}</span>
      </p>
    );
  return (
    <details className="agent-tool event-chat-notice" data-status={state} open>
      <summary>
        <ToolIcon tool={tool} />
        <span className="agent-tool-label">{heading}</span>
        <ChevronDown className="agent-disclosure" aria-hidden="true" />
      </summary>
      <div className="agent-tool-result">
        <SearchSources summary={body} />
      </div>
    </details>
  );
}

// Reviews carry a plain label and an exact JSON snapshot; show the snapshot
// as readable fields rather than raw JSON. Identifiers stay out of view.
const HIDDEN_REVIEW_KEYS = /^(id|.*Id|revision|eventId)$/;
const reviewKey = (key: string) => {
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replaceAll('_', ' ')
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};
type ReviewField = { key: string; label: string; value?: string; depth: number };
function reviewFields(value: unknown, depth = 0, path = ''): ReviewField[] {
  if (!value || typeof value !== 'object' || depth > 3) return [];
  const fields: ReviewField[] = [];
  for (const [key, item] of Object.entries(value)) {
    if (HIDDEN_REVIEW_KEYS.test(key) || item === null || item === '') continue;
    const id = path + '.' + key;
    if (Array.isArray(item) && item.every((entry) => typeof entry !== 'object'))
      fields.push({ key: id, label: reviewKey(key), value: item.join(', '), depth });
    else if (Array.isArray(item))
      fields.push({ key: id, label: reviewKey(key), value: `${item.length} items`, depth });
    else if (typeof item === 'object') {
      fields.push({ key: id, label: reviewKey(key), depth });
      fields.push(...reviewFields(item, depth + 1, id));
    } else
      fields.push({
        key: id,
        label: reviewKey(key),
        value: typeof item === 'boolean' ? (item ? 'Yes' : 'No') : String(item),
        depth,
      });
  }
  return fields;
}
function ReviewSummary({ summary }: { summary: string }) {
  const split = summary.indexOf('\n');
  const label = split < 0 ? summary : summary.slice(0, split);
  let fields: ReviewField[] = [];
  if (split >= 0)
    try {
      fields = reviewFields(JSON.parse(summary.slice(split + 1)));
    } catch {
      return <p>{summary}</p>;
    }
  return (
    <>
      <p>{label}</p>
      {fields.length > 0 && (
        <dl className="event-chat-review-fields">
          {fields.map((field) => (
            <div key={field.key} data-depth={field.depth}>
              <dt>{field.label}</dt>
              {field.value !== undefined && <dd>{field.value}</dd>}
            </div>
          ))}
        </dl>
      )}
    </>
  );
}
const destructiveReview = (args: unknown) => {
  const value = args as { action?: unknown; operation?: { action?: unknown } };
  const action = value?.operation?.action ?? value?.action;
  return typeof action === 'string' && /^(delete|remove)/.test(action);
};

function ConfirmationIcon({ tool }: { tool: string }) {
  return (
    <span className="event-chat-confirmation-icon" aria-hidden="true">
      <ToolIcon tool={tool} size={16} />
    </span>
  );
}

export function EventChat({
  campaign,
  posterMaking = false,
  onChoosePoster,
  busy,
  progress,
  onCanvas,
  error,
  confirmation,
  onConfirm,
  onDecline,
  onStarter,
  runs = [],
  onStopChild,
  runHistoryError,
  runHistoryNextCursor,
  onRetryRuns,
  voiceActive = false,
  voiceMessages = [],
  clarification,
  nativeControl,
  onVisibleActivity,
  focusActivity,
  openedAt,
}: {
  campaign: Campaign;
  /** Posters to choose from that have no canvas yet are still being made. */
  posterMaking?: boolean;
  onChoosePoster?: (id: string) => void;
  busy: boolean;
  progress: string;
  onCanvas: (id: string) => void;
  error?: string | null;
  confirmation?: StudioAgentConfirmation | null;
  onConfirm?: (id: string, evidence?: StudioMediaReviewEvidence) => void;
  onDecline?: (id: string) => void;
  onStarter?: (text: string) => void;
  runs?: StudioAgentRun[];
  onStopChild?: (id: string) => void;
  runHistoryError?: string | null;
  runHistoryNextCursor?: string | null;
  onRetryRuns?: () => void;
  voiceActive?: boolean;
  voiceMessages?: StoredEventMessage[];
  clarification?: BrandClarification;
  nativeControl?: { label: string; onOpen: () => void; onDismiss: () => void };
  /** Reports which running tool/subagent rows are on screen. */
  onVisibleActivity?: (ids: ReadonlySet<string>) => void;
  /** Scrolls a row from the Running panel into view. */
  focusActivity?: { key: string; at: number } | null;
  /** When the organizer opened the panel; rows created from then on ease in. */
  openedAt?: number;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const anchor = useRef<ConversationScrollAnchor | null>(null);
  const previousScrollTop = useRef(0);
  const cache = useReadCache();
  const [selection, setSelection] = useState<{
    eventId: string;
    childId: string;
  } | null>(null);
  const parentScroll = useRef(0);
  const parentFollowing = useRef(true);
  const follow = useChatFollow(viewport, following);
  const [transcript, setTranscript] = useState<HTMLDivElement | null>(null);
  const returningFromAgent = useRef<string | null>(null);
  const restoredParentScroll = useRef(false);
  const selectedAgent =
    selection?.eventId === campaign.id
      ? runs
          .flatMap((run) => run.children)
          .find((child) => child.id === selection.childId)
      : undefined;
  const selectedAgentId = selectedAgent?.id;
  useLayoutEffect(() => {
    if (selectedAgentId) {
      viewport.current
        ?.querySelector<HTMLElement>('.agent-conversation-header h2')
        ?.focus();
      if (viewport.current) viewport.current.scrollTop = 0;
    } else if (returningFromAgent.current) {
      if (viewport.current) viewport.current.scrollTop = parentScroll.current;
      following.current = parentFollowing.current;
      viewport.current
        ?.querySelector<HTMLElement>(
          '[data-agent-id="' + CSS.escape(returningFromAgent.current) + '"]',
        )
        ?.focus({ preventScroll: true });
      returningFromAgent.current = null;
      restoredParentScroll.current = true;
    }
  }, [selectedAgentId]);
  function openAgent(id: string) {
    parentScroll.current = viewport.current?.scrollTop ?? 0;
    parentFollowing.current = following.current;
    setSelection({ eventId: campaign.id, childId: id });
  }
  function closeAgent() {
    returningFromAgent.current = selectedAgentId ?? null;
    setSelection(null);
  }
  const [dismissedStarters, setDismissedStarters] = useState<string | null>(
    null,
  );
  const [scrollState, setScrollState] = useState({
    eventId: campaign.id,
    cache,
    bottom: true,
  });
  const atBottom =
    scrollState.eventId !== campaign.id ||
    scrollState.cache !== cache ||
    scrollState.bottom;
  const [reader, setReader] = useState(
    () => new EventConversationHistory(cache, campaign.id, campaign.revision),
  );
  const history = useMemo(
    () =>
      reader.cache === cache &&
      reader.eventId === campaign.id &&
      reader.revision === campaign.revision
        ? reader
        : new EventConversationHistory(
            cache,
            campaign.id,
            campaign.revision,
            reader,
          ),
    [cache, campaign.id, campaign.revision, reader],
  );
  if (history !== reader) {
    // Initialize from the receiving scope before it can render. A revision keeps
    // known rows; another Event or authenticated session starts independently.
    setReader(history);
  }
  const saved = useSyncExternalStore(
    history.subscribe,
    history.snapshot,
    history.snapshot,
  );
  const messages = useMemo(
    () =>
      mergeEventConversation(
        mergeStoredEventMessages(saved.messages, voiceMessages),
        campaign.messages ?? [],
      ),
    [saved.messages, voiceMessages, campaign.messages],
  );
  const { unanchoredRuns, runsByMessage } = useMemo(() => {
    const messageIds = new Set(messages.map((message) => message.id));
    const unanchoredRuns: StudioAgentRun[] = [];
    const runsByMessage = new Map<string, StudioAgentRun[]>();
    for (const run of runs) {
      if (!messageIds.has(run.userMessageId)) {
        unanchoredRuns.push(run);
        continue;
      }
      const grouped = runsByMessage.get(run.userMessageId);
      if (grouped) grouped.push(run);
      else runsByMessage.set(run.userMessageId, [run]);
    }
    return { unanchoredRuns, runsByMessage };
  }, [messages, runs]);
  const taskResults = useMemo(
    () => voiceTaskResults(campaign.id, messages, runs),
    [campaign.id, messages, runs],
  );
  const taskResultIds = new Set(
    Array.from(taskResults.values(), (message) => message.id),
  );
  const canvases = canvasesFor(campaign);
  // Rows created after this conversation's history settled animate in; the
  // restored history and earlier pages appear in place.
  const settled = saved.loaded || !canReadEventConversation(campaign.id);
  const [entered, setEntered] = useState<{
    eventId: string;
    cache: typeof cache;
    at: number;
  } | null>(null);
  if (
    settled &&
    (entered?.eventId !== campaign.id || entered.cache !== cache)
  )
    setEntered({ eventId: campaign.id, cache, at: new Date().getTime() });
  // Opened by a send from the page: that message exists before the transcript mounts, and it
  // shows before the saved history settles, yet it still eases in. Older rows stay in place.
  const [mountedAt] = useState(() => new Date().getTime());
  const since =
    openedAt !== undefined && openedAt <= mountedAt && mountedAt - openedAt < 2000
      ? openedAt
      : entered?.eventId === campaign.id && entered.cache === cache
        ? entered.at
        : undefined;
  const fresh = (time: string | undefined) =>
    since !== undefined && !!time && Date.parse(time) >= since;
  const revealedAt = useRef(0);
  useLayoutEffect(() => {
    following.current = true;
    anchor.current = null;
    previousScrollTop.current = 0;
    revealedAt.current = 0;
  }, [campaign.id, cache]);
  useLayoutEffect(() => {
    return history.observeChanges(() => {
      const node = viewport.current;
      if (!node || following.current || anchor.current) return;
      anchor.current = captureConversationAnchor(node);
    });
  }, [history]);
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void history.loadLatest();
    });
    return () => {
      cancelled = true;
      history.cancel();
    };
  }, [history]);
  useLayoutEffect(() => {
    const node = viewport.current;
    if (!node || selectedAgentId) return;
    if (restoredParentScroll.current) {
      restoredParentScroll.current = false;
      return;
    }
    if (following.current) {
      // The first reveal lands at the end at once; later growth glides.
      if (!settled) revealedAt.current = 0;
      else if (!revealedAt.current) revealedAt.current = performance.now();
      follow.toEnd(
        !revealedAt.current || performance.now() - revealedAt.current < 400,
      );
    } else if (anchor.current) {
      restoreConversationAnchor(node, anchor.current);
    }
    anchor.current = null;
  }, [
    messages,
    saved.loading,
    saved.error,
    busy,
    progress,
    confirmation,
    error,
    runs,
    selectedAgentId,
    settled,
    follow,
  ]);
  // The Running panel lists work that is off screen; report what is visible
  // whenever the transcript scrolls, grows or changes.
  const reportedActivity = useRef('');
  const measureFrame = useRef(0);
  const measureActivity = useCallback(() => {
    if (!onVisibleActivity) return;
    cancelAnimationFrame(measureFrame.current);
    measureFrame.current = requestAnimationFrame(() => {
      const node = viewport.current;
      const ids = new Set<string>();
      if (selectedAgentId) ids.add('agent:' + selectedAgentId);
      if (node) {
        const bounds = node.getBoundingClientRect();
        for (const row of node.querySelectorAll<HTMLElement>(
          '[data-activity-id]',
        )) {
          const rect = row.getBoundingClientRect();
          if (
            row.getClientRects().length &&
            rect.bottom > bounds.top + 8 &&
            rect.top < bounds.bottom - 8
          )
            ids.add(row.dataset.activityId!);
        }
      }
      const key = [...ids].sort().join('|');
      if (key === reportedActivity.current) return;
      reportedActivity.current = key;
      onVisibleActivity(ids);
    });
  }, [onVisibleActivity, selectedAgentId]);
  useEffect(() => {
    measureActivity();
  }, [measureActivity, runs, transcript]);
  useEffect(() => {
    if (!transcript) return;
    const observer = new ResizeObserver(measureActivity);
    observer.observe(transcript);
    return () => observer.disconnect();
  }, [transcript, measureActivity]);
  useEffect(
    () => () => {
      cancelAnimationFrame(measureFrame.current);
      onVisibleActivity?.(new Set());
      reportedActivity.current = '';
    },
    [onVisibleActivity],
  );
  const focusedActivity = useRef(0);
  // A Running panel request returns to the parent list before scrolling.
  const [focusSeen, setFocusSeen] = useState(0);
  if (focusActivity && focusActivity.at !== focusSeen) {
    setFocusSeen(focusActivity.at);
    if (selection) setSelection(null);
  }
  useLayoutEffect(() => {
    if (!focusActivity || focusActivity.at === focusedActivity.current) return;
    if (selectedAgentId) return;
    const row = viewport.current?.querySelector<HTMLElement>(
      '[data-activity-id="' + CSS.escape(focusActivity.key) + '"]',
    );
    if (!row) return;
    focusedActivity.current = focusActivity.at;
    following.current = false;
    const folded = row.closest('details:not([open])');
    if (folded instanceof HTMLDetailsElement) folded.open = true;
    const reduce =
      document.documentElement.dataset.reduceMotion === 'true' ||
      matchMedia('(prefers-reduced-motion: reduce)').matches;
    row.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
    row.dataset.flash = 'true';
    window.setTimeout(() => delete row.dataset.flash, 1400);
  }, [focusActivity, selectedAgentId, runs]);
  useEffect(() => {
    // Images, expanding rows and late layout grow the transcript without a
    // React change; keep following them.
    if (!transcript || selectedAgentId) return;
    const observer = new ResizeObserver(() => {
      if (following.current && revealedAt.current) follow.toEnd();
    });
    observer.observe(transcript);
    return () => observer.disconnect();
  }, [transcript, selectedAgentId, follow]);
  function loadOlder() {
    following.current = false;
    void history.loadOlder(new Set(messages.map((message) => message.id)));
  }
  function poster(id: string) {
    const canvas = canvases.find((value) => value.id === id);
    if (!canvas || !canvas.document.layers.length) return null;
    return (
      <figure key={canvas.id} className="event-chat-poster">
        <button
          type="button"
          aria-label={'Open ' + canvas.name + ' in Poster'}
          title={'Open ' + canvas.name + ' in Poster'}
          onClick={() => onCanvas(canvas.id)}
        >
          <Poster document={canvas.document} format={canvas.format} />
          <ArrowUpRight className="event-chat-poster-open" aria-hidden="true" />
        </button>
      </figure>
    );
  }
  function runActivity(run: StudioAgentRun) {
    const result = taskResults.get(run.id);
    return (
      <AgentRunActivity
        key={run.id}
        run={run}
        onOpen={openAgent}
        since={since}
        result={
          result
            ? {
                id: result.id,
                content: (
                  <div className="event-chat-turn assistant">
                    <div>
                      {!!result.attachments?.length && (
                        <ChatImages images={result.attachments} sent />
                      )}
                      {!!result.text && <ChatMarkdown text={result.text} />}
                      {!!result.canvasIds?.length && (
                        <div className="event-chat-results">
                          {result.canvasIds.map(poster)}
                        </div>
                      )}
                    </div>
                    {result.text && <CopyMessage text={result.text} />}
                  </div>
                ),
              }
            : undefined
        }
      />
    );
  }
  const hasContent =
    messages.length ||
    confirmation ||
    error ||
    busy ||
    runs.length ||
    runHistoryError ||
    saved.error ||
    saved.loading ||
    (canReadEventConversation(campaign.id) && !saved.loaded);
  return (
    <section className="event-chat-screen" aria-label="Event conversation">
      <div
        ref={viewport}
        className="event-chat-scroll"
        onScroll={(event) => {
          const node = event.currentTarget;
          measureActivity();
          const movingUp = node.scrollTop < previousScrollTop.current;
          previousScrollTop.current = node.scrollTop;
          const bottom = follow.observe(node) < 72 || following.current;
          // Scroll position changes every pixel; only the derived bottom
          // state affects rendering, so keep the previous state to avoid
          // re-rendering the transcript mid-scroll.
          setScrollState((previous) =>
            previous.eventId === campaign.id &&
            previous.cache === cache &&
            previous.bottom === bottom
              ? previous
              : { eventId: campaign.id, cache, bottom },
          );
          if (
            node.scrollTop < 80 &&
            movingUp &&
            !bottom &&
            saved.nextCursor &&
            !saved.loading &&
            !saved.error
          )
            loadOlder();
        }}
      >
        {selectedAgent ? (
          <SubagentConversation
            child={selectedAgent}
            onBack={closeAgent}
            onStop={(id) => onStopChild?.(id)}
            parentNeedsReview={!!confirmation}
            voiceActive={voiceActive}
          />
        ) : !hasContent ? (
          <div className="event-chat-empty">
            <h1>Chat</h1>
            {onStarter &&
              dismissedStarters !== campaign.id &&
              !cache.peekState('chat-starters-dismissed:' + campaign.id) && (
                <fieldset
                  className="event-chat-starters"
                  aria-label="Start a conversation"
                >
                  {[
                    ['Plan an event', 'Help me plan an event. '],
                    ['Create a poster', 'Create a poster for '],
                    ['Prepare promotion', 'Help me prepare promotion for '],
                  ].map(([label, text]) => (
                    <Button
                      key={label}
                      variant="outline"
                      onClick={() => onStarter(text)}
                    >
                      {label}
                      <ArrowUpRight size={15} aria-hidden="true" />
                    </Button>
                  ))}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      cache.rememberState(
                        'chat-starters-dismissed:' + campaign.id,
                        true,
                      );
                      setDismissedStarters(campaign.id);
                    }}
                  >
                    Dismiss suggestions
                  </Button>
                </fieldset>
              )}
          </div>
        ) : (
          <div
            ref={setTranscript}
            className="event-chat-transcript"
            role="log"
            aria-label="Conversation"
            aria-live={saved.loading === 'older' ? 'off' : 'polite'}
            aria-relevant="additions"
          >
            {/* The history control mounts only for initial load, errors, and
                earlier pages. Background refreshes after a revision save keep
                known content visible instead of shifting the transcript. */}
            {(saved.nextCursor ||
              saved.error ||
              (!saved.loaded && canReadEventConversation(campaign.id))) && (
              <section
                className="flex flex-col items-center gap-2"
                aria-label="Conversation history"
              >
                {saved.error && (
                  <p className="event-chat-error" role="alert">
                    {saved.error}
                  </p>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={
                    saved.loading === 'older' ||
                    (!saved.loaded && !saved.error)
                  }
                  onClick={() => {
                    if (saved.error)
                      void history.retry(
                        new Set(messages.map((message) => message.id)),
                      );
                    else if (saved.nextCursor && saved.loaded) loadOlder();
                    else void history.loadLatest(true);
                  }}
                >
                  {(saved.loading === 'older' ||
                    (!saved.loaded && !saved.error)) && (
                    <LoaderCircle
                      size={15}
                      className="animate-spin"
                      aria-hidden="true"
                    />
                  )}
                  {saved.loading === 'older' ||
                  (!saved.loaded && !saved.error)
                    ? 'Loading history…'
                    : saved.error
                      ? 'Retry history'
                      : saved.nextCursor
                        ? 'Load earlier messages'
                        : 'Load history'}
                </Button>
              </section>
            )}
            {runHistoryError && (
              <output className="agent-history-error">
                <span>{runHistoryError}</span>
                <Button variant="ghost" size="sm" onClick={onRetryRuns}>
                  Retry activity
                </Button>
              </output>
            )}
            {runHistoryNextCursor && !runHistoryError && (
              <Button variant="ghost" size="sm" onClick={onRetryRuns}>
                Load earlier activity
              </Button>
            )}
            {unanchoredRuns.map(runActivity)}
            {messages
              .filter((message) => !taskResultIds.has(message.id))
              // A row of posters to choose from is saved when they are requested, just before the
              // reply that announces them; it reads after that reply.
              .reduce<typeof messages>((list, message) => {
                const last = list.at(-1);
                if (last?.posterChoice && message.role === 'assistant' && !message.posterChoice)
                  list.splice(-1, 0, message);
                else list.push(message);
                return list;
              }, [])
              .map((message) => (
                <Fragment key={message.id}>
                  {message.role === 'assistant' &&
                  message.source === 'voice' &&
                  !message.attachments?.length &&
                  !message.canvasIds?.length &&
                  TOOL_NOTICE.test(message.text) ? (
                    <div
                      className="event-chat-turn assistant"
                      data-enter={fresh(message.createdAt) || undefined}
                    >
                      <ToolNotice text={message.text} />
                    </div>
                  ) : (
                  <div
                    className={'event-chat-turn ' + message.role}
                    data-enter={fresh(message.createdAt) || undefined}
                  >
                    <article
                      className={'event-chat-message ' + message.role}
                      data-message-id={message.id}
                      aria-label={
                        message.role === 'user' ? 'Your message' : undefined
                      }
                    >
                      {/* The row continues the reply that announced it, so it carries no second name. */}
                      {((message.role === 'assistant' && !message.posterChoice) ||
                        message.source === 'voice') && (
                        <span className="event-chat-author">
                          {message.role === 'assistant' && 'Irsal'}
                          {message.source === 'voice' && (
                            <Mic size={12} aria-label="Voice message" />
                          )}
                        </span>
                      )}
                      {!!message.attachments?.length && (
                        <ChatImages images={message.attachments} sent />
                      )}
                      {!!message.text &&
                        (message.role === 'assistant' ? (
                          <ChatMarkdown text={assistantWords(message.text)} />
                        ) : (
                          <div className="event-chat-text">{message.text}</div>
                        ))}
                      {message.posterChoice ? (
                        <PosterChoices
                          candidates={(campaign.posterChoice?.id === message.id
                            ? campaign.posterChoice.canvasIds
                            : (message.canvasIds ?? [])
                          ).map((id) => ({
                            id,
                            canvas: canvases.find(
                              (canvas) => canvas.id === id && canvas.document.layers.length,
                            ),
                          }))}
                          chosenId={campaign.poster?.canvasId}
                          making={posterMaking && campaign.posterChoice?.id === message.id}
                          name={campaign.name}
                          onChoose={(id) => onChoosePoster?.(id)}
                          onOpen={onCanvas}
                        />
                      ) : (
                        !!message.canvasIds?.length && (
                          <div className="event-chat-results">
                            {message.canvasIds.map(poster)}
                          </div>
                        )
                      )}
                    </article>
                    {/* A poster turn's line is a status; its copy icon would sit under the poster, far from the words. */}
                    {message.text && !message.canvasIds?.length && <CopyMessage text={message.text} />}
                  </div>
                  )}
                  {runsByMessage.get(message.id)?.map(runActivity)}
                </Fragment>
              ))}
            {voiceActive && clarification && (
              <BrandQuestion
                key={`${clarification.index}-${clarification.part}`}
                value={clarification}
              />
            )}
            {confirmation?.review ? (
              <StudioShareConfirmation
                key={confirmation.review.id}
                review={confirmation.review}
                eventId={campaign.id}
                revision={campaign.revision}
                onConfirm={onConfirm}
                onDecline={onDecline}
              />
            ) : (
              confirmation && (
                <section
                  className="event-chat-confirmation"
                  aria-label="Review assistant action"
                  data-tool={confirmation.command.tool}
                >
                  <h2>
                    <ConfirmationIcon tool={confirmation.command.tool} />
                    {confirmation.command.tool === 'call_human'
                      ? 'Call team support?'
                      : 'Review before continuing'}
                  </h2>
                  <ReviewSummary summary={confirmation.summary} />
                  <div>
                    <Button
                      variant={
                        destructiveReview(confirmation.command.args)
                          ? 'destructive'
                          : 'default'
                      }
                      disabled={confirmation.command.tool === 'submit_share'}
                      onClick={() =>
                        onConfirm?.(confirmation.command.operationId)
                      }
                    >
                      Confirm
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() =>
                        onDecline?.(confirmation.command.operationId)
                      }
                    >
                      Cancel
                    </Button>
                  </div>
                </section>
              )
            )}
            {nativeControl && (
              <section
                className="agent-native-control"
                aria-label="Native controls"
              >
                <span>Continue in {nativeControl.label}</span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={nativeControl.onOpen}
                >
                  Open controls
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={nativeControl.onDismiss}
                >
                  Dismiss
                </Button>
              </section>
            )}
            {error && (
              <p className="event-chat-error" role="alert">
                {error}
              </p>
            )}
            {busy &&
              !confirmation &&
              !runs.some(
                (run) => run.status === 'thinking' || run.status === 'working',
              ) && (
                <output className="event-chat-working">
                  <LoaderCircle size={15} className="animate-spin" />
                  <span>{progress}</span>
                </output>
              )}
          </div>
        )}
      </div>
      {!selectedAgent && !!hasContent && (
        <Button
          variant="outline"
          size="icon-sm"
          className="event-chat-bottom"
          aria-label="Latest message"
          data-visible={!atBottom}
          inert={atBottom}
          aria-hidden={atBottom || undefined}
          onClick={() => {
            following.current = true;
            anchor.current = null;
            follow.toEnd();
          }}
        >
          <ArrowDown size={17} />
        </Button>
      )}
    </section>
  );
}
