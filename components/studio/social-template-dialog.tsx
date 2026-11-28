'use client';
import { useEffect, useRef, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/client';
import { useReadCache } from './read-cache';
type PendingTemplate = {
  id: string;
  body: string;
  selection: string;
  recipient: string;
  values: string[];
};
import { socialWrite } from '@/lib/social-operation-client';
import type { InboxAccount, InboxTemplate } from '@/lib/social-inbox-contract';
export function SocialTemplateDialog({
  account,
  onClose,
  onSent,
}: {
  account: InboxAccount;
  onClose: () => void;
  onSent: () => void;
}) {
  const cache = useReadCache(),
    cacheKey = `inbox-template-pending:${account.id}`;
  const [saved] = useState<PendingTemplate | null>(
    () => cache.peekState(cacheKey) ?? null,
  );
  const [templates, setTemplates] = useState<InboxTemplate[]>([]),
    [selection, setSelection] = useState(saved?.selection ?? ''),
    [recipient, setRecipient] = useState(saved?.recipient ?? ''),
    [values, setValues] = useState<string[]>(saved?.values ?? []),
    [confirmed, setConfirmed] = useState(Boolean(saved)),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const request = useRef<PendingTemplate | null>(saved),
    lock = useRef(false);
  const [locked, setLocked] = useState(Boolean(saved));
  useEffect(() => {
    const controller = new AbortController();
    const url = `/api/social/inbox/templates?account=${encodeURIComponent(account.id)}`;
    void cache.read(
      url,
      (sharedSignal) =>
        api<{ templates: InboxTemplate[] }>(url, { signal: sharedSignal }),
      false,
      controller.signal,
    )
      .then((r) => {
        if (!controller.signal.aborted) setTemplates(r.templates);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [account.id, cache]);
  const template = templates.find(
    (t) => `${t.name}:${t.language}` === selection,
  );
  const preview = template?.preview.replace(
    /\{\{([^}]+)\}\}/g,
    (match, key) => {
      const index = Number(key) - 1;
      return values[index] || match;
    },
  );
  const send = async () => {
    if (lock.current || !template || !confirmed) return;
    lock.current = true;
    setBusy(true);
    setError('');
    const payload = {
      accountId: account.id,
      recipient: account.sandbox ? undefined : recipient,
      templateName: template.name,
      templateLanguage: template.language,
      params: values,
      confirmed: true,
    };
    const body = JSON.stringify(payload);
    if (!request.current)
      request.current = {
        id: crypto.randomUUID(),
        body,
        selection,
        recipient,
        values,
      };
    if (request.current.body !== body) {
      setError('Check the existing send before changing this message.');
      lock.current = false;
      setBusy(false);
      return;
    }
    cache.rememberState(cacheKey, request.current);
    setLocked(true);
    try {
      const result = await socialWrite(
        '/api/social/inbox/templates',
        { ...payload, requestId: request.current.id },
        'POST',
        locked,
      );
      if (result.status === 'accepted') {
        cache.rememberState(cacheKey, null);
        onSent();
        onClose();
      } else {
        setError(result.error ?? 'The send is still being checked.');
        if (result.status === 'failed') {
          request.current = null;
          cache.rememberState(cacheKey, null);
          setLocked(false);
        }
      }
    } catch (e) {
      setError((e as Error).message);
      if ((e as { safeToEdit?: boolean }).safeToEdit) {
        request.current = null;
        cache.rememberState(cacheKey, null);
        setLocked(false);
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent className="share-dialog inbox-template-dialog">
        <DialogHeader>
          <DialogTitle>
            {account.sandbox
              ? 'Start a sandbox conversation'
              : 'Send a WhatsApp template'}
          </DialogTitle>
        </DialogHeader>
        <div className="share-dialog-body">
          <p className="social-muted">
            {account.name}
            {account.sandbox
              ? ' · Only your activated test phone can receive this message.'
              : ''}
          </p>
          {!account.sandbox && (
            <label className="field">
              Recipient phone
              <input
                type="tel"
                placeholder="+1 555 000 0000"
                value={recipient}
                disabled={locked}
                onChange={(e) => setRecipient(e.target.value)}
              />
            </label>
          )}
          <label className="field">
            Approved template
            <select
              value={selection}
              disabled={locked}
              onChange={(e) => {
                setSelection(e.target.value);
                const t = templates.find(
                  (t) => `${t.name}:${t.language}` === e.target.value,
                );
                setValues(t?.variables.map(() => '') ?? []);
                setConfirmed(false);
              }}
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
          </label>
          {template?.variables.map((v, i) => (
            <label className="field" key={i}>
              {v}
              <input
                value={values[i] ?? ''}
                disabled={locked}
                maxLength={1000}
                onChange={(e) => {
                  setValues((previous) =>
                    previous.map((value, index) =>
                      index === i ? e.target.value : value,
                    ),
                  );
                  setConfirmed(false);
                }}
              />
            </label>
          ))}
          {template && (
            <div className="inbox-template-preview">
              <small>
                {template.category} · {template.language}
              </small>
              <p dir="auto">{preview}</p>
            </div>
          )}
          <label className="social-check">
            <input
              type="checkbox"
              checked={confirmed}
              disabled={locked}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            {account.sandbox
              ? 'Send this template to my activated test phone.'
              : 'I reviewed this message and the recipient expects to hear from me.'}
          </label>
          {error && (
            <p role="alert" className="inbox-error">
              {error}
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
              !template ||
              !confirmed ||
              values.some((v) => !v.trim()) ||
              (!account.sandbox && !recipient.trim())
            }
            onClick={() => void send()}
          >
            {busy ? 'Sending…' : locked ? 'Check send' : 'Send template'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
