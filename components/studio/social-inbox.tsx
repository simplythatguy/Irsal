'use client';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowUp,
  ArrowUpRight,
  ChevronLeft,
  Check,
  CheckCheck,
  LoaderCircle,
  MailCheck,
  MoreHorizontal,
  ImagePlus,
  Paperclip,
  SquarePen,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { api } from '@/lib/client';
import { useStudioLocation, openStudioView } from '@/hooks/use-studio-location';
import { useStudioState } from '@/hooks/use-studio-state';
import { uploadSocialMedia } from '@/lib/social-client';
import type { SocialMedia } from '@/lib/social-contract';
import { socialWrite } from '@/lib/social-operation-client';
import type {
  InboxConversation,
  InboxList,
  InboxThread,
} from '@/lib/social-inbox-contract';
import { useReadCache } from './read-cache';
import { SocialTemplateDialog } from './social-template-dialog';
import { ReadPlaceholder } from './read-placeholder';
import { SearchField } from './search-field';
import { useComposerExpand } from './composer-expand';
import { AccountChoice, InboxAvatar, TipButton, accountLabel, groupByRecency, platformName } from './inbox-parts';
import { clockTime, dayKey, dayLabel, momentLabel, shortTime } from '@/lib/moment-label';
const base = '/api/social/inbox';
export const prefetchInbox = (cache: ReturnType<typeof useReadCache>) =>
  void cache.read(base, (sharedSignal) =>
    api<InboxList>(base, { signal: sharedSignal }),
  ).catch(() => {});
