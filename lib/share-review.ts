import {
  shareTypesFor,
  orderedShareAccounts,
  type SharePostType,
} from './share-accounts.ts';
import { supportsCaption } from './social-platforms.ts';
export {
  shareAccounts,
  shareTypesFor,
  orderedShareAccounts,
  SHARE_TYPE_NAMES,
  type SharePostType,
} from './share-accounts.ts';

import { canvasesFor } from './canvases.ts';
import {
  dimensions,
  type Campaign,
  type DesignCanvas,
  type Destination,
} from './document.ts';
import { eventFingerprint } from './event-content.ts';
import { socialOptionsWithAltText } from './social-draft.ts';
import { canonicalJson } from './social-state.ts';
import type {
  PublishRequest,
  SocialAccount,
  SocialDelivery,
} from './social-contract.ts';

export type ShareLocationPin = {
  address: { label: string; lat: number; lng: number; placeId?: string };
  lat: number;
  lng: number;
  label?: string;
  savedPinId?: string;
};
export type ShareLocationEditorProps = {
  organizationId: string;
  teamId?: string | null;
  value: ShareLocationPin | null;
  onChange: (value: ShareLocationPin | null) => void;
  disabled?: boolean;
};
/** A prepared draft description, never authority to perform an external write. */
export type ShareReviewIntent = {
  eventId: string;
  destinationId: string;
  accountId: string;
  postType: SharePostType;
  canvasIds: string[];
  caption: string;
  captionBasis: string;
  options: NonNullable<Destination['options']>;
};

export function sharePostType(
  destination: Pick<Destination, 'options' | 'placement' | 'canvasIds'>,
): SharePostType {
  return (
    destination.options?.postType ??
    (destination.placement === 'story'
      ? 'story'
      : (destination.canvasIds?.length ?? 0) > 1
        ? 'carousel'
        : 'post')
  );
}

export function acceptsShareCanvas(
  canvas: DesignCanvas,
  account: Pick<SocialAccount, 'platform' | 'provider'>,
  type: SharePostType,
) {
  if (!canvas.document.layers.length) return false;
  const { width, height } = dimensions(canvas.document, canvas.format);
  const ratio = width / height;
  if (!Number.isFinite(ratio) || width < 200 || height < 200) return false;
  if (type === 'thumbnail')
    return Math.abs(ratio - 16 / 9) < 0.005 && width >= 640;
  if (type === 'story') return Math.abs(ratio - 9 / 16) < 0.005;
  if (account.platform === 'instagram')
    return (
      ratio >= (account.provider === 'zernio' ? 9 / 16 : 0.8) - 0.001 &&
      ratio <= 1.911
    );
  if (account.platform === 'tiktok')
    return ratio >= 200 / 1920 && ratio <= 1080 / 200;
  if (account.platform === 'linkedin')
    return ratio >= 0.5 && ratio <= 2 && width >= 552 && height >= 276;
  if (account.platform === 'x') return ratio >= 1 / 3 && ratio <= 3;
  return ratio >= 0.1 && ratio <= 10;
}

/** Canvases are appended on creation. Editing an older canvas does not make it newest. */
export function newestShareCanvas(
  campaign: Campaign,
  account: SocialAccount,
  type: SharePostType,
) {
  return [...canvasesFor(campaign)]
    .reverse()
    .find((canvas) => acceptsShareCanvas(canvas, account, type));
}

export function manualShareGroups(campaign: Campaign) {
  const ids = new Set(
    canvasesFor(campaign)
      .filter((c) => c.document.layers.length)
      .map((c) => c.id),
  );
  return (campaign.carouselGroups ?? []).filter(
    (group) =>
      group.canvasIds.length >= 2 && group.canvasIds.every((id) => ids.has(id)),
  );
}

export function shareCaptionScope(
  campaign: Campaign,
  destination: Destination,
) {
  return JSON.stringify([
    eventFingerprint(campaign),
    campaign.organizationOverrides?.brandBrief ?? null,
    sharePostType(destination),
    (destination.canvasIds ?? []).map((id) => {
      const canvas = canvasesFor(campaign).find((c) => c.id === id);
      const source = JSON.stringify([canvas?.document, canvas?.format]);
      let hash = BigInt('0xcbf29ce484222325');
      for (let i = 0; i < source.length; i++)
        hash = BigInt.asUintN(
          64,
          (hash ^ BigInt(source.charCodeAt(i))) * BigInt('0x100000001b3'),
        );
      return [
        id,
        canvas?.generation?.jobId ?? null,
        canvas?.name ?? null,
        hash.toString(16),
      ];
    }),
  ]);
}

