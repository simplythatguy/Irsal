'use client';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  ArrowDownToLine,
  MoreHorizontal,
  ChevronRight,
  Plus,
  RefreshCw,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { api } from '@/lib/client';
import { useStudioLocation, openStudioView } from '@/hooks/use-studio-location';
import { useStudioState } from '@/hooks/use-studio-state';
import { socialWrite } from '@/lib/social-operation-client';
import { csvCell } from '@/lib/social-state';
import type { SocialAccount } from '@/lib/social-contract';
import {
  audienceKinds,
  type AudienceKind,
  type AudienceList,
  type AudienceDetail,
  type AudienceItem,
} from '@/lib/social-audience-contract';
import type { InboxConversation, InboxList, InboxTemplate } from '@/lib/social-inbox-contract';
import { ReadPlaceholder } from './read-placeholder';
import { SearchField } from './search-field';
import { useReadCache } from './read-cache';
import { initializeCachedRead } from '@/lib/cached-read-state';
import { DateField } from './date-field';
import { AccountChoice, InboxAvatar, inboxPlatform } from './inbox-parts';
import { momentLabel, shortTime } from '@/lib/moment-label';
const labels: Record<AudienceKind, string> = {
  contacts: 'Contacts',
  broadcasts: 'Announcements',
  sequences: 'Reminder sequences',
  'comment-automations': 'Keyword replies',
  workflows: 'Existing workflows',
};
const singular: Record<AudienceKind, string> = {
  contacts: 'contact',
  broadcasts: 'announcement',
  sequences: 'reminder sequence',
  'comment-automations': 'keyword reply',
  workflows: 'workflow',
};
const base = '/api/social/audience';
type PendingAudience = { id: string; body: string };
type CreateDraft = {
  name: string;
  email: string;
  identifier: string;
  tags: string;
  message: string;
  keywords: string;
  subscribed: boolean;
  confirmed: boolean;
  template: string;
  steps: { delayMinutes: number; message: string; template: string }[];
  pending: PendingAudience | null;
};

const nice = (s: string) =>
  s
    .replaceAll('_', ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/^./, (c) => c.toUpperCase());