const when = (date: string | null) => (date ? momentLabel(date) : '');
type Draft = {
  text: string;
  requestId: string;
  locked: boolean;
  media?: SocialMedia;
  mediaExpires?: number;
};
function Thread({
  selected,
  accountName,
  onBack,
  onChanged,
  onTemplate,
}: {
  selected: InboxConversation;
  accountName: string;
  onBack: () => void;
  onChanged: () => void;
  /** Opens the template sender, the one way to reach a WhatsApp contact once the reply window closes. */
  onTemplate?: () => void;
}) {
  const cache = useReadCache(),
    key = `inbox-thread:${selected.accountId}:${selected.id}`,
    draftKey = `inbox-draft:${selected.accountId}:${selected.id}`;
  const [thread, setThread] = useState<InboxThread | null>(
    () => cache.peek(key) ?? null,
  );
  const [draft, setDraft] = useState<Draft>(
    () =>
      cache.peekState(draftKey) ?? {
        text: '',
        requestId: crypto.randomUUID(),
        locked: false,
      },
  );
  const [acceptedMessage, setAcceptedMessage] = useState<string | null>(null);
  const [uploading, setUploading] = useState<number | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const { ref: composerRef, expanded, button: expandButton } = useComposerExpand(draft.text);
  const uploadAbort = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false),
    [sending, setSending] = useState(false),
    [error, setError] = useState('');
  const active = useRef<AbortController | null>(null),
    mounted = useRef(true),
    sendLock = useRef(false);
  const draftRef = useRef(draft);
  const updateDraft = (next: Draft) => {
    draftRef.current = next;
    cache.rememberState(draftKey, next);
    setDraft(next);
  };
  const load = useCallback(
    async (cursor?: string, quiet = false, force = false) => {
      active.current?.abort();
      const controller = new AbortController();
      active.current = controller;
      if (!quiet) {
        setBusy(true);
        setError('');
      }
      try {
        const q = new URLSearchParams({
          account: selected.accountId,
          conversation: selected.id,
        });
        if (cursor) q.set('cursor', cursor);
        const result = await cache.read<InboxThread>(
          cursor ? `${base}?${q}` : key,
          (sharedSignal) => api<InboxThread>(`${base}?${q}`, { signal: sharedSignal }),
          quiet || force,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setThread((previous) => {
          const merged =
            (cursor || quiet) && previous
              ? {
                  ...result,
                  messages: [
                    ...new Map(
                      [...previous.messages, ...result.messages].map((m) => [
                        m.id,
                        m,
                      ]),
                    ).values(),
                  ].sort((a, b) =>
                    (a.createdAt ?? '').localeCompare(b.createdAt ?? ''),
                  ),
                  nextCursor: quiet ? previous.nextCursor : result.nextCursor,
                }
              : result;
          cache.remember(key, merged);
          return merged;
        });
      } catch (e) {
        if (!controller.signal.aborted) setError((e as Error).message);
      } finally {
        if (!controller.signal.aborted && !quiet) setBusy(false);
        if (active.current === controller) active.current = null;
      }
    },
    [cache, key, selected.accountId, selected.id],
  );
  useEffect(() => {
    mounted.current = true;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void load();
    });
    const refresh = () => {
      if (
        document.visibilityState === 'visible' &&
        !active.current &&
        !sendLock.current
      )
        void load(undefined, true);
    };
    const timer = window.setInterval(refresh, 15000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
      cancelled = true;
      mounted.current = false;
      active.current?.abort();
      uploadAbort.current?.abort();
    };
  }, [load]);
  const send = async () => {
    if (
      sendLock.current ||
      uploading !== null ||
      (!draft.text.trim() && !draft.media) ||
      (!thread?.canReply && !draft.locked)
    )
      return;
    sendLock.current = true;
    setSending(true);
    setError('');
    const attempt = { ...draft, locked: true };
    updateDraft(attempt);
    try {
      const result = await socialWrite(
        base,
        {
          requestId: attempt.requestId,
          accountId: selected.accountId,
          conversationId: selected.id,
          message: attempt.text,
          media: attempt.media,
          mediaExpires: attempt.mediaExpires,
        },
        'POST',
        draft.locked,
      );
      if (result.status === 'accepted') {
        if (mounted.current) setAcceptedMessage(result.messageId ?? null);
        const cleared = {
          text: '',
          requestId: crypto.randomUUID(),
          locked: false,
        };
        draftRef.current = cleared;
        cache.rememberState(draftKey, cleared);
        if (mounted.current) onChanged();
        if (mounted.current) setDraft(cleared);
      } else if (result.status === 'failed') {
        const editable = {
          ...attempt,
          locked: false,
          requestId: crypto.randomUUID(),
        };
        draftRef.current = editable;
        cache.rememberState(draftKey, editable);
        if (mounted.current) setDraft(editable);
      }
      if (mounted.current) {
        await load(undefined, false, true);
        setError(
          result.error ??
            (result.status === 'sending'
              ? 'Your message is still sending. Its receipt appears here when the platform confirms it.'
              : ''),
        );
      }
    } catch (e) {
      if (mounted.current) {
        setError((e as Error).message);
        if ((e as { safeToEdit?: boolean }).safeToEdit)
          updateDraft({ ...attempt, locked: false });
      }
    } finally {
      sendLock.current = false;
      if (mounted.current) setSending(false);
    }
  };
  const attach = async (file: File) => {
    if (draft.locked || sendLock.current) return;
    if (!['image/jpeg', 'video/mp4'].includes(file.type)) {
      setError('Choose a JPEG poster or MP4 video.');
      return;
    }
    const max = file.type === 'image/jpeg' ? 5_000_000 : 16_000_000;
    if (file.size > max) {
      setError(`Choose a file smaller than ${max / 1_000_000} MB.`);
      return;
    }
    const controller = new AbortController();
    uploadAbort.current = controller;
    setUploading(0);
    setError('');
    try {
      const media = await uploadSocialMedia(file, file.name, {
        signal: controller.signal,
        onProgress: (p) => {
          if (mounted.current) setUploading(p);
        },
      });
      if (mounted.current)
        updateDraft({
          ...draftRef.current,
          media,
          mediaExpires: Math.floor(Date.now() / 1000) + 23 * 3600,
        });
    } catch (e) {
      if (mounted.current && !controller.signal.aborted)
        setError((e as Error).message);
    } finally {
      if (mounted.current) setUploading(null);
    }
  };
  const changeStatus = async (action: 'archive' | 'reopen' | 'read') => {
    if (sendLock.current) return;
    sendLock.current = true;
    setSending(true);
    setError('');
    try {
      const result = await socialWrite(
        base,
        {
          requestId: crypto.randomUUID(),
          accountId: selected.accountId,
          conversationId: selected.id,
          action,
        },
        'PATCH',
      );
      if (result.status === 'accepted') {
        await load(undefined, false, true);
        if (mounted.current) onChanged();
      } else
        setError(
          result.error ?? 'The conversation update is still being checked.',
        );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      sendLock.current = false;
      setSending(false);
    }
  };
  const unconfirmed =
    thread?.operations.filter((o) =>
      ['sending', 'unconfirmed'].includes(o.status),
    ) ?? [];
  const name = thread?.conversation.name ?? selected.name;
  const messages = thread?.messages ?? [];
  const now = new Date();
  const replyBlocked = !!thread && !thread.canReply && !draft.locked;
  const canSend =
    !sending &&
    uploading === null &&
    (thread?.canReply || draft.locked) &&
    (!!draft.text.trim() || !!draft.media);
  return (
    <section className="inbox-thread" aria-label={`Conversation with ${name}`}>
      <header className="inbox-thread-heading">
        <Button
          variant="ghost"
          size="icon"
          onClick={onBack}
          aria-label="Back to conversations"
          className="inbox-back"
        >
          <ChevronLeft size={20} />
        </Button>
        <InboxAvatar name={name} platform={selected.platform} />
        <div className="inbox-thread-who">
          <h2 dir="auto">{name}</h2>
          <p>
            {['On ' + platformName(selected.platform), accountLabel(accountName, selected.platform), selected.sandbox ? 'Sandbox' : '']
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <div className="inbox-thread-tools">
          {thread && (
            <>
              <TipButton
                label="Mark read"
                disabled={sending}
                onClick={() => void changeStatus('read')}
              >
                <MailCheck size={17} />
              </TipButton>
              <TipButton
                label={
                  thread.conversation.status === 'archived'
                    ? 'Reopen'
                    : 'Archive'
                }
                disabled={sending}
                onClick={() =>
                  void changeStatus(
                    thread.conversation.status === 'archived'
                      ? 'reopen'
                      : 'archive',
                  )
                }
              >
                {thread.conversation.status === 'archived' ? (
                  <ArchiveRestore size={17} />
                ) : (
                  <Archive size={17} />
                )}
              </TipButton>
            </>
          )}
        </div>
      </header>
      {!thread && busy ? (
        <ReadPlaceholder label="Opening conversation" />
      ) : (
        <div className="inbox-messages" aria-live="polite" aria-busy={busy}>
          {selected.sandbox && (
            <p className="inbox-notice">
              Test conversation · messages go only to your activated sandbox
              phone.
            </p>
          )}
          {thread?.nextCursor && (
            <Button
              variant="ghost"
              size="sm"
              className="inbox-earlier"
              disabled={busy}
              data-prefetch-read={`${base}?${new URLSearchParams({ account: selected.accountId, conversation: selected.id, cursor: thread.nextCursor })}`}
              onClick={() => void load(thread.nextCursor!)}
            >
              Load earlier messages
            </Button>
          )}
          {messages.map((m, index) => {
            const at = m.createdAt ? new Date(m.createdAt) : null;
            const previous = messages[index - 1]?.createdAt;
            const next = messages[index + 1];
            const newDay =
              at && (!previous || dayKey(new Date(previous)) !== dayKey(at));
            const endsRun =
              !next ||
              next.direction !== m.direction ||
              !at ||
              !next.createdAt ||
              Date.parse(next.createdAt) - at.getTime() > 10 * 60_000;
            return (
              <Fragment key={m.id}>
                {newDay && (
                  <p className="ibx-day">
                    {dayLabel(at, now)}
                  </p>
                )}
                <article
                  className={`inbox-message ${m.direction}`}
                  data-run-end={endsRun || undefined}
                >
                  <div className="inbox-bubble">
                    <p dir="auto">{m.text}</p>
                    {m.attachments.map((a, i) => (
                      <a
                        key={a.url + i}
                        href={a.url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {a.name} <ArrowUpRight size={13} />
                      </a>
                    ))}
                  </div>
                  {(endsRun || m.direction === 'outgoing') && (
                    <small>
                      {at && (
                        <time dateTime={m.createdAt ?? undefined} title={when(m.createdAt)}>
                          {clockTime(at)}
                        </time>
                      )}
                      {m.direction === 'outgoing' && (
                        <span>
                          {m.status === 'read' ? (
                            <CheckCheck size={13} />
                          ) : m.status === 'delivered' ? (
                            <Check size={13} />
                          ) : null}
                          {m.status ?? 'Sent · delivery unavailable'}
                        </span>
                      )}
                    </small>
                  )}
                </article>
              </Fragment>
            );
          })}
          {thread && !thread.messages.length && (
            <p className="inbox-empty">No messages in this conversation yet.</p>
          )}
        </div>
      )}
      <div className="inbox-composer">
        {acceptedMessage &&
          !thread?.messages.some((m) => m.id === acceptedMessage) && (
            <output className="inbox-notice">
              Message accepted. Waiting for the conversation and delivery
              receipt to update.
            </output>
          )}
        {unconfirmed.length > 0 && (
          <output className="inbox-notice">
            {unconfirmed.length} send
            {unconfirmed.length === 1 ? ' is' : 's are'} awaiting confirmation.
            Check the conversation before sending the same message again.
          </output>
        )}
        {error && (
          <p className="inbox-error" role="alert">
            {error}
          </p>
        )}
        <input
          ref={fileInput}
          type="file"
          accept="image/jpeg,video/mp4"
          className="sr-only"
          aria-label="Attach JPEG poster or MP4 video"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void attach(file);
            e.target.value = '';
          }}
        />
        {draft.media && (
          <div className="inbox-attachment">
            <Paperclip size={14} aria-hidden="true" />
            <span>{draft.media.name}</span>
            <Button
              variant="ghost"
              size="icon"
              disabled={draft.locked || sending}
              aria-label="Remove attachment"
              onClick={() =>
                updateDraft({
                  ...draft,
                  media: undefined,
                  mediaExpires: undefined,
                })
              }
            >
              <X size={14} />
            </Button>
          </div>
        )}
        {replyBlocked ? (
          <div className="ibx-reply-blocked">
            <p>
              {thread?.replyUnavailable ??
                `Replies to this conversation aren’t available on ${platformName(selected.platform)}.`}
            </p>
            {onTemplate && (
              <Button variant="outline" size="sm" onClick={onTemplate}>
                Send template
              </Button>
            )}
          </div>
        ) : (
        <div
          className="ibx-compose"
          data-disabled={!thread?.canReply || undefined}
          data-expanded={expanded || undefined}
        >
          <TipButton
            label="Attach poster or video"
            disabled={
              draft.locked || sending || uploading !== null || !thread?.canReply
            }
            onClick={() => fileInput.current?.click()}
          >
            <ImagePlus size={19} />
          </TipButton>
          <label className="sr-only" htmlFor="inbox-reply">
            Message
          </label>
          <textarea
            id="inbox-reply"
            ref={composerRef}
            rows={1}
            value={draft.text}
            readOnly={draft.locked || sending}
            disabled={!thread?.canReply}
            maxLength={4000}
            placeholder={`Reply on ${platformName(selected.platform)}`}
            onChange={(e) => updateDraft({ ...draft, text: e.target.value })}
            onKeyDown={(e) => {
              if (
                e.key === 'Enter' &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing &&
                !e.repeat
              ) {
                e.preventDefault();
                void send();
              }
            }}
          />
          {expandButton}
          {draft.locked ? (
            <Button size="sm" disabled={!canSend} onClick={() => void send()}>
              {sending ? 'Sending…' : 'Check send'}
            </Button>
          ) : (
            <Button
              size="icon"
              className="ibx-send"
              aria-label={sending ? 'Sending' : 'Send'}
              disabled={!canSend}
              onClick={() => void send()}
            >
              {sending ? (
                <LoaderCircle size={17} className="animate-spin" />
              ) : (
                <ArrowUp size={17} />
              )}
            </Button>
          )}
        </div>
        )}
        {(uploading !== null || draft.locked) && (
          <small className="ibx-compose-status">
            {uploading !== null ? `Uploading ${uploading}%` : ''}
            {uploading !== null && draft.locked ? ' · ' : ''}
            {draft.locked
              ? 'This send is saved. Check its receipt before writing another.'
              : ''}
          </small>
        )}
      </div>
    </section>
  );
}

