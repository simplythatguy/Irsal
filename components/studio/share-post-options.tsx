'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { Plus, X, LoaderCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ChoiceSelect } from './choice-select';
import { useCachedRead } from '@/hooks/use-cached-read';
import type { DestinationOptions } from '@/lib/social-destination-contract';
import {
  socialPreviewBasis,
  type PublishTarget,
  type SocialAccount,
  type SocialOptions,
} from '@/lib/social-contract';
import type { ShareRecipients } from '@/lib/share-audio';
import { api } from '@/lib/client';
import { useReadCache } from './read-cache';

export function SharePostOptions({
  account,
  options: o,
  target,
  disabled,
  onChange,
  onValidityChange,
}: {
  account: SocialAccount;
  options: SocialOptions;
  target: PublishTarget;
  disabled: boolean;
  onChange: (patch: Partial<SocialOptions>) => void;
  onValidityChange?: (valid: boolean) => void;
}) {
  const prefix = useId();
  const needed =
    account.provider === 'zernio' &&
    ['discord', 'tiktok'].includes(account.platform);
  const data = useCachedRead<DestinationOptions>(
    '/api/social/destinations?' +
      new URLSearchParams({ account: account.id, kind: 'image' }),
    needed,
  );
  const values = data.data;
  return (
    <div className="share-post-options">
      {account.platform === 'discord' && (
        <label htmlFor={prefix + 'channel'} className="share-field">
          Channel
          <ChoiceSelect
            id={prefix + 'channel'}
            aria-label="Discord channel"
            disabled={disabled || !values}
            value={o.destinationId ?? ''}
            className={o.destinationId ? undefined : 'share-choice-unset'}
            items={[
              { value: '', label: 'Choose channel' },
              ...(values?.choices ?? []).map((c) => ({
                value: c.id,
                label: '#' + c.name,
              })),
            ]}
            onValueChange={(value) =>
              onChange({ destinationId: value || undefined })
            }
          />
        </label>
      )}
      {account.platform === 'slack' && (
        <p className="share-muted">Channel: {account.name}</p>
      )}
      {account.platform === 'whatsapp' && (
        <WhatsAppRecipient
          key={account.id}
          account={account}
          options={o}
          disabled={disabled}
          onChange={onChange}
        />
      )}
      {account.platform === 'tiktok' && (
        <>
          <label htmlFor={prefix + 'privacy'} className="share-field">
            Who can see this post?
            <ChoiceSelect
              id={prefix + 'privacy'}
              aria-label="TikTok privacy"
              value={o.privacy ?? ''}
              className={o.privacy ? undefined : 'share-choice-unset'}
              disabled={disabled || !values}
              items={[
                { value: '', label: 'Choose privacy' },
                ...(values?.privacy ?? []).map((p) => ({
                  value: p.id,
                  label: p.name,
                })),
              ]}
              onValueChange={(privacy) =>
                onChange({ privacy, contentPreviewConfirmed: false })
              }
            />
          </label>
          <label htmlFor={prefix + 'disclosure'} className="share-field">
            Commercial disclosure
            <ChoiceSelect
              id={prefix + 'disclosure'}
              aria-label="Commercial disclosure"
              value={o.commercialContentType ?? ''}
              className={
                o.commercialContentType ? undefined : 'share-choice-unset'
              }
              disabled={disabled}
              items={[
                { value: '', label: 'Choose disclosure' },
                ...(values?.commercial ?? []).map((c) => ({
                  value: c.id,
                  label: c.name,
                })),
              ]}
              onValueChange={(value) =>
                onChange({
                  commercialContentType:
                    value as SocialOptions['commercialContentType'],
                  autoAddMusic: value === 'none' ? o.autoAddMusic : false,
                  contentPreviewConfirmed: false,
                })
              }
            />
          </label>
          {values && 'allow_comment' in values.interactions && (
            <label htmlFor={prefix + 'comments'} className="share-field">
              Comments
              <ChoiceSelect
                id={prefix + 'comments'}
                aria-label="TikTok comments"
                value={
                  o.allowComment === undefined ? '' : String(o.allowComment)
                }
                className={
                  o.allowComment === undefined ? 'share-choice-unset' : undefined
                }
                disabled={disabled}
                items={[
                  { value: '', label: 'Choose' },
                  { value: 'false', label: 'Off' },
                  ...(values.interactions.allow_comment
                    ? [{ value: 'true', label: 'On' }]
                    : []),
                ]}
                onValueChange={(value) =>
                  onChange({
                    allowComment: value === '' ? undefined : value === 'true',
                  })
                }
              />
            </label>
          )}
          <label htmlFor={prefix + 'preview'} className="share-check">
            <Checkbox
              id={prefix + 'preview'}
              disabled={disabled || !target.media.length}
              checked={
                o.contentPreviewConfirmed === true &&
                o.previewBasis === socialPreviewBasis(target)
              }
              onCheckedChange={(checked) =>
                onChange({
                  contentPreviewConfirmed: checked,
                  previewBasis: socialPreviewBasis(target),
                })
              }
            />
            I reviewed this post.
          </label>
          <label htmlFor={prefix + 'consent'} className="share-check">
            <Checkbox
              id={prefix + 'consent'}
              disabled={disabled}
              checked={o.expressConsentGiven === true}
              onCheckedChange={(checked) =>
                onChange({ expressConsentGiven: checked })
              }
            />
            I consent to publishing it to TikTok.
          </label>
          {values && !values.canPost && (
            <p role="alert" className="share-error">
              TikTok’s posting limit has been reached.
            </p>
          )}
        </>
      )}
      {account.provider === 'zernio' && account.platform === 'instagram' && (
        <InstagramOptions
          options={o}
          onChange={onChange}
          onValidityChange={onValidityChange}
          disabled={disabled}
          story={target.format === 'story'}
          count={target.media.length}
        />
      )}
      {needed && data.busy && !values && (
        <output className="share-local-loading">
          <LoaderCircle className="share-spin" size={16} />
          <span className="sr-only">Loading account options</span>
        </output>
      )}
      {needed && data.error && (
        <p role="alert" className="share-error">
          {data.error}
          <Button variant="ghost" onClick={() => void data.load(true)}>
            Retry
          </Button>
        </p>
      )}
    </div>
  );
}

