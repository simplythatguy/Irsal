import type { Campaign, CampaignGroup } from './document.ts';
import { readBrandKit } from './campaign-brand.ts';
import { eventPosterCanvas, eventPosterThumbnail } from './canvases.ts';
import {
  eventIsSettled,
  type EventLifecycle,
  type Team,
} from './event-workspace.ts';

export type DesignRow = {
  id: string;
  name: string;
  campaignId: string | null;
  updated_at: string;
  revision: number;
  pinned: number;
  archived: number;
  settled: number;
  teamId?: string | null;
  lifecycle?: EventLifecycle;
  draft?: number;
  preview: string;
  thumbnail: string | null;
  background: string | null;
  /** Place line for Home: the pinned address, else the typed venue. */
  venue?: string | null;
  /** Typed date and time wording, read when an older event has no exact schedule. */
  date?: string | null;
  time?: string | null;
  /** Public page state and live counts for Home's trailing word; null without a page. */
  registration?: {
    state: 'draft' | 'open' | 'closed';
    going: number;
    checkedIn: number;
    capacity: number | null;
  } | null;
};
export type WorkspaceIndex = {
  campaigns: CampaignGroup[];
  designs: DesignRow[];
  teams?: Team[];
};

export function hasDraftText(campaign: Campaign) {
  return !!(
    campaign.composerDraft?.trim() ||
    campaign.brief.trim() ||
    campaign.messages?.some(
      (message) => message.role === 'user' && message.text.trim(),
    )
  );
}

const DESIGN_TITLE_LIMIT = 36;

function isPlaceholderTitle(value: string) {
  return (
    !value.trim() || /^(?:untitled|new) (?:design|event)$/iu.test(value.trim())
  );
}