export function StudioInbox({
  monitoring,
}: {
  monitoring?: {
    query: Record<string, string>;
    /** `replace` swaps the current history entry, for selections the screen makes on its own. */
    onNavigate: (query: Record<string, string>, replace?: boolean) => void;
    onManageAccounts?: () => void;
  };
} = {}) {
  const cache = useReadCache();
  const [templateOpen, setTemplateOpen] = useState(false);
  const location = useStudioLocation();
  const query = monitoring?.query ?? location.query;
  const account = query.account ?? '';
  const status = query.status === 'archived' ? 'archived' : 'active';
  const [data, setData] = useState<InboxList | null>(
    () =>
      cache.peek(
        `${base}?${new URLSearchParams({ status, ...(account ? { account } : {}) })}`,
      ) ??
      (!account && status === 'active' ? cache.peek(base) : undefined) ??
      null,
  );
  const conversationId = query.conversation ?? '';
  const [search, setSearch] = useStudioState('inbox-search', '');
  const navigate = (next: Record<string, string>, replace = false) =>
    monitoring
      ? monitoring.onNavigate(next, replace)
      : openStudioView('inbox', '', next);
  const setAccount = (value: string) => navigate({ account: value, status });
  const setStatus = (value: string) => navigate({ account, status: value });
  const setSelected = (value: InboxConversation | null, replace = false) =>
    navigate(
      {
        account: value?.accountId ?? account,
        status,
        conversation: value?.id ?? '',
      },
      replace,
    );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const active = useRef<AbortController | null>(null);
  const load = useCallback(
    async (cursor?: string, force = false) => {
      active.current?.abort();
      const controller = new AbortController();
      active.current = controller;
      setBusy(true);
      setError('');
      try {
        const q = new URLSearchParams({ status });
        if (account) q.set('account', account);
        if (cursor) q.set('cursor', cursor);
        const url = `${base}?${q}`;
        const cached = cache.peek<InboxList>(url);
        if (cached && !cursor) setData(cached);
        const result = await cache.read(
          url,
          (sharedSignal) => api<InboxList>(url, { signal: sharedSignal }),
          force,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        if (!account && status === 'active' && !cursor)
          cache.remember(base, result);
        setData((previous) =>
          cursor && previous
            ? {
                ...result,
                conversations: [
                  ...new Map(
                    [...previous.conversations, ...result.conversations].map(
                      (c) => [c.id, c],
                    ),
                  ).values(),
                ],
              }
            : result,
        );
      } catch (e) {
        if (!controller.signal.aborted) setError((e as Error).message);
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    },
    [account, cache, status],
  );
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void load();
    });
    // Returning to the window refreshes the list, so it needs no refresh button.
    const refresh = () => void load(undefined, true);
    window.addEventListener('focus', refresh);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', refresh);
      active.current?.abort();
    };
  }, [load]);
  const readKey = `${base}?${new URLSearchParams({ status, ...(account ? { account } : {}) })}`;
  const [cohort, setCohort] = useState(readKey);
  const [knownAccounts, setKnownAccounts] = useState(
    () => data?.accounts ?? [],
  );
  const [templateAccount, setTemplateAccount] = useState(account);
  if (data && data.accounts !== knownAccounts) setKnownAccounts(data.accounts);
  if (templateAccount !== account) {
    setTemplateAccount(account);
    setTemplateOpen(false);
  }
  if (cohort !== readKey) {
    const prepared = cache.peek<InboxList>(readKey) ?? null;
    setCohort(readKey);
    setData(prepared);
    setBusy(!prepared);
    setError('');
  }
  const selectedAccount = knownAccounts.find(
    (a) => a.id === (account || knownAccounts[0]?.id),
  );
  const selected =
    conversationId && selectedAccount
      ? (data?.conversations.find(
          (c) => c.id === conversationId && c.accountId === selectedAccount.id,
        ) ?? {
          id: conversationId,
          accountId: selectedAccount.id,
          platform: selectedAccount.platform,
          name: 'Conversation',
          preview: '',
          updatedAt: null,
          unread: null,
          status,
          sandbox: selectedAccount.sandbox,
        })
      : null;
  const conversations = (data?.conversations ?? []).filter(
    (c) =>
      c.accountId === selectedAccount?.id &&
      c.status === status &&
      `${c.name} ${c.preview}`
        .toLocaleLowerCase()
        .includes(search.toLocaleLowerCase()),
  );
  // On a two-pane screen the newest conversation opens by itself, replacing this history entry
  // so Back leaves the Inbox instead of returning to an empty pane. Phones keep the list.
  const newest = !conversationId && !search && cohort === readKey ? conversations[0] : undefined;
  const autoOpened = useRef('');
  useEffect(() => {
    if (!newest || autoOpened.current === newest.id || !window.matchMedia?.('(min-width: 641px)').matches) return;
    autoOpened.current = newest.id;
    setSelected(newest, true);
  });
  const emptyPane =
    status === 'archived'
      ? 'No archived conversations'
      : `No messages on ${platformName(selectedAccount?.platform ?? '')} yet`;
  const now = new Date();
  const groups = groupByRecency(conversations, (c) => c.updatedAt, now);
  return (
    <section className="calm-page inbox-page">
      {!monitoring && (
        <header className="page-heading">
          <div>
            <h1>Inbox</h1>
          </div>
        </header>
      )}
      {templateOpen && selectedAccount && (
        <SocialTemplateDialog
          account={selectedAccount}
          onClose={() => setTemplateOpen(false)}
          onSent={() => void load(undefined, true)}
        />
      )}
      {error && (
        <p className="inbox-error" role="alert">
          {error}
        </p>
      )}
      {data?.warnings.map((w) => (
        <p className="inbox-notice" key={w}>
          {w}
        </p>
      ))}
      {data && !data.accounts.length ? (
        <div className="inbox-zero">
          <p>No messaging accounts connected</p>
          <Button
            data-prefetch-href="#accounts"
            onClick={() => {
              if (monitoring?.onManageAccounts) monitoring.onManageAccounts();
              else window.location.hash = 'accounts';
            }}
          >
            Connect an account
          </Button>
        </div>
      ) : knownAccounts.length ? (
        <div
          className={`inbox-layout ${selected ? 'has-selection' : ''}`}
          data-empty={(!!data && !busy && !error && !search && !conversations.length && !selected) || undefined}
        >
          <aside className="inbox-sidebar" aria-label="Conversations">
            <div className="inbox-filters">
              <SearchField
                aria-label={status === 'archived' ? 'Search loaded archived conversations' : 'Search loaded conversations'}
                placeholder={status === 'archived' ? 'Search archived' : 'Search messages'}
                aria-describedby="inbox-search-scope"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <p id="inbox-search-scope" className="sr-only">
                Searches loaded conversation names and previews.
              </p>
              {knownAccounts.length > 1 && (
                <AccountChoice
                  accounts={knownAccounts}
                  selected={selectedAccount?.id}
                  prefetch={(a) => `${base}?${new URLSearchParams({ status, account: a.id })}`}
                  onSelect={setAccount}
                />
              )}
              {selectedAccount?.platform === 'whatsapp' && (
                <TipButton
                  label={selectedAccount.sandbox ? 'Start test conversation' : 'Send template'}
                  data-prefetch-read={'/api/social/inbox/templates?account=' + encodeURIComponent(selectedAccount.id)}
                  onClick={() => setTemplateOpen(true)}
                >
                  <SquarePen size={16} />
                </TipButton>
              )}
              <DropdownMenu>
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <DropdownMenuTrigger
                        render={
                          <Button
                            variant="ghost"
                            size="icon"
                            className="ibx-status"
                            aria-label={status === 'archived' ? 'Conversations: Archived' : 'Conversations: Open'}
                            data-active={status === 'archived' || undefined}
                            data-prefetch-read={`${base}?${new URLSearchParams({ status: status === 'archived' ? 'active' : 'archived', ...(account ? { account } : {}) })}`}
                          />
                        }
                      />
                    }
                  >
                    <MoreHorizontal size={18} aria-hidden="true" />
                  </TooltipTrigger>
                  <TooltipContent>{status === 'archived' ? 'Showing archived' : 'Open or archived'}</TooltipContent>
                </Tooltip>
                <DropdownMenuContent align="end">
                  <DropdownMenuRadioGroup value={status} onValueChange={(value) => setStatus(String(value))}>
                    <DropdownMenuRadioItem value="active">Open</DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="archived">Archived</DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            <div className="inbox-conversations" aria-busy={busy}>
              {!data && busy && (
                <ReadPlaceholder label="Reading conversations" />
              )}
              {groups.map((group) => (
                <section key={group.label} className="ibx-conversation-group" aria-label={group.label}>
                  <h3 className="ibx-day-label">{group.label}</h3>
                  {group.items.map((c) => {
                    const unread = c.unread !== null && c.unread > 0;
                    return (
                      <button
                        className="inbox-conversation"
                        key={c.id}
                        aria-pressed={selected?.id === c.id}
                        data-unread={unread || undefined}
                        data-prefetch-href={
                          '#inbox?' +
                          new URLSearchParams({
                            account: c.accountId,
                            conversation: c.id,
                          })
                        }
                        onClick={() => setSelected(c)}
                      >
                        <InboxAvatar name={c.name} platform={c.platform} />
                        <span className="inbox-conversation-copy">
                          <span className="ibx-row-top">
                            <strong dir="auto">{c.name}</strong>
                            {c.updatedAt && (
                              <time dateTime={c.updatedAt} title={when(c.updatedAt)}>
                                {/* The group already names the day; its rows give the clock time. */}
                                {group.label === 'Yesterday'
                                  ? clockTime(new Date(c.updatedAt))
                                  : shortTime(new Date(c.updatedAt), now)}
                              </time>
                            )}
                          </span>
                          <span className="ibx-row-preview" dir="auto">
                            {c.preview || 'Open conversation'}
                          </span>
                        </span>
                        {unread && (
                          <span className="inbox-unread">
                            <span className="sr-only">{c.unread} unread</span>
                          </span>
                        )}
                      </button>
                    );
                  })}
                </section>
              ))}
              {!busy && !error && !conversations.length && (
                <p className="inbox-empty" data-pane={search ? undefined : 'list'}>
                  {search
                    ? data?.nextCursor
                      ? 'No matching loaded conversations. Earlier conversations may still match.'
                      : 'No matching loaded conversations.'
                    : emptyPane}
                </p>
              )}
              {data?.nextCursor && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="inbox-earlier"
                  disabled={busy}
                  data-prefetch-read={`${base}?${new URLSearchParams({ status, ...(account ? { account } : {}), cursor: data.nextCursor })}`}
                  onClick={() => void load(data.nextCursor!)}
                >
                  {search.trim()
                    ? 'Search earlier conversations'
                    : 'Load earlier conversations'}
                </Button>
              )}
            </div>
          </aside>
          {selected ? (
            <Thread
              key={selected.accountId + ':' + selected.id}
              selected={selected}
              accountName={selectedAccount?.name ?? ''}
              onBack={() => setSelected(null)}
              onChanged={() => void load(undefined, true)}
              onTemplate={
                selectedAccount?.platform === 'whatsapp' && !selectedAccount.sandbox
                  ? () => setTemplateOpen(true)
                  : undefined
              }
            />
          ) : (
            <div className="inbox-welcome">
              <p>{conversations.length ? 'Choose a conversation' : search ? 'No matches' : emptyPane}</p>
            </div>
          )}
        </div>
      ) : !data && busy ? (
        <ReadPlaceholder label="Opening inbox" />
      ) : null}
    </section>
  );
}