export function setShareAccount(
  campaign: Campaign,
  account: SocialAccount,
  selected: boolean,
  destinationId?: string,
): Campaign {
  const before = campaign.shareDraft;
  const ids = before?.accountIds ?? [];
  let next = {
    ...campaign,
    shareDraft: {
      canvasIds: before?.canvasIds ?? [],
      uploads: before?.uploads ?? [],
      mediaKind: 'image' as const,
      schedules: before?.schedules ?? [
        { id: 'announcement', label: 'Announcement', at: null },
      ],
      accountIds: selected
        ? [...new Set([...ids, account.id])]
        : ids.filter((id) => id !== account.id),
    },
  };
  if (
    selected &&
    !next.destinations.some(
      (d) =>
        d.accountId === account.id &&
        d.enabled !== false &&
        shareTypesFor(account).includes(sharePostType(d)),
    )
  ) {
    const type = shareTypesFor(account)[0];
    if (type)
      next = setShareType(
        next,
        account,
        type,
        true,
        destinationId,
      ) as typeof next;
  }
  return next;
}

export function setShareType(
  campaign: Campaign,
  account: SocialAccount,
  type: SharePostType,
  enabled: boolean,
  id = crypto.randomUUID(),
): Campaign {
  if (!shareTypesFor(account).includes(type)) return campaign;
  const existing = campaign.destinations.find(
    (d) => d.accountId === account.id && sharePostType(d) === type,
  );
  if (existing)
    return {
      ...campaign,
      destinations: campaign.destinations.map((d) =>
        d.id === existing.id ? { ...d, enabled } : d,
      ),
    };
  if (!enabled) return campaign;
  if (campaign.destinations.length >= 50)
    throw Error('This sharing draft has reached its destination limit.');
  const groups = type === 'carousel' ? manualShareGroups(campaign) : [];
  const group = groups.length === 1 ? groups[0] : undefined;
  const newest =
    type === 'carousel'
      ? undefined
      : newestShareCanvas(campaign, account, type);
  const destination: Destination = {
    id,
    accountId: account.id,
    platform: account.platform,
    name: account.name,
    placement: type === 'story' ? 'story' : 'post',
    format:
      type === 'story'
        ? 'story'
        : type === 'thumbnail'
          ? 'landscape'
          : 'portrait',
    canvasIds: group ? [...group.canvasIds] : newest ? [newest.id] : [],
    caption: '',
    captionBasis: eventFingerprint(campaign),
    enabled,
    options: {
      postType: type,
      ...(group ? { carouselGroupId: group.id } : {}),
    },
  };
  return { ...campaign, destinations: [...campaign.destinations, destination] };
}

export function reviewDestinations(
  campaign: Campaign,
  accounts: SocialAccount[],
) {
  return orderedShareAccounts(
    accounts,
    campaign.shareDraft?.accountIds ?? [],
  ).flatMap((account) =>
    shareTypesFor(account).flatMap((type) =>
      campaign.destinations.filter(
        (d) =>
          d.accountId === account.id &&
          d.enabled !== false &&
          sharePostType(d) === type,
      ),
    ),
  );
}

export function reviewIntentFor(
  campaign: Campaign,
  destination: Destination,
): ShareReviewIntent {
  return {
    eventId: campaign.id,
    destinationId: destination.id,
    accountId: destination.accountId,
    postType: sharePostType(destination),
    canvasIds: [...(destination.canvasIds ?? [])],
    caption: destination.caption,
    captionBasis: destination.captionBasis ?? '',
    options: structuredClone(destination.options ?? {}),
  };
}

export function applyShareReviewIntent(
  campaign: Campaign,
  intent: ShareReviewIntent,
  accounts: SocialAccount[],
) {
  const account = accounts.find((a) => a.id === intent.accountId);
  if (
    intent.eventId !== campaign.id ||
    !account ||
    !shareTypesFor(account).includes(intent.postType)
  )
    return campaign;
  const ids = new Set(
    canvasesFor(campaign)
      .filter((c) => c.document.layers.length)
      .map((c) => c.id),
  );
  if (
    !intent.canvasIds.length ||
    new Set(intent.canvasIds).size !== intent.canvasIds.length ||
    intent.canvasIds.some((id) => !ids.has(id))
  )
    return campaign;
  const groupId = intent.options.carouselGroupId;
  if (
    groupId &&
    !manualShareGroups(campaign).some(
      (g) =>
        g.id === groupId &&
        canonicalJson(g.canvasIds) === canonicalJson(intent.canvasIds),
    )
  )
    return campaign;
  let next = setShareType(
    campaign,
    account,
    intent.postType,
    true,
    intent.destinationId,
  );
  next = setShareAccount(next, account, true);
  return {
    ...next,
    destinations: next.destinations.map((d) =>
      d.accountId === account.id && sharePostType(d) === intent.postType
        ? {
            ...d,
            caption: intent.caption,
            captionBasis: intent.captionBasis,
            canvasIds: [...intent.canvasIds],
            options: {
              ...structuredClone(intent.options),
              postType: intent.postType,
            },
          }
        : d,
    ),
  };
}

export function shareReceiptState(
  delivery: SocialDelivery,
):
  | 'scheduled'
  | 'active'
  | 'published'
  | 'failed'
  | 'uncertain'
  | 'queued'
  | 'cancelled' {
  if (delivery.status === 'published') return 'published';
  if (delivery.status === 'failed') return 'failed';
  if (delivery.status === 'scheduled') return 'scheduled';
  if (
    delivery.status === 'unconfirmed' ||
    delivery.status === 'cancelling' ||
    delivery.status === 'deleting'
  )
    return 'uncertain';
  if (delivery.status === 'cancelled' || delivery.status === 'deleted')
    return 'cancelled';
  if (['submitting', 'publishing', 'retrying'].includes(delivery.status))
    return 'active';
  return 'queued';
}

