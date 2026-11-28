import type { Campaign } from './document.ts';
import { eventFingerprint } from './event-content.ts';
import { formatsFor, isSocialPlatform } from './social-platforms.ts';
import type {
  ShareDraft,
  SocialAccount,
  SocialFormat,
  SocialOptions,
} from './social-contract.ts';
import { matchingSocialCanvas } from './social-designs.ts';

function draftFor(campaign: Campaign): ShareDraft {
  return (
    campaign.shareDraft ?? {
      canvasIds: [campaign.activeCanvasId ?? 'main'],
      uploads: [],
      mediaKind: 'image',
      schedules: [{ id: 'announcement', label: 'Announcement', at: null }],
    }
  );
}

const cleanAltPart = (value: string) =>
  value
    .normalize('NFKC')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.!?]+$/, '');

/**
 * A factual screen-reader fallback for a complete poster image. This describes
 * only known event wording; it does not guess at the artwork or make another AI
 * request. An explicitly saved altText, including an empty string, takes
 * precedence at the destination editor and publishing boundary.
 */
export function socialAltText(campaign: Pick<Campaign, 'event'>): string {
  const { title, organizer, date, time, venue } = campaign.event;
  const subject = cleanAltPart(title);
  const details = [date, time, venue]
    .map(cleanAltPart)
    .filter(Boolean)
    .join(', ');
  const host = cleanAltPart(organizer);
  return [
    subject ? `Event poster for ${subject}.` : 'Event poster.',
    details ? `${details}.` : '',
    host ? `Organized by ${host}.` : '',
  ]
    .filter(Boolean)
    .join(' ')
    .slice(0, 1000);
}

/** Add the automatic image description without replacing a saved edit or clear. */
export function socialOptionsWithAltText(
  campaign: Pick<Campaign, 'event'>,
  options?: SocialOptions,
): SocialOptions {
  return options?.altText === undefined
    ? { ...options, altText: socialAltText(campaign) }
    : options;
}

export function selectedSocialAccounts(campaign: Campaign) {
  return (
    campaign.shareDraft?.accountIds ?? [
      ...new Set(
        campaign.destinations
          .filter(
            (d) =>
              d.enabled !== false &&
              isSocialPlatform(d.platform),
          )
          .map((d) => d.accountId),
      ),
    ]
  );
}

/** Preserve per-type captions and media when selections are turned off and on. */
export function setSocialPostType(
  campaign: Campaign,
  account: SocialAccount,
  placement: SocialFormat,
  selected: boolean,
  id = crypto.randomUUID(),
): Campaign {
  const draft = draftFor(campaign);
  if (
    selected &&
    !formatsFor(account.platform, draft.mediaKind).includes(placement)
  )
    return campaign;
  const existing = campaign.destinations.find(
    (d) => d.accountId === account.id && d.placement === placement,
  );
  if (existing)
    return {
      ...campaign,
      destinations: campaign.destinations.map((d) =>
        d.id === existing.id ? { ...d, enabled: selected } : d,
      ),
    };
  if (!selected) return campaign;
  if (campaign.destinations.length >= 50)
    throw Error('This sharing draft has reached its destination limit.');
  const story =
    draft.mediaKind === 'image' && placement === 'story'
      ? matchingSocialCanvas(campaign, 'story', draft.canvasIds[0])
      : undefined;
  return {
    ...campaign,
    destinations: [
      ...campaign.destinations,
      {
        id,
        accountId: account.id,
        name: account.name,
        platform: account.platform,
        placement,
        format: placement === 'story' ? 'story' : 'portrait',
        ...(story
          ? { canvasIds: [story.id] }
          : placement === 'story' && draft.mediaKind === 'image'
            ? { canvasIds: draft.canvasIds.slice(0, 1) }
            : {}),
        caption: campaign.captions[account.platform] ?? '',
        captionBasis:
          campaign.captionBases?.[account.platform] ??
          eventFingerprint(campaign),
        options: {},
        enabled: true,
      },
    ],
  };
}

export function setSocialAccount(
  campaign: Campaign,
  account: SocialAccount,
  selected: boolean,
): Campaign {
  const draft = draftFor(campaign);
  const formats = formatsFor(account.platform, draft.mediaKind);
  const accountIds = selectedSocialAccounts(campaign);
  let next: Campaign = {
    ...campaign,
    shareDraft: {
      ...draft,
      accountIds: selected
        ? [...new Set([...accountIds, account.id])]
        : accountIds.filter((id) => id !== account.id),
    },
    destinations: campaign.destinations,
  };
  if (
    selected &&
    !next.destinations.some(
      (d) =>
        d.accountId === account.id &&
        d.enabled !== false &&
        formats.includes(d.placement),
    )
  )
    next = setSocialPostType(next, account, formats[0], true);
  return next;
}