function conciseDesignTitle(value: string) {
  const clean = value
    .trim()
    .replace(/^["“”'‘’\s]+|["“”'‘’\s]+$/gu, '')
    .replace(/\s+/gu, ' ')
    .replace(/[\s,;:.!?]+$/u, '');
  if (!clean) return 'Untitled design';
  const characters = Array.from(clean);
  if (characters.length <= DESIGN_TITLE_LIMIT) return clean;
  const clipped = characters.slice(0, DESIGN_TITLE_LIMIT).join('');
  return (
    (clipped.replace(/\s+\S*$/u, '') || clipped).replace(/[\s,;:.!?]+$/u, '') +
    '…'
  );
}

/** Name the subject or purpose of a new brief, without waiting for a model. */
export function designTitleFromPrompt(prompt: string, projectName = '') {
  const lines = prompt
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean);
  if (!lines.length) return 'Untitled design';
  const labelled = ['title', 'event', 'name']
    .map((label) =>
      lines
        .map(
          (line) =>
            new RegExp(`^${label}\\s*[:：]\\s*(.+)$`, 'iu').exec(line)?.[1],
        )
        .find(Boolean),
    )
    .find(Boolean);
  if (labelled) return conciseDesignTitle(labelled);

  const discount = /\b(\d{1,3})\s*%\s*off\b/iu.exec(prompt)?.[1];
  if (
    discount ||
    /\b(?:sale|discount|clearance|special offer)\b/iu.test(prompt)
  ) {
    const season = /\b(spring|summer|fall|autumn|winter)\b/iu.exec(prompt)?.[1];
    const occasion = /\b(black friday|cyber monday)\b/iu.exec(prompt)?.[1];
    const sale = occasion
      ? occasion.replace(/\b\p{L}/gu, (letter) => letter.toUpperCase()) +
        ' Sale'
      : season
        ? season[0].toUpperCase() + season.slice(1).toLowerCase() + ' Sale'
        : 'Sale';
    return conciseDesignTitle(`${discount ? discount + '% Off ' : ''}${sale}`);
  }
  if (/\bgrand opening\b/iu.test(prompt))
    return conciseDesignTitle(
      projectName && projectName.length <= 18
        ? `${projectName} Grand Opening`
        : 'Grand Opening',
    );
  if (
    /\b(?:we(?:'re| are) hiring|now hiring|hire|recruit(?:ing|ment)?)\b/iu.test(
      prompt,
    )
  )
    return conciseDesignTitle(
      projectName && projectName.length <= 24
        ? `${projectName} Is Hiring`
        : 'Join the Team',
    );
  if (
    /\b(?:our|my|the)\s+(?:(?:new|local|small|own)\s+){0,2}(?:company|business|brand|organization|organisation|startup|store|shop|studio|restaurant|cafe|products?|services?|app|platform)\b/iu.test(
      prompt,
    ) ||
    /\b(?:advertis\w*|promot\w*|introduc\w*|market\w*)\s+(?:what we do|us|ourselves)\b/iu.test(
      prompt,
    )
  ) {
    const project = projectName.trim() || 'Company';
    return conciseDesignTitle(
      Array.from(project).length <= 20 ? `${project} Advertisement` : project,
    );
  }

  const named = /\b(?:called|named|titled)\s+["“]?([^"”\n,.!?;]{2,60})/iu.exec(
    prompt,
  )?.[1];
  const quoted = /["“]([^"”\n]{2,60})["”]/u.exec(prompt)?.[1];
  if (named || quoted) return conciseDesignTitle(named || quoted || '');

  const first = lines[0].replace(/^[\s"“”'‘’•*-]+/u, '');
  const withoutTask = first
    .replace(
      /^(?:(?:please\s+)?(?:can|could)\s+you\s+)?(?:make|create|design|generate|draw|produce|render)\b.{0,60}?\b(?:poster|flyer|graphic|image|design|campaign)\b\s*(?:for|about|of|with|showing|that says)?\s*/iu,
      '',
    )
    .replace(
      /^(?:i|we)\s+(?:want|need)\s+(?:(?:a|an|the|new)\s+){0,3}(?:poster|flyer|graphic|image|design|campaign)\s*(?:for|about|of)?\s*/iu,
      '',
    )
    .replace(
      /^(?:please\s+)?(?:(?:can|could|would)\s+you\s+)?(?:help\s+(?:me|us)\s+)?(?:to\s+)?(?:plan|organize|organise|host|arrange|promote)\s+/iu,
      '',
    )
    .replace(
      /^(?:i|we)(?:(?:['’](?:m|re)|\s+(?:am|are))\s+(?:planning|organizing|organising|hosting|arranging)|\s+(?:(?:would\s+like|want|need)\s+to\s+(?:plan|organize|organise|host|arrange)|(?:want|need)))\s+/iu,
      '',
    )
    .replace(
      /^help\s+(?:(?:me|us)\s+)?(?:with\s+)?(?:planning|organizing|organising|hosting|arranging)\s+/iu,
      '',
    );
  const subject = withoutTask
    .replace(/^(?:for|about|of)\s+/iu, '')
    .replace(
      withoutTask === first ? /^(?:our|my)\s+/iu : /^(?:an?|the|our|my)\s+/iu,
      '',
    )
    .replace(
      /^(?:explaining|advertising|promoting|announcing|celebrating|introducing)\s+/iu,
      '',
    )
    .split(
      /[.!?;]|\s+(?:on|at)\s+(?=\d|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))/iu,
    )[0]
    .trim();
  const candidate = subject || 'New design';
  const titled =
    candidate === candidate.toLocaleLowerCase()
      ? candidate.replace(/\b\p{L}/gu, (letter) => letter.toUpperCase())
      : candidate;
  return conciseDesignTitle(titled);
}

function withoutGreeting(value: string) {
  return value
    .trim()
    .replace(/^(?:hi|hello|hey)(?:\s+there)?(?:[,!.]+\s*|\s+|$)/iu, '')
    .replace(
      /^(?:let['’]s|let\s+us)\s+(?=(?:plan|organize|organise|host|arrange|promote)\s)/iu,
      '',
    );
}

function isConversationalFiller(text: string) {
  return (
    !text ||
    /^(?:thanks?(?:\s+(?:you|for\s+(?:your\s+)?help))?|thank\s+you|help\s+(?:me|us)|how\s+are\s+you|how['’]s\s+(?:it\s+going|your\s+day)|good\s+(?:morning|afternoon|evening)|ok(?:ay)?|yes|no|sure|images?)[\s.!?]*$/iu.test(
      text,
    )
  );
}

/** Greetings, thanks and acknowledgements never name an event. */
export function isGreeting(value: string) {
  return isConversationalFiller(withoutGreeting(value));
}

/** Only sent user context or saved event facts can name a placeholder event. */
export function eventTitleFromConversation(
  campaign: Pick<Campaign, 'name' | 'event' | 'messages'>,
  projectName = '',
) {
  if (!isPlaceholderTitle(campaign.name)) return campaign.name;
  if (!isPlaceholderTitle(campaign.event.title))
    return conciseDesignTitle(campaign.event.title);
  for (const message of campaign.messages ?? []) {
    if (message.role !== 'user') continue;
    const text = withoutGreeting(message.text);
    if (isConversationalFiller(text)) continue;
    const title = designTitleFromPrompt(text, projectName);
    if (
      isPlaceholderTitle(title) ||
      /^(?:(?:an?|the|my|our)\s+)?(?:(?:new|some)\s+)?(?:event|poster|flyer|graphic|image|design|campaign|help|ideas?)(?:\s+ideas?)?$/iu.test(
        title,
      ) ||
      /^(?:what|how|can|could|would|do|does|is|are)\b/iu.test(title)
    )
      continue;
    return title;
  }
  return campaign.name;
}

/** A completed poster must not replace a concise or manually edited design name. */
export function resolvedDesignTitle(
  currentName: string,
  originalName: string,
  eventTitle: string,
) {
  return currentName === originalName &&
    isPlaceholderTitle(currentName) &&
    !isPlaceholderTitle(eventTitle)
    ? conciseDesignTitle(eventTitle)
    : currentName;
}

/** Keep a sent design visible while its save and workspace refresh finish. */
export function withSubmittedDesign(
  index: WorkspaceIndex,
  campaign: Campaign,
): WorkspaceIndex {
  if (!canPersistDesign(campaign)) return index;
  const existing = index.designs.find((row) => row.id === campaign.id);
  const hasPoster =
    campaign.document.layers.length > 0 ||
    !!campaign.canvases?.some((canvas) => canvas.document.layers.length > 0);
  const poster = eventPosterCanvas(campaign);
  const row: DesignRow = {
    // Server-only facts (the page's registration state, the venue) stay from the index row.
    ...existing,
    id: campaign.id,
    name: campaign.name,
    campaignId: campaign.campaignId ?? null,
    updated_at:
      campaign.updatedAt || existing?.updated_at || new Date().toISOString(),
    revision: campaign.revision,
    pinned: Number(!!campaign.pinned),
    archived: Number(!!campaign.archived),
    settled: Number(eventIsSettled(campaign)),
    ...(campaign.teamId !== undefined ? { teamId: campaign.teamId } : {}),
    ...(campaign.lifecycle ? { lifecycle: campaign.lifecycle } : {}),
    draft: Number(!hasPoster),
    preview: (
      campaign.composerDraft?.trim() ||
      campaign.brief.trim() ||
      existing?.preview ||
      'Ready to edit'
    ).slice(0, 300),
    thumbnail: eventPosterThumbnail(campaign),
    background: poster?.document.background ?? campaign.document.background,
  };
  return {
    ...index,
    designs: [row, ...index.designs.filter((item) => item.id !== row.id)],
  };
}

/** Empty composers, reference attachments and view settings are not designs. */
export function canPersistDesign(campaign: Campaign) {
  return (
    campaign.revision > 0 ||
    (!!campaign.campaignId &&
      (hasDraftText(campaign) ||
        campaign.document.layers.length > 0 ||
        !!campaign.canvases?.some(
          (canvas) => canvas.document.layers.length > 0,
        )))
  );
}

export function campaignDestination(
  groups: CampaignGroup[],
  selection: string | null | undefined,
  openDesignCampaignId?: string | null,
  recentDesigns: Pick<DesignRow, 'campaignId' | 'updated_at'>[] = [],
): string | null {
  const active = groups.filter((group) => !group.archived);
  const available = new Set(active.map((group) => group.id));
  if (selection && available.has(selection)) return selection;
  if (openDesignCampaignId && available.has(openDesignCampaignId))
    return openDesignCampaignId;
  // Recover old "No campaign" preferences and selections deleted elsewhere.
  // The workspace's designs are ordered by their most recent activity.
  const recent = recentDesigns.find(
    (design) => design.campaignId && available.has(design.campaignId),
  );
  if (recent?.campaignId) return recent.campaignId;
  return (
    active.reduce<CampaignGroup | undefined>(
      (latest, group) =>
        !latest || group.updatedAt > latest.updatedAt ? group : latest,
      undefined,
    )?.id ?? null
  );
}

export function groupFromRow(input: unknown): CampaignGroup {
  const row = input as Record<string, unknown>;
  const text = (key: string) => (typeof row[key] === 'string' ? row[key] : '');
  return {
    id: text('id'),
    name: text('name'),
    brandBrief: text('brand_brief'),
    brandKit: readBrandKit(row.brand_kit),
    pinned: !!row.pinned,
    archived: !!row.archived,
    revision: Number(row.revision),
    updatedAt: text('updated_at'),
  };
}
export function designFromRow(row: {
  payload: string;
  group_id: string | null;
}): Campaign {
  return { ...JSON.parse(row.payload), campaignId: row.group_id };
}
export function designTranscript(
  messages: Campaign['messages'],
  next: NonNullable<Campaign['messages']>[number],
) {
  const transcript = [...(messages ?? []).slice(-99), next];
  // Leave space in the saved payload for all editable aspect ratios.
  let characters = transcript.reduce(
    (total, message) => total + message.text.length,
    0,
  );
  while (characters > 120000 && transcript.length > 1)
    characters -= transcript.shift()!.text.length;
  return transcript;
}