function InstagramOptions({
  options,
  onChange,
  onValidityChange,
  disabled,
  story,
  count,
}: {
  options: SocialOptions;
  onChange: (patch: Partial<SocialOptions>) => void;
  onValidityChange?: (valid: boolean) => void;
  disabled: boolean;
  story: boolean;
  count: number;
}) {
  const prefix = useId();
  const [collaborators, setCollaborators] = useState(
    (options.collaborators ?? []).join(', '),
  );
  const [tagOpen, setTagOpen] = useState(false),
    [username, setUsername] = useState('');
  const [position, setPosition] = useState({ x: 50, y: 50, image: 0 });
  const valid = /^[a-zA-Z0-9._]{1,30}$/.test(username.replace(/^@/, ''));
  const names = [
    ...new Set(
      collaborators
        .split(',')
        .map((name) => name.trim().replace(/^@/, ''))
        .filter(Boolean),
    ),
  ];
  const validCollaborators =
    story ||
    (names.length <= 3 &&
      names.every((name) => /^[a-zA-Z0-9._]{1,30}$/.test(name)));
  useEffect(() => {
    onValidityChange?.(validCollaborators);
  }, [validCollaborators, onValidityChange]);
  return (
    <>
      {!story && (
        <label htmlFor={prefix + 'collaborators'} className="share-field">
          Collaborators
          <Input
            id={prefix + 'collaborators'}
            value={collaborators}
            disabled={disabled}
            aria-invalid={!validCollaborators}
            placeholder="Up to 3 usernames, separated by commas"
            onChange={(event) => {
              const text = event.target.value,
                selected = [
                  ...new Set(
                    text
                      .split(',')
                      .map((name) => name.trim().replace(/^@/, ''))
                      .filter(Boolean),
                  ),
                ];
              setCollaborators(text);
              if (
                selected.length <= 3 &&
                selected.every((name) => /^[a-zA-Z0-9._]{1,30}$/.test(name))
              )
                onChange({ collaborators: selected });
            }}
          />
        </label>
      )}
      <div className="share-user-tags">
        {options.userTags?.map((tag, index) => (
          <span key={`${tag.username}:${tag.mediaIndex}:${index}`}>
            @{tag.username} · {tag.mediaIndex + 1}
            <Button
              variant="ghost"
              size="icon"
              disabled={disabled}
              aria-label={`Remove tag for ${tag.username}`}
              onClick={() =>
                onChange({
                  userTags: options.userTags!.filter((_, i) => i !== index),
                })
              }
            >
              <X size={14} />
            </Button>
          </span>
        ))}
        <Button
          variant="ghost"
          disabled={disabled || (options.userTags?.length ?? 0) >= 20}
          onClick={() => setTagOpen(true)}
        >
          <Plus size={14} />
          Tag people
        </Button>
      </div>
      {!validCollaborators && (
        <p className="share-error" role="alert">
          Use up to three valid Instagram usernames.
        </p>
      )}
      <Dialog open={tagOpen} onOpenChange={setTagOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Tag a person</DialogTitle>
          </DialogHeader>
          <label htmlFor={prefix + 'username'} className="share-field">
            Instagram username
            <Input
              id={prefix + 'username'}
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              maxLength={31}
            />
          </label>
          {count > 1 && (
            <label htmlFor={prefix + 'poster'} className="share-field">
              Poster
              <ChoiceSelect
                id={prefix + 'poster'}
                value={String(position.image)}
                onValueChange={(value) =>
                  setPosition((p) => ({ ...p, image: Number(value) }))
                }
                items={Array.from({ length: count }, (_, index) => ({
                  value: String(index),
                  label: `Poster ${index + 1}`,
                }))}
              />
            </label>
          )}
          <div className="share-tag-position">
            {(['x', 'y'] as const).map((axis) => (
              <label htmlFor={prefix + axis} className="share-field" key={axis}>
                {axis === 'x' ? 'From left (%)' : 'From top (%)'}
                <Input
                  id={prefix + axis}
                  type="number"
                  min={0}
                  max={100}
                  value={position[axis]}
                  onChange={(event) =>
                    setPosition((p) => ({
                      ...p,
                      [axis]: Math.min(
                        100,
                        Math.max(0, Number(event.target.value)),
                      ),
                    }))
                  }
                />
              </label>
            ))}
          </div>
          <Button
            disabled={!valid}
            onClick={() => {
              onChange({
                userTags: [
                  ...(options.userTags ?? []),
                  {
                    username: username.replace(/^@/, ''),
                    x: position.x / 100,
                    y: position.y / 100,
                    mediaIndex: position.image,
                  },
                ],
              });
              setUsername('');
              setTagOpen(false);
            }}
          >
            Add tag
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}

function WhatsAppRecipient({
  account,
  options,
  disabled,
  onChange,
}: {
  account: SocialAccount;
  options: SocialOptions;
  disabled: boolean;
  onChange: (patch: Partial<SocialOptions>) => void;
}) {
  const id = useId(),
    cache = useReadCache();
  const url =
    '/api/social/recipients?' + new URLSearchParams({ account: account.id });
  const first = useCachedRead<ShareRecipients>(url);
  const [extra, setExtra] = useState<ShareRecipients | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const activeRead = useRef<AbortController | null>(null);
  useEffect(() => () => activeRead.current?.abort(), [account.id]);
  const choices = [
    ...new Map(
      [...(first.data?.choices ?? []), ...(extra?.choices ?? [])].map((c) => [
        c.id,
        c,
      ]),
    ).values(),
  ];
  if (
    options.conversationId &&
    !choices.some((c) => c.id === options.conversationId)
  )
    choices.unshift({
      id: options.conversationId,
      name: options.recipientName || 'Selected conversation',
    });
  const cursor = extra ? extra.nextCursor : first.data?.nextCursor;
  async function more() {
    if (!cursor || busy) return;
    activeRead.current?.abort();
    const controller = new AbortController();
    activeRead.current = controller;
    setBusy(true);
    setError('');
    try {
      const next = await cache.read<ShareRecipients>(
        url + '&cursor=' + encodeURIComponent(cursor),
        (sharedSignal) =>
          api<ShareRecipients>(url + '&cursor=' + encodeURIComponent(cursor), {
            signal: sharedSignal,
          }),
        false,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setExtra({
        choices: [...choices, ...next.choices],
        nextCursor: next.nextCursor,
      });
    } catch (e) {
      if (!controller.signal.aborted) setError((e as Error).message);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      if (activeRead.current === controller) activeRead.current = null;
    }
  }
  return (
    <>
      <label className="share-field" htmlFor={id}>
        Contact or group
        <ChoiceSelect
          id={id}
          aria-label="WhatsApp contact or group"
          disabled={disabled || !first.data}
          value={options.conversationId ?? ''}
          className={
            options.conversationId ? undefined : 'share-choice-unset'
          }
          items={[
            { value: '', label: 'Choose conversation' },
            ...choices.map((c) => ({ value: c.id, label: c.name })),
          ]}
          onValueChange={(value) =>
            onChange({
              conversationId: value || undefined,
              recipientName: choices.find((c) => c.id === value)?.name,
            })
          }
        />
      </label>
      {cursor && choices.length < 1000 && (
        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() => void more()}
        >
          {busy ? 'Loading…' : 'More contacts and groups'}
        </Button>
      )}
      {first.data && !choices.length && (
        <p className="share-muted">No active contact or group conversations.</p>
      )}
      <p className="share-muted">
        Messages need an open reply window. Groups appear after a participant
        messages the account.
      </p>
      {(error || first.error) && (
        <p className="share-error" role="alert">
          {error || first.error}
          <Button
            variant="ghost"
            onClick={() => (error ? void more() : void first.load(true))}
          >
            Retry
          </Button>
        </p>
      )}
      {first.busy && !first.data && (
        <output className="share-local-loading">
          <LoaderCircle className="share-spin" size={16} />
          <span className="sr-only">Loading conversations</span>
        </output>
      )}
    </>
  );
}
