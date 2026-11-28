'use client';
import { useState } from 'react';
import { Copy, LoaderCircle, PenLine, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from '@/lib/notifications';
import { Choice } from './select-choice';
import { api } from '@/lib/client';
import { CAPTION_CHANNELS } from '@/lib/copy-guidance';
import { plainCaption } from '@/lib/social-caption-style';
import type { CaptionContext } from '@/lib/caption-context';
import {
  updateEvent,
  captionSource,
  eventFingerprint,
  captionIsStale,
  acceptCaption,
} from '@/lib/event-content';
import { type Campaign, type EventDetails } from '@/lib/document';
export type Account = import('@/lib/social-contract').SocialAccount;
export type Services = {
  ai: boolean;
  copywriting?: boolean;
  social: boolean;
  publishing: boolean;
  socialSandbox?: boolean;
  socialProvider?: 'postproxy' | 'zernio';
  semantic?: {
    mode: 'active' | 'shadow' | 'off';
    model: string;
    version: string;
  };
};
export const PLATFORMS = [
  { value: 'instagram', label: 'Instagram' },
  { value: 'facebook', label: 'Facebook' },
  { value: 'linkedin', label: 'LinkedIn' },
  { value: 'x', label: 'X (Twitter)' },
];
export function factualCaption(e: EventDetails, tone: string) {
  const intro =
    !e.title.trim() || tone === 'Concise'
      ? e.title
      : `You're invited to ${e.title}.`;
  return plainCaption(
    [
      intro,
      e.description,
      [e.date, e.time].filter(Boolean).join(' · '),
      e.venue,
      e.website,
    ]
      .filter(Boolean)
      .join('\n\n'),
  );
}

type ChangeCampaign = (update: (campaign: Campaign) => Campaign) => void;

export function EventFields({
  campaign,
  onChange,
}: {
  campaign: Campaign;
  onChange: ChangeCampaign;
}) {
  return (
    <div className="event-fields">
      {(
        ['title', 'date', 'time', 'venue', 'organizer', 'website'] as const
      ).map((key) => (
        <label className="field" key={key}>
          {key === 'website'
            ? 'Registration link'
            : key.charAt(0).toUpperCase() + key.slice(1)}
          <input
            dir="auto"
            value={campaign.event[key]}
            placeholder={key === 'website' ? 'https://…' : 'Add ' + key}
            onChange={(e) =>
              onChange((c) => updateEvent(c, { [key]: e.target.value }))
            }
          />
        </label>
      ))}
      <label className="field">
        Description
        <textarea
          dir="auto"
          value={campaign.event.description}
          maxLength={2500}
          onChange={(e) =>
            onChange((c) => updateEvent(c, { description: e.target.value }))
          }
        />
      </label>
      {!!campaign.eventUpdates?.length && (
        <details className="event-text-updates">
          <summary>
            Changes from your poster · {campaign.eventUpdates.length}
          </summary>
          <p>These latest words also inform your captions.</p>
          <ul>
            {campaign.eventUpdates.map((item) => (
              <li key={item.id} dir="auto">
                {item.after || 'Text cleared'}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export function WritePanel({
  campaign,
  onChange,
  services,
  onDetails,
}: {
  campaign: Campaign;
  onChange: ChangeCampaign;
  services: Services;
  onDetails: () => void;
}) {
  const [platform, setPlatform] = useState('instagram');
  const [tone, setTone] = useState('Warm & inviting');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [research, setResearch] = useState<{
    campaignId: string;
    platform: string;
    caption: string;
    event: string;
    context: CaptionContext & { usedIds: string[] };
  } | null>(null);
  const caption = campaign.captions[platform] ?? '';
  const basis = eventFingerprint(campaign);
  const stale = captionIsStale(campaign, platform);
  const context =
    research?.campaignId === campaign.id &&
    research.platform === platform &&
    research.caption === caption &&
    research.event === basis
      ? research.context
      : null;
  async function generate() {
    setBusy(true);
    setProgress('Writing your invitation…');
    try {
      const result =
        (services.copywriting ?? services.ai)
          ? await api<{
              caption: string;
              context?: CaptionContext & { usedIds: string[] };
            }>(
              '/api/captions',
              {
                method: 'POST',
                body: JSON.stringify({
                  ...captionSource(campaign),
                  campaignId: campaign.campaignId,
                  platform,
                  tone,
                  // An obsolete draft should not anchor the new wording to old facts.
                  current: stale ? undefined : caption,
                }),
              },
              setProgress,
            )
          : { caption: factualCaption(campaign.event, tone) };
      const { captionValidation, socialPlatformSchema } =
        await import('@/lib/social-contract');
      const captionProblems = captionValidation(
        result.caption,
        socialPlatformSchema.parse(platform),
        'post',
      );
      if (captionProblems.length) throw Error(captionProblems.join(' '));
      onChange((c) =>
        c.id !== campaign.id ||
        (c.captions[platform] ?? '') !== caption ||
        eventFingerprint(c) !== basis
          ? c
          : acceptCaption(c, platform, result.caption),
      );
      setResearch(
        result.context
          ? {
              campaignId: campaign.id,
              platform,
              caption: result.caption,
              event: basis,
              context: result.context,
            }
          : null,
      );
      toast.success('Caption drafted');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="calm-page writing-page">
      <header className="page-heading">
        <h1>Caption</h1>
        <Button variant="ghost" onClick={onDetails}>
          Event details
        </Button>
      </header>
      {stale && (
        <output className="caption-update-note">
          <span>
            {campaign.captionBases?.[platform]
              ? 'Event details changed. Refresh this caption before sharing.'
              : 'Check this saved caption against your current event details.'}
          </span>
          <button
            type="button"
            onClick={() =>
              onChange((c) =>
                acceptCaption(c, platform, c.captions[platform] ?? ''),
              )
            }
          >
            Mark reviewed
          </button>
        </output>
      )}
      <div className="writing-surface">
        <div className="writing-toolbar">
          <div className="channel-choice">
            <Choice
              label="Caption channel"
              value={platform}
              items={[...CAPTION_CHANNELS]}
              onChange={setPlatform}
            />
          </div>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Copy caption"
            title="Copy caption"
            disabled={!caption}
            onClick={() => {
              void navigator.clipboard
                .writeText(caption)
                .then(() => toast.success('Caption copied'))
                .catch(() =>
                  toast.error('Select the caption and copy it manually.'),
                );
            }}
          >
            <Copy size={16} />
          </Button>
        </div>
        <textarea
          className="zen-caption"
          dir="auto"
          aria-label={
            (CAPTION_CHANNELS.find((p) => p.value === platform)?.label ??
              platform) + ' caption'
          }
          placeholder="An invitation, in your words."
          value={caption}
          onChange={(e) =>
            onChange((c) =>
              stale
                ? {
                    ...c,
                    captions: { ...c.captions, [platform]: e.target.value },
                  }
                : acceptCaption(c, platform, e.target.value),
            )
          }
        />
        <div className="writing-footer">
          <span>{caption.length.toLocaleString()} characters</span>
          {context && context.status !== 'off' && (
            <details className="caption-context">
              <summary>
                {context.status === 'checked'
                  ? 'Context checked'
                  : 'Event-based wording'}
              </summary>
              <div className="caption-context-content">
                <p>
                  {context.status === 'unavailable'
                    ? 'Current web context was unavailable. This caption uses your event details.'
                    : context.usedIds.length
                      ? 'Relevant topic wording informed this draft. These sources do not establish a reach advantage.'
                      : 'No current topic added enough value to this invitation. The wording stays focused on your event.'}
                </p>
                {context.checkedAt && (
                  <p>
                    Checked {new Date(context.checkedAt).toLocaleString()}
                    {context.cached ? ' · Reused recent check' : ''}
                  </p>
                )}
                {context.items.length > 0 && (
                  <ul>
                    {context.items.map((item) => (
                      <li key={item.id}>
                        <a
                          href={item.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {item.sourceTitle}
                        </a>
                        <span>
                          {' '}
                          · {item.publishedAt}
                          {context.usedIds.includes(item.id)
                            ? ' · Used'
                            : ' · Reviewed'}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </details>
          )}
        </div>
      </div>
      <div className="writing-actions">
        <output className="sr-only">{busy ? progress : ''}</output>
        <div className="tone-choice">
          <Choice
            label="Caption tone"
            value={tone}
            items={((services.copywriting ?? services.ai)
              ? ['Warm & inviting', 'Concise', 'Professional', 'Playful']
              : ['Warm & inviting', 'Concise']
            ).map((value) => ({ value, label: value }))}
            onChange={setTone}
          />
        </div>
        <Button
          aria-label={busy ? progress : undefined}
          onClick={() => {
            void generate();
          }}
          disabled={busy}
        >
          {busy ? (
            <LoaderCircle size={15} className="animate-spin" />
          ) : (services.copywriting ?? services.ai) ? (
            <PenLine size={15} />
          ) : (
            <Plus size={15} />
          )}
          {busy
            ? 'Writing…'
            : (services.copywriting ?? services.ai)
              ? stale
                ? 'Update caption'
                : caption
                  ? 'Rewrite with AI'
                  : 'Draft with AI'
              : 'Draft from event'}
        </Button>
      </div>
    </section>
  );
}