/** Keep draft groups current without mutating any accepted receipt. */
export function syncShareGroups(campaign: Campaign): Campaign {
  let changed = false;
  const destinations = campaign.destinations.map((d) => {
    if (d.enabled === false || !d.options?.carouselGroupId) return d;
    const group = (campaign.carouselGroups ?? []).find(
      (g) => g.id === d.options!.carouselGroupId,
    );
    if (
      !group ||
      JSON.stringify(group.canvasIds) === JSON.stringify(d.canvasIds)
    )
      return d;
    changed = true;
    return {
      ...d,
      canvasIds: [...group.canvasIds],
      options: { ...d.options, contentPreviewConfirmed: false },
    };
  });
  return changed ? { ...campaign, destinations } : campaign;
}

/** At most two caption calls; duplicate work is shared within the authenticated session. */
export class ShareWorkQueue {
  private running = 0;
  private waiting: (() => void)[] = [];
  private jobs = new Map<string, Promise<unknown>>();
  run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = this.jobs.get(key);
    if (previous) return previous as Promise<T>;
    const promise = new Promise<T>((resolve, reject) => {
      const start = () => {
        this.running++;
        Promise.resolve()
          .then(task)
          .then(resolve, reject)
          .finally(() => {
            this.running--;
            this.jobs.delete(key);
            this.waiting.shift()?.();
          });
      };
      if (this.running < 2) start();
      else this.waiting.push(start);
    });
    this.jobs.set(key, promise);
    return promise;
  }
}

export function zonedWallTime(iso: string, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(iso));
  const value = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${value('year')}-${value('month')}-${value('day')}T${value('hour')}:${value('minute')}`;
}

/** Explicitly reject nonexistent AND ambiguous DST wall times. */
export function scheduleFromWallTime(
  value: string,
  timeZone: string,
): string | null {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value)) return null;
  try {
    const nominal = Date.parse(value + ':00Z');
    if (
      !Number.isFinite(nominal) ||
      new Date(nominal).toISOString().slice(0, 16) !== value
    )
      return null;
    const matches = new Set<string>();
    // Actual UTC offsets lie on 15-minute boundaries; this also handles half-hour DST.
    for (let offset = -14 * 60; offset <= 14 * 60; offset += 15) {
      const iso = new Date(nominal + offset * 60_000).toISOString();
      if (zonedWallTime(iso, timeZone) === value) matches.add(iso);
    }
    return matches.size === 1 ? [...matches][0] : null;
  } catch {
    return null;
  }
}

export type ShareCaptionTask = {
  eventId: string;
  destinationId: string;
  before: string;
  basis: string;
  scope: string;
  editVersion: number;
};
/** A late response cannot replace a manual edit, source change, or another event. */
export function applyShareCaption(
  campaign: Campaign,
  task: ShareCaptionTask,
  caption: string,
  editVersion: number,
): Campaign {
  if (campaign.id !== task.eventId || task.editVersion !== editVersion)
    return campaign;
  const row = campaign.destinations.find((d) => d.id === task.destinationId);
  if (
    !row ||
    row.caption !== task.before ||
    shareCaptionScope(campaign, row) !== task.scope
  )
    return campaign;
  return {
    ...campaign,
    destinations: campaign.destinations.map((d) =>
      d.id === row.id
        ? {
            ...d,
            caption,
            captionBasis: task.basis,
            options: { ...d.options, captionScope: task.scope },
          }
        : d,
    ),
  };
}

function reviewedOptions(options: NonNullable<Destination['options']>) {
  const {
    contentPreviewConfirmed: _preview,
    expressConsentGiven: _consent,
    previewBasis: _basis,
    ...content
  } = options;
  return content;
}

/** WhatsApp image messages have no deliverable alt-text field. */
export function shareOptionsFor(campaign: Campaign, destination: Destination) {
  return destination.platform === 'whatsapp'
    ? { ...destination.options }
    : socialOptionsWithAltText(campaign, destination.options);
}

/** Retire accepted snapshots only; later draft edits remain available for review. */
export function retireAcceptedShareDraft(
  campaign: Campaign,
  request: PublishRequest,
): Campaign {
  if (campaign.id !== request.designId) return campaign;
  return {
    ...campaign,
    destinations: campaign.destinations.map((d) => {
      const sent = request.targets.find((t) => t.id === d.id);
      return sent &&
        (supportsCaption(d.placement) ? d.caption : '') === sent.caption &&
        (d.captionBasis ?? '') === sent.captionBasis &&
        canonicalJson(d.canvasIds ?? []) ===
          canonicalJson(sent.media.map((m) => m.canvasId)) &&
        canonicalJson(reviewedOptions(shareOptionsFor(campaign, d))) ===
          canonicalJson(reviewedOptions(sent.options))
        ? { ...d, enabled: false }
        : d;
    }),
  };
}
