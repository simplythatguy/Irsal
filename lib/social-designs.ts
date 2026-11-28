import {
  dimensions,
  FORMATS,
  type Campaign,
  type DesignCanvas,
  type Format,
} from './document.ts';
import { canvasesFor } from './canvases.ts';
import { isSocialPlatform, type SocialFormat } from './social-platforms.ts';
import { socialImageFrame } from './social-media-format.ts';

export const SOCIAL_DESIGN_FORMATS = [
  'portrait',
  'story',
  'square',
  'landscape',
] as const;

export function aspectLabel(canvas: Pick<DesignCanvas, 'document' | 'format'>) {
  const size = dimensions(canvas.document, canvas.format);
  const ratio = size.width / size.height;
  for (const [value, label] of [
    [0.8, '4:5'],
    [9 / 16, '9:16'],
    [1, '1:1'],
    [16 / 9, '16:9'],
    [3 / 4, '3:4'],
    [3 / 2, '3:2'],
    [1.91, '1.91:1'],
    [2, '2:1'],
  ] as const)
    if (Math.abs(ratio - value) < 0.005) return label;
  if (canvas.format === 'print') return 'A4';
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
  const divisor = gcd(size.width, size.height);
  return `${size.width / divisor}:${size.height / divisor}`;
}

export function matchingSocialCanvas(
  campaign: Campaign,
  format: Format,
  preferred?: string,
) {
  const list = canvasesFor(campaign).filter((c) => c.document.layers.length);
  const ratio = FORMATS[format].width / FORMATS[format].height;
  const matches = (c: DesignCanvas) => {
    const size = dimensions(c.document, c.format);
    return Math.abs(size.width / size.height - ratio) < 0.005;
  };
  return (
    list.find((c) => c.id === preferred && matches(c)) ??
    [...list]
      .reverse()
      .find((c) => c.sourceCanvasId === preferred && matches(c)) ??
    [...list].reverse().find(matches)
  );
}

export function shareCanvasIds(campaign: Campaign) {
  return campaign.shareDraft?.canvasIds ?? [campaign.activeCanvasId ?? 'main'];
}

export function activeSocialDestinations(campaign: Campaign) {
  return campaign.destinations.filter(
    (d) =>
      d.enabled !== false &&
      isSocialPlatform(d.platform) &&
      (!campaign.shareDraft?.accountIds ||
        campaign.shareDraft.accountIds.includes(d.accountId)),
  );
}

export function selectShareCanvas(
  campaign: Campaign,
  canvasId: string,
  destinationId?: string,
): Campaign {
  return destinationId
    ? {
        ...campaign,
        destinations: campaign.destinations.map((d) =>
          d.id === destinationId
            ? { ...d, canvasIds: [canvasId], frameFormat: undefined }
            : d,
        ),
      }
    : {
        ...campaign,
        shareDraft: {
          ...(campaign.shareDraft ?? {
            uploads: [],
            mediaKind: 'image',
            schedules: [
              { id: 'announcement', label: 'Announcement', at: null },
            ],
          }),
          canvasIds: [canvasId],
          frameFormat: undefined,
        },
      };
}

export function fitShareCanvas(
  campaign: Campaign,
  canvasId: string,
  format: Format,
  destinationId?: string,
): Campaign {
  const next = selectShareCanvas(campaign, canvasId, destinationId);
  return destinationId
    ? {
        ...next,
        destinations: next.destinations.map((d) =>
          d.id === destinationId ? { ...d, frameFormat: format } : d,
        ),
      }
    : { ...next, shareDraft: { ...next.shareDraft!, frameFormat: format } };
}

/** Media shows the requested frame; Review applies the destination's limits. */
export function shareImageFrame(
  canvas: DesignCanvas,
  format: SocialFormat,
  frameFormat?: Format,
  preview = false,
) {
  const size = dimensions(canvas.document, frameFormat ?? canvas.format);
  return preview
    ? { width: 1080, height: Math.round((1080 * size.height) / size.width) }
    : socialImageFrame(format === 'story' ? 'story' : 'feed', size);
}

/** Prepare only the actual requested selections, sharing identical frames. */
export function socialImageJobs(campaign: Campaign) {
  const canvases = canvasesFor(campaign);
  const ids = shareCanvasIds(campaign);
  const destinations = activeSocialDestinations(campaign);
  const groups: {
    ids: string[];
    format: SocialFormat;
    frameFormat?: Format;
    preview?: boolean;
  }[] = [
    {
      ids,
      format: 'post',
      frameFormat: campaign.shareDraft?.frameFormat,
      preview: true,
    },
    ...destinations.map((d) => ({
      ids: d.canvasIds?.length ? d.canvasIds : ids,
      format: d.placement,
      frameFormat:
        d.frameFormat ??
        (d.canvasIds?.length ? undefined : campaign.shareDraft?.frameFormat),
    })),
  ];
  if (destinations.some((d) => d.placement === 'story'))
    groups.push({ ids, format: 'story' });
  const jobs = new Map<
    string,
    {
      canvas: DesignCanvas;
      presentation: 'feed' | 'story';
      frame: { width: number; height: number };
    }
  >();
  for (const group of groups) {
    const selected = group.ids
      .map((id) => canvases.find((c) => c.id === id))
      .filter((c): c is DesignCanvas => !!c?.document.layers.length);
    if (!selected.length) continue;
    const presentation = group.format === 'story' ? 'story' : 'feed';
    const frame = shareImageFrame(
      selected[0],
      group.format,
      group.frameFormat,
      group.preview,
    );
    for (const canvas of selected) {
      const canvasFrame =
        group.preview && !group.frameFormat
          ? shareImageFrame(canvas, group.format, undefined, true)
          : frame;
      jobs.set(
        `${canvas.id}:${presentation}:${canvasFrame.width}x${canvasFrame.height}`,
        {
          canvas,
          presentation,
          frame: canvasFrame,
        },
      );
    }
  }
  return [...jobs.values()];
}
