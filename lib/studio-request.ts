import type { Campaign } from './document.ts';
import { eventFingerprint } from './event-content.ts';
import { canvasImageKey } from './image-comments.ts';

/** An asynchronous intent result belongs to this exact composer context, not a
 * later message, project, poster, attachment or set of brand choices. A stable
 * session identity keeps the key valid when a new draft receives its saved ID. */
export function studioRequestKey(
  campaign: Campaign,
  text = campaign.composerDraft ?? '',
  designIdentity = campaign.id,
) {
  return JSON.stringify({
    design: designIdentity,
    group: campaign.campaignId,
    canvas: campaign.activeCanvasId ?? 'main',
    image: canvasImageKey({
      document: campaign.document,
      format: campaign.canvasFormat ?? 'portrait',
    }),
    event: eventFingerprint(campaign),
    text,
    branding: campaign.brandSelection,
    attachments: campaign.attachments,
    comments: campaign.imageComments,
  });
}
