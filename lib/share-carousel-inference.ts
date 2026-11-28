import type { Campaign } from './document.ts';
import type { SocialAccount } from './social-contract.ts';
import {
  resolvedShareAccounts,
  type ShareAccountChoice,
} from './share-account-choice.ts';
import { canvasesFor } from './canvases.ts';
import {
  acceptsShareCanvas,
  shareCaptionScope,
  sharePostType,
  shareTypesFor,
} from './share-review.ts';

/** Only evidence used by carousel inference; caption autosaves do not retire it. */
export function shareCarouselInferenceScope(
  campaign: Campaign,
  destinationId: string,
  accounts: SocialAccount[],
  choice: ShareAccountChoice,
) {
  const destination = campaign.destinations.find((d) => d.id === destinationId);
  const account = resolvedShareAccounts(campaign, accounts, choice).find(
    (a) => a.id === destination?.accountId,
  );
  const override = campaign.organizationOverrides?.connectedAccountIds;
  if (
    !destination ||
    !account ||
    account.status !== 'active' ||
    account.unavailable ||
    !shareTypesFor(account).includes('carousel') ||
    destination.enabled === false ||
    destination.placement !== 'post' ||
    destination.platform !== account.platform ||
    sharePostType(destination) !== 'carousel' ||
    !campaign.shareDraft?.accountIds?.includes(account.id) ||
    (override !== undefined && !override.includes(account.id)) ||
    destination.canvasIds?.length ||
    destination.options?.carouselGroupId ||
    campaign.carouselGroups?.length
  )
    return null;
  // Match the route's bounded candidate set, including current active-canvas data.
  const candidates = canvasesFor(campaign)
    .filter((c) => acceptsShareCanvas(c, account, 'carousel'))
    .slice(-12);
  const canvasIds = candidates.map((c) => c.id);
  return {
    accountId: account.id,
    canvasIds,
    maximum: account.platform === 'instagram' ? 10 : 12,
    key: JSON.stringify([
      campaign.id,
      campaign.campaignId ?? null,
      campaign.teamId ?? null,
      destination.id,
      destination.format,
      destination.frameFormat ?? null,
      account.id,
      account.platform,
      account.provider,
      account.profileId,
      account.groupId,
      account.placementId,
      shareCaptionScope(campaign, { ...destination, canvasIds }),
      candidates.map((c) => [c.id, c.sourceCanvasId ?? null]),
    ]),
  };
}

/** Invalid membership/order is rejected as a whole, never filtered or repaired. */
export function validShareCarouselInference(
  canvasIds: unknown,
  scope: NonNullable<ReturnType<typeof shareCarouselInferenceScope>>,
): canvasIds is string[] {
  return (
    Array.isArray(canvasIds) &&
    canvasIds.length >= 2 &&
    canvasIds.length <= scope.maximum &&
    new Set(canvasIds).size === canvasIds.length &&
    canvasIds.every(
      (id) => typeof id === 'string' && scope.canvasIds.includes(id),
    )
  );
}