function CreateAudience({
  kind,
  account,
  onClose,
  onSaved,
}: {
  kind: AudienceKind;
  account: SocialAccount;
  onClose: () => void;
  onSaved: () => void;
}) {
  const cache = useReadCache(),
    cacheKey = `audience-create:${account.id}:${kind}`;
  const [saved] = useState<CreateDraft | null>(
    () => cache.peekState(cacheKey) ?? null,
  );
  const [name, setName] = useState(saved?.name ?? ''),
    [email, setEmail] = useState(saved?.email ?? ''),
    [identifier, setIdentifier] = useState(saved?.identifier ?? ''),
    [tags, setTags] = useState(saved?.tags ?? ''),
    [message, setMessage] = useState(saved?.message ?? ''),
    [keywords, setKeywords] = useState(saved?.keywords ?? ''),
    [subscribed, setSubscribed] = useState(saved?.subscribed ?? false),
    [confirmed, setConfirmed] = useState(saved?.confirmed ?? false),
    [template, setTemplate] = useState(saved?.template ?? ''),
    [templates, setTemplates] = useState<InboxTemplate[]>([]),
    [steps, setSteps] = useState(
      saved?.steps ?? [{ delayMinutes: 0, message: '', template: '' }],
    ),
    [busy, setBusy] = useState(false),
    [locked, setLocked] = useState(Boolean(saved?.pending)),
    [error, setError] = useState('');
  const pending = useRef<PendingAudience | null>(saved?.pending ?? null),
    sending = useRef(false);
  const whatsapp = account.platform === 'whatsapp';
  useEffect(() => {
    cache.rememberState(cacheKey, {
      name,
      email,
      identifier,
      tags,
      message,
      keywords,
      subscribed,
      confirmed,
      template,
      steps,
      pending: pending.current,
    });
  }, [
    cache,
    cacheKey,
    name,
    email,
    identifier,
    tags,
    message,
    keywords,
    subscribed,
    confirmed,
    template,
    steps,
    locked,
  ]);
  useEffect(() => {
    if (!whatsapp || kind === 'contacts') return;
    const controller = new AbortController();
    const url = `/api/social/inbox/templates?account=${encodeURIComponent(account.profileId)}`;
    void cache.read(
      url,
      (sharedSignal) =>
        api<{ templates: InboxTemplate[] }>(url, { signal: sharedSignal }),
      false,
      controller.signal,
    )
      .then((r) => {
        if (!controller.signal.aborted)
          setTemplates(r.templates.filter((t) => !t.variables.length));
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [account.profileId, whatsapp, kind, cache]);
  const templateValue = (key: string) => {
    const t = templates.find((t) => `${t.name}:${t.language}` === key);
    return t ? { name: t.name, language: t.language } : undefined;
  };
  const save = async () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError('');
    const body = {
      kind,
      accountId: account.id,
      name,
      ...(kind === 'contacts'
        ? {
            email,
            identifier,
            tags: tags
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
            subscribed,
          }
        : {}),
      ...(kind === 'broadcasts'
        ? { message, template: templateValue(template) }
        : {}),
      ...(kind === 'sequences'
        ? {
            steps: steps.map((s) => ({
              delayMinutes: s.delayMinutes,
              message: s.message,
              template: templateValue(s.template),
            })),
          }
        : {}),
      ...(kind === 'comment-automations'
        ? {
            keywords: keywords
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
            message,
            confirmed,
          }
        : {}),
    };
    if (!pending.current)
      pending.current = { id: crypto.randomUUID(), body: JSON.stringify(body) };
    cache.rememberState(cacheKey, {
      name,
      email,
      identifier,
      tags,
      message,
      keywords,
      subscribed,
      confirmed,
      template,
      steps,
      pending: pending.current,
    });
    setLocked(true);
    try {
      const result = await socialWrite(
        base,
        { ...JSON.parse(pending.current.body), requestId: pending.current.id },
        'POST',
        locked,
      );
      if (result.status === 'accepted') {
        cache.rememberState(cacheKey, null);
        onSaved();
        onClose();
      } else {
        setError(result.error ?? 'This action is still being checked.');
        if (result.status === 'failed') {
          pending.current = null;
          cache.rememberState(cacheKey, null);
          setLocked(false);
        }
      }
    } catch (e) {
      setError((e as Error).message);
      if ((e as { safeToEdit?: boolean }).safeToEdit) {
        pending.current = null;
        cache.rememberState(cacheKey, null);
        setLocked(false);
      }
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  const templateSelect = (value: string, change: (value: string) => void) => (
    <label className="field">
      Approved template
      <select
        disabled={locked}
        value={value}
        onChange={(e) => change(e.target.value)}
      >
        <option value="">Choose a template</option>
        {templates.map((t) => (
          <option
            key={`${t.name}:${t.language}`}
            value={`${t.name}:${t.language}`}
          >
            {t.name} · {t.language}
          </option>
        ))}
      </select>
      <small>Templates with variables can be personalised in Inbox.</small>
    </label>
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent className="share-dialog audience-dialog">
        <DialogHeader>
          <DialogTitle>
            {kind === 'comment-automations'
              ? 'Enable a keyword reply'
              : `New ${singular[kind]}`}
          </DialogTitle>
        </DialogHeader>
        <div className="share-dialog-body">
          <p className="social-muted">{account.name}</p>
          <label className="field">
            Name
            <input
              value={name}
              disabled={locked}
              maxLength={150}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          {kind === 'contacts' && (
            <>
              <label className="field">
                Email
                <input
                  type="email"
                  value={email}
                  disabled={locked}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
              <label className="field">
                {whatsapp ? 'Phone with country code' : 'Platform contact ID'}
                <input
                  value={identifier}
                  disabled={locked}
                  maxLength={200}
                  onChange={(e) => setIdentifier(e.target.value)}
                />
              </label>
              <label className="field">
                Tags
                <input
                  value={tags}
                  disabled={locked}
                  placeholder="Event name, volunteers"
                  onChange={(e) => setTags(e.target.value)}
                />
              </label>
              <label className="social-check">
                <input
                  type="checkbox"
                  checked={subscribed}
                  disabled={locked}
                  onChange={(e) => setSubscribed(e.target.checked)}
                />
                This contact opted in to messages.
              </label>
            </>
          )}
          {kind === 'broadcasts' &&
            (whatsapp ? (
              templateSelect(template, setTemplate)
            ) : (
              <label className="field">
                Announcement
                <textarea
                  value={message}
                  disabled={locked}
                  maxLength={4000}
                  rows={5}
                  onChange={(e) => setMessage(e.target.value)}
                />
              </label>
            ))}
          {kind === 'sequences' && (
            <>
              <p className="social-muted">
                Delays are measured from enrolment for the first step, then from
                the previous step. A reply or unsubscribe stops the sequence.
              </p>
              {steps.map((step, index) => (
                <fieldset key={index} className="audience-step">
                  <legend>Step {index + 1}</legend>
                  <div className="audience-step-heading">
                    <label className="field">
                      Wait (minutes)
                      <input
                        type="number"
                        min={0}
                        max={43200}
                        value={step.delayMinutes}
                        disabled={locked}
                        onChange={(e) =>
                          setSteps((previous) =>
                            previous.map((s, i) =>
                              i === index
                                ? { ...s, delayMinutes: Number(e.target.value) }
                                : s,
                            ),
                          )
                        }
                      />
                    </label>
                    {steps.length > 1 && (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove step ${index + 1}`}
                        disabled={locked}
                        onClick={() =>
                          setSteps((previous) =>
                            previous.filter((_, i) => i !== index),
                          )
                        }
                      >
                        <X size={16} />
                      </Button>
                    )}
                  </div>
                  {whatsapp ? (
                    templateSelect(step.template, (value) =>
                      setSteps((previous) =>
                        previous.map((s, i) =>
                          i === index ? { ...s, template: value } : s,
                        ),
                      ),
                    )
                  ) : (
                    <label className="field">
                      Message
                      <textarea
                        value={step.message}
                        maxLength={4000}
                        disabled={locked}
                        onChange={(e) =>
                          setSteps((previous) =>
                            previous.map((s, i) =>
                              i === index
                                ? { ...s, message: e.target.value }
                                : s,
                            ),
                          )
                        }
                      />
                    </label>
                  )}
                </fieldset>
              ))}
              <Button
                variant="outline"
                disabled={locked || steps.length >= 8}
                onClick={() =>
                  setSteps((previous) => [
                    ...previous,
                    { delayMinutes: 1440, message: '', template: '' },
                  ])
                }
              >
                <Plus size={15} />
                Add step
              </Button>
            </>
          )}
          {kind === 'comment-automations' && (
            <>
              <label className="field">
                Trigger keywords
                <input
                  value={keywords}
                  disabled={locked}
                  placeholder="details, register"
                  onChange={(e) => setKeywords(e.target.value)}
                />
                <small>
                  Comma-separated. Matches complete words in comments on this
                  account’s posts.
                </small>
              </label>
              <label className="field">
                Private reply
                <textarea
                  value={message}
                  disabled={locked}
                  maxLength={1000}
                  rows={5}
                  onChange={(e) => setMessage(e.target.value)}
                />
              </label>
              <label className="social-check">
                <input
                  type="checkbox"
                  checked={confirmed}
                  disabled={locked}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                Enable this reply for matching comments on all posts from{' '}
                {account.name}.
              </label>
            </>
          )}
          {error && (
            <p className="inbox-error" role="alert">
              {error}
            </p>
          )}
          {locked && !busy && (
            <p className="social-muted">
              This request is saved. Checking it uses the same request identity.
            </p>
          )}
        </div>
        <div className="share-dialog-actions">
          <Button variant="outline" disabled={busy} onClick={onClose}>
            Close
          </Button>
          <Button
            disabled={
              busy ||
              !name.trim() ||
              (kind === 'comment-automations' && !confirmed)
            }
            onClick={() => void save()}
          >
            {busy
              ? 'Saving…'
              : locked
                ? 'Check action'
                : kind === 'comment-automations'
                  ? 'Enable reply'
                  : kind === 'contacts'
                    ? 'Save contact'
                    : 'Save draft'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
function AudienceItemDialog({
  kind,
  item,
  account,
  onClose,
  onChanged,
}: {
  kind: AudienceKind;
  item: AudienceItem;
  account: SocialAccount;
  onClose: () => void;
  onChanged: () => void;
}) {
  const cache = useReadCache(),
    cacheKey = `audience-action:${account.id}:${kind}:${item.id}`;
  const [saved] = useState<{
    pending: PendingAudience | null;
    action: string;
    schedule: string;
    selected: string[];
    notes: string;
    tags: string;
    subscribed: boolean;
  } | null>(() => cache.peekState(cacheKey) ?? null);
  const detailUrl = `${base}?${new URLSearchParams({ kind, id: item.id, account: account.id, skip: '0' })}`;
  const [read, setRead] = useState(() => ({
    ...initializeCachedRead<AudienceDetail>(cache, detailUrl, true),
    skip: 0,
  }));
  let currentRead = read;
  if (read.url !== detailUrl) {
    currentRead = {
      ...initializeCachedRead<AudienceDetail>(cache, detailUrl, true),
      skip: 0,
    };
    setRead(currentRead);
  }
  const detail = currentRead.data;
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [action, setAction] = useState(saved?.action ?? ''),
    [schedule, setSchedule] = useState(saved?.schedule ?? ''),
    [contacts, setContacts] = useState<AudienceList | null>(null),
    [selected, setSelected] = useState<string[]>(saved?.selected ?? []),
    [notes, setNotes] = useState(saved?.notes ?? item.notes),
    [tags, setTags] = useState(saved?.tags ?? item.tags.join(', ')),
    [subscribed, setSubscribed] = useState(
      saved?.subscribed ?? item.subscribed,
    );
  const pending = useRef<PendingAudience | null>(saved?.pending ?? null),
    sending = useRef(false),
    active = useRef<AbortController | null>(null),
    recipientRead = useRef<AbortController | null>(null);
  const [locked, setLocked] = useState(Boolean(saved?.pending));
  const load = useCallback(
    async (skip = 0, force = false) => {
      active.current?.abort();
      const controller = new AbortController();
      active.current = controller;
      setRead((previous) =>
        previous.url === detailUrl
          ? { ...previous, busy: true, error: '', skip }
          : previous,
      );
      try {
        const url = `${base}?${new URLSearchParams({ kind, id: item.id, account: account.id, skip: String(skip) })}`;
        const result = await cache.read(
          url,
          (sharedSignal) => api<AudienceDetail>(url, { signal: sharedSignal }),
          force,
          controller.signal,
        );
        if (!controller.signal.aborted)
          setRead((previous) =>
            previous.url === detailUrl
              ? {
                  ...previous,
                  busy: false,
                  error: '',
                  data:
                    skip && previous.data
                      ? {
                          ...result,
                          recipients: [
                            ...previous.data.recipients,
                            ...result.recipients,
                          ],
                          logs: [...previous.data.logs, ...result.logs],
                        }
                      : result,
                }
              : previous,
          );
      } catch (e) {
        if (!controller.signal.aborted)
          setRead((previous) =>
            previous.url === detailUrl
              ? { ...previous, busy: false, error: (e as Error).message }
              : previous,
          );
      }
    },
    [kind, item.id, account.id, cache, detailUrl],
  );
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void load();
    });
    return () => {
      cancelled = true;
      active.current?.abort();
      recipientRead.current?.abort();
    };
  }, [load]);
  const choose = async (next: string) => {
    if (locked) return;
    recipientRead.current?.abort();
    setAction(next);
    setError('');
    pending.current = null;
    cache.rememberState(cacheKey, null);
    setLocked(false);
    if (next === 'recipients' || next === 'enroll') {
      const controller = new AbortController();
      recipientRead.current = controller;
      try {
        const contacts = await cache.read<AudienceList>(
          `${base}?${new URLSearchParams({ kind: 'contacts', account: account.id })}`,
          (sharedSignal) =>
            api<AudienceList>(
              `${base}?${new URLSearchParams({ kind: 'contacts', account: account.id })}`,
              { signal: sharedSignal },
            ),
          false,
          controller.signal,
        );
        if (!controller.signal.aborted) setContacts(contacts);
      } catch (e) {
        if (!controller.signal.aborted) setError((e as Error).message);
      } finally {
        if (recipientRead.current === controller) recipientRead.current = null;
      }
    }
  };
  const run = async () => {
    if (sending.current || !detail) return;
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      const payload = {
        kind,
        id: item.id,
        accountId: account.id,
        action,
        reviewHash: detail.reviewHash,
        confirmed: true,
        ...(action === 'schedule'
          ? { scheduledAt: new Date(schedule).toISOString() }
          : {}),
        ...(['recipients', 'enroll'].includes(action)
          ? { contactIds: selected }
          : {}),
        ...(action === 'update'
          ? {
              changes: {
                notes,
                tags: tags
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean),
                subscribed,
              },
            }
          : {}),
      };
      if (!pending.current)
        pending.current = {
          id: crypto.randomUUID(),
          body: JSON.stringify(payload),
        };
      cache.rememberState(cacheKey, {
        pending: pending.current,
        action,
        schedule,
        selected,
        notes,
        tags,
        subscribed,
      });
      const request = pending.current;
      setLocked(true);
      const result = await socialWrite(
        base,
        { ...JSON.parse(request.body), requestId: request.id },
        'PATCH',
        locked,
      );
      if (result.status === 'accepted') {
        onChanged();
        setAction('');
        pending.current = null;
        cache.rememberState(cacheKey, null);
        setLocked(false);
        if (action === 'delete') onClose();
        else await load(0, true);
      } else {
        setError(
          result.error ?? 'Action is still being checked. Refresh the results.',
        );
        if (result.status === 'failed') {
          pending.current = null;
          cache.rememberState(cacheKey, null);
          setLocked(false);
        }
      }
    } catch (e) {
      setError((e as Error).message);
      if ((e as { safeToEdit?: boolean }).safeToEdit) {
        pending.current = null;
        cache.rememberState(cacheKey, null);
        setLocked(false);
      }
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  const counts = detail?.item.counts ?? {};
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent className="share-dialog audience-dialog">
        <DialogHeader>
          <DialogTitle>{item.name}</DialogTitle>
        </DialogHeader>
        <div className="share-dialog-body">
          {!detail ? (
            currentRead.busy && <ReadPlaceholder label="Reading details" />
          ) : (
            <>
              <div className="audience-detail-heading">
                <span className="audience-status">
                  {kind === 'contacts'
                    ? detail.item.blocked
                      ? 'Blocked'
                      : detail.item.subscribed
                        ? 'Subscribed'
                        : 'Opted out'
                    : nice(detail.item.status)}
                </span>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Refresh details"
                  disabled={currentRead.busy}
                  onClick={() => void load(0, true)}
                >
                  <RefreshCw size={16} />
                </Button>
              </div>
              {detail.message && (
                <p className="audience-message" dir="auto">
                  {detail.message}
                </p>
              )}
              {detail.steps.map((s, i) => (
                <div key={i} className="audience-step">
                  <small>
                    Step {i + 1} · wait {s.delayMinutes} minutes
                  </small>
                  <p>{s.text}</p>
                </div>
              ))}
              <div className="audience-counts">
                {Object.entries(counts).map(([k, v]) => (
                  <span key={k}>
                    <strong>{v.toLocaleString()}</strong>
                    {nice(k)}
                  </span>
                ))}
              </div>
              {!action && (
                <div className="audience-actions">
                  {kind === 'contacts' && (
                    <Button
                      variant="outline"
                      onClick={() => void choose('update')}
                    >
                      Edit contact
                    </Button>
                  )}
                  {kind === 'broadcasts' && detail.item.status === 'draft' && (
                    <>
                      <Button
                        variant="outline"
                        data-prefetch-read={`${base}?${new URLSearchParams({ kind: 'contacts', account: account.id })}`}
                        onClick={() => void choose('recipients')}
                      >
                        Choose recipients
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() => void choose('schedule')}
                      >
                        Schedule
                      </Button>
                      <Button onClick={() => void choose('send')}>
                        Review send
                      </Button>
                    </>
                  )}
                  {kind === 'broadcasts' &&
                    ['scheduled', 'sending'].includes(detail.item.status) && (
                      <Button
                        variant="outline"
                        onClick={() => void choose('cancel')}
                      >
                        Cancel remaining sends
                      </Button>
                    )}
                  {['sequences', 'workflows', 'comment-automations'].includes(
                    kind,
                  ) && (
                    <Button
                      variant="outline"
                      onClick={() =>
                        void choose(
                          detail.item.status === 'active'
                            ? 'pause'
                            : 'activate',
                        )
                      }
                    >
                      {detail.item.status === 'active' ? 'Pause' : 'Activate'}
                    </Button>
                  )}
                  {kind === 'sequences' && (
                    <Button
                      variant="outline"
                      data-prefetch-read={`${base}?${new URLSearchParams({ kind: 'contacts', account: account.id })}`}
                      onClick={() => void choose('enroll')}
                    >
                      Enrol contacts
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    className="audience-delete"
                    onClick={() => void choose('delete')}
                  >
                    Delete
                  </Button>
                </div>
              )}
              {action && (
                <section className="audience-confirm">
                  <h3>
                    {nice(action)} {singular[kind]}
                  </h3>
                  {['send', 'schedule', 'activate', 'enroll'].includes(
                    action,
                  ) && (
                    <p>
                      Review {item.name}, its messages and recipients before
                      continuing.
                      {action === 'activate'
                        ? ' Activation can send messages when its trigger runs.'
                        : ''}
                    </p>
                  )}
                  {action === 'delete' && (
                    <p>
                      Permanently delete this {singular[kind]} and its provider
                      history. This cannot be undone.
                    </p>
                  )}
                  {action === 'cancel' && (
                    <p>
                      Stops remaining work. Messages already sent cannot be
                      recalled.
                    </p>
                  )}
                  {action === 'schedule' && (
                    <label htmlFor="audience-send-time" className="field">
                      Send time · your local time
                      <DateField id="audience-send-time"
                        mode="datetime"
                        label="Send time · your local time"
                        value={schedule}
                        disabled={locked}
                        onValueChange={(value) => setSchedule(value)}
                      />
                    </label>
                  )}
                  {['recipients', 'enroll'].includes(action) && (
                    <>
                      <p>
                        {selected.length} selected · opted-out and blocked
                        contacts cannot be selected.
                      </p>
                      <div className="audience-recipient-picker">
                        {contacts?.items.map((c) => (
                          <label className="social-check" key={c.id}>
                            <input
                              type="checkbox"
                              disabled={
                                locked ||
                                !c.subscribed ||
                                c.blocked ||
                                (selected.length >= 200 &&
                                  !selected.includes(c.id))
                              }
                              checked={selected.includes(c.id)}
                              onChange={(e) =>
                                setSelected((previous) =>
                                  e.target.checked
                                    ? [...previous, c.id]
                                    : previous.filter((id) => id !== c.id),
                                )
                              }
                            />
                            <span>
                              {c.name}
                              <small>
                                {c.blocked
                                  ? 'Blocked'
                                  : c.subscribed
                                    ? 'Subscribed'
                                    : 'Opted out'}
                              </small>
                            </span>
                          </label>
                        ))}
                      </div>
                      {contacts?.nextSkip !== null &&
                        contacts?.nextSkip !== undefined && (
                          <Button
                            variant="ghost"
                            onClick={() => {
                              void api<AudienceList>(
                                `${base}?${new URLSearchParams({ kind: 'contacts', account: account.id, skip: String(contacts.nextSkip) })}`,
                              )
                                .then((r) =>
                                  setContacts((previous) => ({
                                    ...r,
                                    items: [
                                      ...(previous?.items ?? []),
                                      ...r.items,
                                    ],
                                  })),
                                )
                                .catch((e) => setError(e.message));
                            }}
                          >
                            Load more contacts
                          </Button>
                        )}
                    </>
                  )}
                  {action === 'update' && (
                    <>
                      <label className="field">
                        Tags
                        <input
                          value={tags}
                          disabled={locked}
                          onChange={(e) => setTags(e.target.value)}
                        />
                      </label>
                      <label className="field">
                        Notes
                        <textarea
                          value={notes}
                          maxLength={4000}
                          disabled={locked}
                          onChange={(e) => setNotes(e.target.value)}
                        />
                      </label>
                      <label className="social-check">
                        <input
                          type="checkbox"
                          checked={subscribed}
                          disabled={locked}
                          onChange={(e) => setSubscribed(e.target.checked)}
                        />
                        Subscribed to messages
                      </label>
                    </>
                  )}
                  <div className="audience-actions">
                    <Button
                      variant="outline"
                      disabled={busy || locked}
                      onClick={() => {
                        setAction('');
                        pending.current = null;
                        cache.rememberState(cacheKey, null);
                        setLocked(false);
                      }}
                    >
                      Back
                    </Button>
                    <Button
                      variant={action === 'delete' ? 'destructive' : 'default'}
                      disabled={
                        busy ||
                        (action === 'schedule' && !schedule) ||
                        (['recipients', 'enroll'].includes(action) &&
                          !selected.length)
                      }
                      onClick={() => void run()}
                    >
                      {busy
                        ? 'Working…'
                        : locked
                          ? 'Check action'
                          : `Confirm ${action}`}
                    </Button>
                  </div>
                </section>
              )}
              {!!detail.recipients.length && (
                <section>
                  <h3>Recipient results</h3>
                  <ul className="audience-receipts">
                    {detail.recipients.map((r, i) => (
                      <li key={r.id || i}>
                        <span>
                          {r.name || 'Contact'}
                          <small>{r.error}</small>
                        </span>
                        <span>{nice(r.status)}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {!!detail.logs.length && (
                <section>
                  <h3>Recent runs</h3>
                  <ul className="audience-receipts">
                    {detail.logs.map((l, i) => (
                      <li key={l.id || i}>
                        <span>
                          {l.at && momentLabel(l.at)}
                          <small>{l.error}</small>
                        </span>
                        <span>{nice(l.status)}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {detail.nextSkip !== null && (
                <Button
                  variant="ghost"
                  data-prefetch-read={`${base}?${new URLSearchParams({ kind, id: item.id, account: account.id, skip: String(detail.nextSkip) })}`}
                  disabled={currentRead.busy}
                  onClick={() => void load(detail.nextSkip!)}
                >
                  Load more results
                </Button>
              )}
            </>
          )}
          {currentRead.error && (
            <p className="inbox-error" role="alert">
              {currentRead.error}
              <Button
                variant="ghost"
                disabled={currentRead.busy}
                onClick={() => void load(currentRead.skip, true)}
              >
                Retry details
              </Button>
            </p>
          )}
          {error && (
            <p className="inbox-error" role="alert">
              {error}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
const inboxBase = '/api/social/inbox';
const sameName = (a: string, b: string) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

/** Everyone in the open conversations of every messaging account, read through the same cache
 * entries Messages uses, so Contacts and Messages always name the same people. */
function useConversationPeople(enabled: boolean) {
  const cache = useReadCache();
  const [people, setPeople] = useState<InboxConversation[]>(() => {
    const first = cache.peek<InboxList>(inboxBase);
    return first?.conversations ?? [];
  });
  const load = useCallback(
    async (signal: AbortSignal, force = false) => {
      const read = (url: string) =>
        cache.read(url, (shared) => api<InboxList>(url, { signal: shared }), force, signal);
      try {
        const first = await read(inboxBase);
        const rest = await Promise.all(
          first.accounts
            .slice(1)
            .map((a) => read(`${inboxBase}?${new URLSearchParams({ status: 'active', account: a.id })}`).catch(() => null)),
        );
        if (signal.aborted) return;
        const all = [first, ...rest].flatMap((list) => list?.conversations ?? []);
        setPeople(all.filter((c) => c.status === 'active'));
      } catch {
        // Contacts still shows the provider's own list when Messages cannot be read.
      }
    },
    [cache],
  );
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted) void load(controller.signal);
    });
    const refresh = () => void load(controller.signal, true);
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      controller.abort();
    };
  }, [enabled, load]);
  return enabled ? people : [];
}

/** A contact's channel: the platform they message on, else one their tags name. */
const contactPlatform = (tags: readonly string[], conversation?: InboxConversation) =>
  conversation?.platform ?? tags.map((tag) => inboxPlatform(tag.toLowerCase())).find(Boolean) ?? undefined;

/** How a person relates to the host, in one grammar for every row: "Messaged you · Volunteer",
 * "Opted out". The channel is the avatar's badge, never a word here. */
function relation(parts: { messaged: boolean; tags?: readonly string[]; state?: string; sandbox?: boolean }) {
  const words = [
    parts.messaged ? 'Messaged you' : '',
    ...(parts.tags ?? []).filter((tag) => !inboxPlatform(tag.toLowerCase())),
    parts.state ?? '',
    parts.sandbox ? 'Sandbox' : '',
  ].filter(Boolean);
  return words.length ? words.join(' · ') : 'Saved contact';
}

const conversationHref = (c: InboxConversation) =>
  '#inbox?' + new URLSearchParams({ view: 'messages', account: c.accountId, conversation: c.id });

export function StudioAudience({
  monitoring,
}: {
  monitoring?: {
    account: string;
    onAccountChange: (account: string) => void;
    onManageAccounts?: () => void;
  };
} = {}) {
  const { view, params } = useStudioLocation();
  const kind: AudienceKind = monitoring
    ? 'contacts'
    : audienceKinds.includes(view as AudienceKind)
      ? (view as AudienceKind)
      : 'contacts';
  const account = monitoring?.account ?? params.get('account') ?? '';
  return (
    <AudienceView
      kind={kind}
      account={account}
      startCreate={!monitoring && params.get('create') === '1'}
      monitoring={monitoring}
    />
  );
}
function AudienceView({
  kind,
  account,
  startCreate,
  monitoring,
}: {
  kind: AudienceKind;
  account: string;
  startCreate: boolean;
  monitoring?: {
    account: string;
    onAccountChange: (account: string) => void;
    onManageAccounts?: () => void;
  };
}) {
  const cache = useReadCache();
  const setKind = (value: AudienceKind) =>
    openStudioView('audience', value, { account });
  const setAccount = (value: string) =>
    monitoring
      ? monitoring.onAccountChange(value)
      : openStudioView('audience', kind, { account: value });
  const [search, setSearch] = useStudioState(
    'audience-search:' + kind + ':' + account,
    '',
  );
  const q = new URLSearchParams({ kind, skip: '0' });
  if (account) q.set('account', account);
  if (search && kind === 'contacts') q.set('search', search);
  const [data, setData] = useState<AudienceList | null>(
      () => cache.peek(base + '?' + q) ?? null,
    ),
    [busy, setBusy] = useState(!data),
    [error, setError] = useState(''),
    [create, setCreate] = useState(startCreate),
    [selected, setSelected] = useState<AudienceItem | null>(null);
  const active = useRef<AbortController | null>(null);
  const load = useCallback(
    async (skip = 0, force = false) => {
      active.current?.abort();
      const controller = new AbortController();
      active.current = controller;
      setBusy(true);
      setError('');
      const q = new URLSearchParams({ kind, skip: String(skip) });
      if (account) q.set('account', account);
      if (search && kind === 'contacts') q.set('search', search);
      const url = base + '?' + q;
      try {
        const result = await cache.read(
          url,
          (sharedSignal) => api<AudienceList>(url, { signal: sharedSignal }),
          force,
          controller.signal,
        );
        if (!controller.signal.aborted)
          setData((previous) =>
            skip && previous
              ? {
                  ...result,
                  items: [
                    ...new Map(
                      [...previous.items, ...result.items].map((i) => [
                        i.id,
                        i,
                      ]),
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
    [account, cache, kind, search],
  );
  useEffect(() => {
    const timer = setTimeout(() => void load(), search ? 180 : 0);
    // Returning to the window refreshes the list, so it needs no refresh button.
    const refresh = () => void load(0, true);
    window.addEventListener('focus', refresh);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('focus', refresh);
      active.current?.abort();
    };
  }, [load, search]);
  const [createIntent, setCreateIntent] = useState(startCreate);
  if (createIntent !== startCreate) {
    setCreateIntent(startCreate);
    setCreate(startCreate);
  }
  const [readKey, setReadKey] = useState(base + '?' + q);
  const [scope, setScope] = useState(kind + ':' + account);
  const [knownAccounts, setKnownAccounts] = useState<SocialAccount[]>(
    () => data?.accounts ?? [],
  );
  const [defaultAccount, setDefaultAccount] = useState(
    () => data?.accountId ?? '',
  );
  if (data && data.accounts !== knownAccounts) {
    setKnownAccounts(data.accounts);
    setDefaultAccount(data.accountId ?? '');
  }
  if (scope !== kind + ':' + account) {
    setScope(kind + ':' + account);
    setCreate(startCreate);
    setSelected(null);
  }
  if (readKey !== base + '?' + q) {
    const cached = cache.peek<AudienceList>(base + '?' + q) ?? null;
    setReadKey(base + '?' + q);
    setData(cached);
    setBusy(!cached);
    setError('');
  }
  const selectedAccount = knownAccounts.find(
    (a) => a.id === (account || data?.accountId || defaultAccount),
  );
  const changed = () => {
    cache.invalidatePrefix(base);
    void load(0, true);
  };
  const exportContacts = () => {
    if (!data) return;
    const rows = [
      ['Name', 'Email', 'Company', 'Tags', 'Subscribed', 'Blocked'],
      ...data.items.map((c) => [
        c.name,
        c.email,
        c.company,
        c.tags.join(', '),
        c.subscribed ? 'Yes' : 'No',
        c.blocked ? 'Yes' : 'No',
      ]),
    ];
    const url = URL.createObjectURL(
      new Blob([rows.map((r) => r.map(csvCell).join(',')).join('\r\n')], {
        type: 'text/csv;charset=utf-8',
      }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = 'irsal-loaded-contacts.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const visible =
    data?.items.filter(
      (i) =>
        kind === 'contacts' ||
        `${i.name} ${i.preview}`.toLowerCase().includes(search.toLowerCase()),
    ) ?? [];
  const canCreate =
    !!selectedAccount &&
    kind !== 'workflows' &&
    (kind !== 'comment-automations' ||
      ['instagram', 'facebook'].includes(selectedAccount.platform));
  const newItem = (variant: 'default' | 'outline') =>
    canCreate && (
      <Button
        variant={variant}
        className="audience-new"
        aria-label={'New ' + singular[kind]}
        data-prefetch-read={
          selectedAccount.platform === 'whatsapp' && kind !== 'contacts'
            ? `/api/social/inbox/templates?account=${encodeURIComponent(selectedAccount.profileId)}`
            : undefined
        }
        onClick={() => setCreate(true)}
      >
        <Plus size={16} />
        <span className="audience-new-label">New {singular[kind]}</span>
      </Button>
    );
  const conversationPeople = useConversationPeople(kind === 'contacts' && !!monitoring);
  const savedItems = data?.items ?? [];
  // One row per person: someone who messaged on several platforms opens their newest conversation.
  const fromMessages: { latest: InboxConversation; platforms: string[] }[] = [];
  for (const c of [...conversationPeople].sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))) {
    if (savedItems.some((i) => sameName(i.name, c.name))) continue;
    if (!`${c.name} ${c.preview}`.toLocaleLowerCase().includes(search.toLocaleLowerCase())) continue;
    const person = fromMessages.find((p) => sameName(p.latest.name, c.name));
    if (!person) fromMessages.push({ latest: c, platforms: [c.platform] });
    else if (!person.platforms.includes(c.platform)) person.platforms.push(c.platform);
  }
  const listed = !!data?.items.length || !!search || fromMessages.length > 0;
  const now = new Date();
  return (
    <section className="calm-page audience-page">
      {!monitoring && (
        <header className="page-heading">
          <div>
            <h1>Audience</h1>
          </div>
        </header>
      )}
      {!monitoring && (
        <div
          className="ds-segmented social-view-tabs audience-tabs"
          aria-label="Audience views"
        >
          {audienceKinds
            .filter((k) => k !== 'workflows')
            .map((k) => (
              <button
                key={k}
                data-prefetch-href={
                  '#audience/' +
                  k +
                  (account ? '?account=' + encodeURIComponent(account) : '')
                }
                aria-pressed={kind === k}
                onClick={() => {
                  setKind(k);
                }}
              >
                {labels[k]}
              </button>
            ))}
        </div>
      )}
      {!(data && !data.accounts.length) && (listed || knownAccounts.length > 1 || kind !== 'contacts') && (
        <div className="account-insights-toolbar">
          {listed && (
            <SearchField
              className="audience-search"
              aria-label={`Search ${labels[kind].toLowerCase()}`}
              placeholder={`Search ${labels[kind].toLowerCase()}`}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          )}
          {knownAccounts.length > 1 && (
            <AccountChoice
              accounts={knownAccounts}
              selected={account || data?.accountId || defaultAccount}
              prefetch={(a) =>
                `${base}?${new URLSearchParams({ kind, skip: '0', account: a.id, ...(search && kind === 'contacts' ? { search } : {}) })}`
              }
              onSelect={setAccount}
            />
          )}
          <span className="audience-toolbar-end">
            {kind === 'contacts' && !!data?.items.length && (
              <DropdownMenu>
                <Tooltip>
                  <TooltipTrigger
                    render={<DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="More contact actions" />} />}
                  >
                    <MoreHorizontal size={18} />
                  </TooltipTrigger>
                  <TooltipContent>More contact actions</TooltipContent>
                </Tooltip>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={exportContacts}>
                    <ArrowDownToLine size={15} />
                    Export loaded contacts
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {(listed || kind !== 'contacts') && newItem('outline')}
          </span>
        </div>
      )}
      {kind === 'workflows' && (
        <div className="audience-workflow-heading">
          <h2>Existing workflows</h2>
        </div>
      )}
      {kind === 'comment-automations' &&
        selectedAccount &&
        !['instagram', 'facebook'].includes(selectedAccount.platform) && (
          <p className="inbox-notice">
            Keyword replies require an Instagram or Facebook account. Choose a
            supported account above.
          </p>
        )}
      {error && (
        <p role="alert" className="inbox-error">
          {error}
        </p>
      )}
      {!data && busy ? (
        <ReadPlaceholder label="Opening audience" />
      ) : data && !data.accounts.length ? (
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
      ) : (
        <>
          {(visible.length > 0 || fromMessages.length > 0) && (
            <div
              className="audience-list"
              aria-busy={busy}
              style={{ '--audience-rows': Math.ceil((visible.length + fromMessages.length) / 2) } as CSSProperties}
            >
              {[
                ...visible.map((i) => ({ at: i.updatedAt ?? '', saved: i, person: null })),
                ...fromMessages.map((person) => ({ at: person.latest.updatedAt ?? '', saved: null, person })),
              ]
                .sort((a, b) => (kind === 'contacts' ? b.at.localeCompare(a.at) : 0))
                .map(({ saved: i, person }) => {
                  if (person) {
                    const { latest: c } = person;
                    return (
                      <a key={c.accountId + ':' + c.id} className="audience-row" href={conversationHref(c)} data-prefetch-href={conversationHref(c)}>
                        <InboxAvatar name={c.name} platform={c.platform} />
                        <span className="audience-row-copy">
                          <strong className="ds-person-name" dir="auto">{c.name}</strong>
                          <span className="audience-row-detail ds-person-detail">{relation({ messaged: true, sandbox: c.sandbox })}</span>
                        </span>
                        {c.updatedAt && (
                          <time className="audience-time" dateTime={c.updatedAt}>
                            {shortTime(new Date(c.updatedAt), now)}
                          </time>
                        )}
                      </a>
                    );
                  }
                  const state =
                    kind === 'contacts'
                      ? i!.blocked
                        ? 'Blocked'
                        : i!.subscribed
                          ? ''
                          : 'Opted out'
                      : nice(i!.status);
                  const reach =
                    i!.preview ||
                    Object.entries(i!.counts)
                      .slice(0, 2)
                      .map(([k, v]) => `${v} ${nice(k).toLowerCase()}`)
                      .join(' · ');
                  const conversation = conversationPeople.find((c) => sameName(c.name, i!.name));
                  const detail =
                    kind === 'contacts'
                      ? relation({ messaged: !!conversation, tags: i!.tags, state })
                      : [reach, state].filter(Boolean).join(' · ');
                  return (
                    <button
                      className="audience-row"
                      data-prefetch-read={
                        selectedAccount
                          ? `${base}?${new URLSearchParams({ kind, id: i!.id, account: selectedAccount.id, skip: '0' })}`
                          : undefined
                      }
                      key={i!.id}
                      onClick={() => setSelected(i!)}
                    >
                      <InboxAvatar
                        name={i!.name}
                        platform={kind === 'contacts' ? contactPlatform(i!.tags, conversation) : conversation?.platform}
                      />
                      <span className="audience-row-copy">
                        <strong className="ds-person-name">{i!.name}</strong>
                        <span className="audience-row-detail ds-person-detail">{detail}</span>
                      </span>
                      {i!.updatedAt && (
                        <time className="audience-time" dateTime={i!.updatedAt}>
                          {shortTime(new Date(i!.updatedAt), now)}
                        </time>
                      )}
                    </button>
                  );
                })}
            </div>
          )}
          {!visible.length && !fromMessages.length && !busy && !error && (
            search ? (
              <p className="inbox-empty">No matches.</p>
            ) : (
              <div className="inbox-zero">
                <p>
                  {kind === 'contacts'
                    ? 'No one has messaged you yet, and no contacts are saved.'
                    : `No ${labels[kind].toLowerCase()} yet`}
                </p>
                {kind === 'contacts' && newItem('default')}
              </div>
            )
          )}
          {data?.nextSkip !== null && data?.nextSkip !== undefined && (
            <Button
              variant="ghost"
              size="sm"
              className="inbox-earlier"
              disabled={busy}
              data-prefetch-read={`${base}?${new URLSearchParams({ kind, skip: String(data.nextSkip), ...(account ? { account } : {}), ...(search && kind === 'contacts' ? { search } : {}) })}`}
              onClick={() => void load(data.nextSkip!)}
            >
              Load more
            </Button>
          )}
        </>
      )}
      {!monitoring && (
        <div className="audience-secondary">
          {kind === 'workflows' ? (
            <Button
              variant="outline"
              data-prefetch-href={
                '#audience/sequences' +
                (account ? '?account=' + encodeURIComponent(account) : '')
              }
              onClick={() =>
                openStudioView('audience', 'sequences', {
                  account,
                  create: '1',
                })
              }
            >
              Create a reminder sequence
            </Button>
          ) : (
            <button
              data-prefetch-href={
                '#audience/workflows' +
                (account ? '?account=' + encodeURIComponent(account) : '')
              }
              onClick={() => setKind('workflows')}
            >
              Existing workflows <ChevronRight size={14} />
            </button>
          )}
        </div>
      )}
      {create && selectedAccount && (
        <CreateAudience
          kind={kind}
          account={selectedAccount}
          onClose={() => {
            setCreate(false);
            if (startCreate) openStudioView('audience', kind, { account });
          }}
          onSaved={changed}
        />
      )}
      {selected && selectedAccount && (
        <AudienceItemDialog
          key={selectedAccount.id + ':' + kind + ':' + selected.id}
          kind={kind}
          item={selected}
          account={selectedAccount}
          onClose={() => setSelected(null)}
          onChanged={changed}
        />
      )}
    </section>
  );
}
