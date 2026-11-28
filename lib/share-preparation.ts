import type { Campaign, Destination } from './document.ts';
import type { SocialAccount, SocialOptions } from './social-contract.ts';
import { canvasesFor } from './canvases.ts';
import { eventFingerprint } from './event-content.ts';
import {
  manualShareGroups,
  setShareAccount,
  setShareType,
  shareCaptionScope,
  sharePostType,
  shareTypesFor,
  syncShareGroups,
  type SharePostType,
} from './share-review.ts';

export type ShareMediaSelection = {
  mode: 'group' | 'custom';
  groupId?: string;
  canvasIds?: string[];
};
export type SharePreparationIntent = {
  accountId: string;
  placement: SharePostType;
  selection?: ShareMediaSelection;
  caption?: string;
  options?: SocialOptions;
};
export type SharePreparationMode = 'merge' | 'replace' | 'remove';

/** Saved groups are exact; custom IDs deliberately detach the draft from its group. */
export function shareSelection(
  campaign: Campaign,
  destination: Destination,
  selection?: ShareMediaSelection,
) {
  const type = sharePostType(destination);
  if (selection?.mode === 'group') {
    if (
      type !== 'carousel' ||
      !selection.groupId ||
      selection.canvasIds !== undefined
    )
      throw Error(
        'Choose a saved carousel group by groupId only; its exact saved order is used.',
      );
    const group = manualShareGroups(campaign).find(
      (g) => g.id === selection.groupId,
    );
    if (!group)
      throw Error(
        'That saved carousel group is unavailable. Choose an existing group or an explicit custom selection.',
      );
    return { canvasIds: [...group.canvasIds], groupId: group.id };
  }
  if (selection) {
    if (
      selection.mode !== 'custom' ||
      selection.groupId !== undefined ||
      !selection.canvasIds
    )
      throw Error(
        'A custom selection requires exact poster IDs and no saved groupId.',
      );
    return { canvasIds: [...selection.canvasIds], groupId: undefined };
  }
  const groupId = destination.options?.carouselGroupId;
  if (groupId)
    return shareSelection(campaign, destination, { mode: 'group', groupId });
  if (destination.canvasIds?.length)
    return { canvasIds: [...destination.canvasIds], groupId: undefined };
  if (type === 'carousel') {
    const groups = manualShareGroups(campaign);
    if (groups.length === 1)
      return { canvasIds: [...groups[0].canvasIds], groupId: groups[0].id };
    if (groups.length > 1)
      throw Error(
        'Choose a saved carousel group by groupId, or explicitly choose custom poster IDs.',
      );
  }
  return { canvasIds: [...(destination.canvasIds ?? [])], groupId: undefined };
}

/** Shared native draft mutation. No uploads, model calls, consent or publishing authority. */
export function prepareShareDestinations(
  campaign: Campaign,
  accounts: SocialAccount[],
  intents: SharePreparationIntent[],
  mode: SharePreparationMode = 'merge',
) {
  if (
    !intents.length ||
    intents.length > 30 ||
    !['merge', 'replace', 'remove'].includes(mode)
  )
    throw Error('Choose at least one supported account and post type.');
  const keys = intents.map((i) => `${i.accountId}:${i.placement}`);
  if (new Set(keys).size !== keys.length)
    throw Error('Each account and post type may appear only once.');
  for (const i of intents) {
    const account = accounts.find((a) => a.id === i.accountId);
    if (
      !account ||
      !shareTypesFor(account).includes(i.placement) ||
      (mode !== 'remove' &&
        (account.status !== 'active' || account.unavailable))
    )
      throw Error('Choose active, owned accounts that support each post type.');
  }
  let next = syncShareGroups(campaign);
  if (mode === 'replace')
    next = {
      ...next,
      destinations: next.destinations.map((d) => ({ ...d, enabled: false })),
      ...(next.shareDraft
        ? { shareDraft: { ...next.shareDraft, accountIds: [] } }
        : {}),
    };
  const affected: string[] = [];
  for (const intent of intents) {
    const account = accounts.find((a) => a.id === intent.accountId)!;
    // Type first prevents account selection from also creating its default Post.
    next = setShareType(next, account, intent.placement, mode !== 'remove');
    if (mode !== 'remove') next = setShareAccount(next, account, true);
    const destination = next.destinations.find(
      (d) =>
        d.accountId === account.id && sharePostType(d) === intent.placement,
    );
    if (!destination) continue;
    affected.push(destination.id);
    if (mode === 'remove') continue;
    const selection = shareSelection(next, destination, intent.selection);
    const existing = new Set(
      canvasesFor(next)
        .filter((c) => c.document.layers.length)
        .map((c) => c.id),
    );
    if (
      !selection.canvasIds.length ||
      new Set(selection.canvasIds).size !== selection.canvasIds.length ||
      selection.canvasIds.some((id) => !existing.has(id)) ||
      (intent.placement === 'carousel'
        ? selection.canvasIds.length < 2
        : selection.canvasIds.length !== 1)
    )
      throw Error(
        'Choose exact completed poster IDs in posting order; a carousel needs at least two.',
      );
    let updated: Destination = {
      ...destination,
      canvasIds: selection.canvasIds,
      ...(intent.caption !== undefined
        ? { caption: intent.caption, captionBasis: eventFingerprint(next) }
        : {}),
      options: {
        ...destination.options,
        ...intent.options,
        postType: intent.placement,
        carouselGroupId: selection.groupId,
        contentPreviewConfirmed: false,
        expressConsentGiven: false,
        previewBasis: undefined,
      },
    };
    if (intent.caption !== undefined)
      updated = {
        ...updated,
        options: {
          ...updated.options,
          captionScope: shareCaptionScope(next, updated),
        },
      };
    next = {
      ...next,
      destinations: next.destinations.map((d) =>
        d.id === updated.id ? updated : d,
      ),
    };
  }
  return { campaign: next, destinationIds: affected };
}

/** Explicit subsets must all still be selected; preserve the native stable review order. */
export function shareDestinationSubset(
  destinations: Destination[],
  ids?: readonly string[],
) {
  if (ids === undefined) return destinations;
  if (
    !ids.length ||
    new Set(ids).size !== ids.length ||
    ids.some((id) => !destinations.some((d) => d.id === id))
  )
    throw Error(
      'Choose currently selected sharing destination IDs; unavailable or removed drafts need preparation again.',
    );
  return destinations.filter((d) => ids.includes(d.id));
}
