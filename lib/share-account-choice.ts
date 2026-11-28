import type { Campaign } from './document.ts';
import type { CachedReadState } from './cached-read-state.ts';
import type { OrganizationDefaults } from './event-workspace.ts';
import { SHARE_PLATFORMS, type SocialAccount } from './social-platforms.ts';
import { shareAccounts } from './share-accounts.ts';

type ChoiceScope = { eventId: string; organizationId: string | null };
export type ShareAccountChoice = ChoiceScope &
  (
    | { status: 'loading' | 'error'; error: string }
    | {
        status: 'resolved';
        /** null means a successfully read, unconfigured organization default. */
        accountIds: string[] | null;
        source: 'event' | 'organization' | 'unset';
        refreshing: boolean;
        error: string;
      }
  );

export function organizationAccountDefaultsUrl(organizationId?: string | null) {
  return (
    '/api/organization-defaults?organizationId=' +
    encodeURIComponent(organizationId ?? '')
  );
}

/** An unknown read is never an unrestricted choice. Known exact-scope data survives refresh. */
export function resolveShareAccountChoice(
  campaign: Campaign,
  read: Pick<
    CachedReadState<OrganizationDefaults>,
    'url' | 'data' | 'busy' | 'error'
  >,
): ShareAccountChoice {
  const scope = {
    eventId: campaign.id,
    organizationId: campaign.campaignId ?? null,
  };
  const override = campaign.organizationOverrides?.connectedAccountIds;
  if (override !== undefined)
    return {
      ...scope,
      status: 'resolved',
      source: 'event',
      accountIds: [...override],
      refreshing: false,
      error: '',
    };
  if (!scope.organizationId)
    return {
      ...scope,
      status: 'error',
      error: 'Choose an Organization for this Event before sharing.',
    };
  const matches =
    read.url === organizationAccountDefaultsUrl(scope.organizationId);
  const data =
    matches && read.data?.organizationId === scope.organizationId
      ? read.data
      : null;
  if (data)
    return {
      ...scope,
      status: 'resolved',
      source: data.revision === 0 ? 'unset' : 'organization',
      accountIds: data.revision === 0 ? null : [...data.connectedAccountIds],
      refreshing: read.busy,
      error: read.error,
    };
  const error = matches ? read.error : '';
  return { ...scope, status: error ? 'error' : 'loading', error };
}

export function resolvedShareAccounts(
  campaign: Campaign,
  accounts: SocialAccount[],
  choice: ShareAccountChoice,
) {
  if (
    choice.status !== 'resolved' ||
    choice.eventId !== campaign.id ||
    choice.organizationId !== (campaign.campaignId ?? null)
  )
    return [];
  return shareAccounts(accounts, choice.accountIds ?? undefined);
}

/** Discovery never makes an account excluded by Event/Organization choices selectable. */
export function shareConnectionChoices(
  campaign: Campaign,
  accounts: SocialAccount[],
  choice: ShareAccountChoice,
) {
  if (
    choice.status !== 'resolved' ||
    choice.eventId !== campaign.id ||
    choice.organizationId !== (campaign.campaignId ?? null)
  )
    return [];
  const available = new Set(
    resolvedShareAccounts(campaign, accounts, choice).map((a) => a.platform),
  );
  return SHARE_PLATFORMS.filter((platform) => !available.has(platform)).map(
    (platform) => ({
      platform,
      hasConnectedAccount: accounts.some((a) => a.platform === platform),
    }),
  );
}

export function requireShareAccountChoice(
  campaign: Campaign,
  choice: ShareAccountChoice,
) {
  if (
    choice.eventId !== campaign.id ||
    choice.organizationId !== (campaign.campaignId ?? null)
  )
    throw Error(
      'The Event’s account choices changed. Wait for its accounts to load, then try again.',
    );
  if (choice.status !== 'resolved')
    throw Error(
      choice.status === 'loading'
        ? 'The Event’s account choices are loading. Wait for them before preparing or reviewing sharing.'
        : 'The Event’s account choices could not load. Retry account choices in Share, then try again.',
    );
  return choice;
}
