import { api } from './client.ts';
import type { Campaign, CampaignGroup } from './document.ts';
import type { WorkspaceIndex } from './workspace.ts';
import {
  brandKitSchema,
  readBrandKit,
  type BrandKit,
} from './campaign-brand.ts';
import {
  applyEventDetailsEdit,
  eventDetailsValues,
} from './event-management.ts';
import {
  eventOrganizationOverridesSchema,
  organizationDefaultsInputSchema,
  teamInputSchema,
  teamUpdateSchema,
  type OrganizationDefaults,
  type Team,
} from './event-workspace.ts';
import type { SocialAccountsResponse } from './social-contract.ts';
import { studioToolSchemas, type StudioCommand } from './studio-tools.ts';
import {
  exactFields,
  nativeFailure,
  nativeRead,
  nativeResult,
  nativeScope,
  required,
  reviewNative,
  sameNativeValue,
  saveNativeEvent,
  type NativeOptions,
  type NativePlan,
  type StudioWorkspaceContext,
} from './studio-workspace-native.ts';

type Command = Extract<StudioCommand, { tool: 'manage_workspace' }>;
const q = (value: string) => JSON.stringify(value);
const defaultsUrl = (id: string) =>
  '/api/organization-defaults?' + new URLSearchParams({ organizationId: id });
const groupUrl = (id: string) =>
  '/api/campaign-groups/' + encodeURIComponent(id);
const assetId = (url: string) =>
  /^\/api\/assets\/([a-f0-9-]{36})$/.exec(url)?.[1];

function kitAssets(kit: BrandKit) {
  return [
    kit.logo,
    kit.icon,
    ...(kit.logoVariants ?? []),
    ...kit.sponsorLogos,
  ].filter((asset): asset is NonNullable<typeof asset> => !!asset);
}
export function brandView(
  brief: string | undefined,
  kit: BrandKit | undefined,
  offset = 0,
) {
  return {
    mode: kit === undefined && brief === undefined ? 'inherit' : 'override',
    brief: brief ?? null,
    kit: kit
      ? {
          primaryColor: kit.primaryColor ?? null,
          secondaryColors: kit.secondaryColors.slice(0, 20),
          additionalColorCount: Math.max(0, kit.secondaryColors.length - 20),
          logo: kit.logo
            ? { id: assetId(kit.logo.url), name: kit.logo.name }
            : null,
          icon: kit.icon
            ? { id: assetId(kit.icon.url), name: kit.icon.name }
            : null,
          assets: page(
            [
              ...(kit.logoVariants ?? []).map((asset) => ({
                id: assetId(asset.url),
                name: asset.name,
                role: 'logo_variant',
                usage: asset.usage?.slice(0, 200),
              })),
              ...kit.sponsorLogos.map((asset) => ({
                id: assetId(asset.url),
                name: asset.name,
                role: 'sponsor',
              })),
            ],
            offset,
            5,
          ),
        }
      : null,
  };
}
function page<T>(rows: T[], offset = 0, limit = 10) {
  return {
    rows: rows.slice(offset, offset + limit),
    nextOffset: offset + limit < rows.length ? offset + limit : null,
    total: rows.length,
  };
}
export async function ownedWorkspace(
  context: StudioWorkspaceContext,
  options: NativeOptions,
  fresh = false,
) {
  return nativeRead<WorkspaceIndex>(
    '/api/workspace',
    context,
    options.signal,
    fresh,
  );
}
export async function ownedOrganization(
  id: string,
  context: StudioWorkspaceContext,
  options: NativeOptions,
  active = true,
) {
  const group = await nativeRead<CampaignGroup>(
    groupUrl(id),
    context,
    options.signal,
    true,
  );
  if (group.id !== id || (active && group.archived))
    throw Error('Choose an owned active organization.');
  return group;
}
export async function ownedTeam(
  id: string | null,
  organizationId: string,
  context: StudioWorkspaceContext,
  options: NativeOptions,
) {
  if (!id) return null;
  const team = await nativeRead<Team>(
    '/api/teams/' + encodeURIComponent(id),
    context,
    options.signal,
    true,
  );
  if (team.id !== id || team.organizationId !== organizationId)
    throw Error('The team does not belong to that organization.');
  return team;
}
export async function ownedAccountChoices(
  ids: string[],
  context: StudioWorkspaceContext,
  options: NativeOptions,
) {
  const response = await nativeRead<SocialAccountsResponse>(
    '/api/accounts',
    context,
    options.signal,
    true,
  );
  if (response.error) throw Error(response.error);
  if (new Set(ids).size !== ids.length)
    throw Error('Choose each account once.');
  const accounts = ids.map((id) =>
    response.accounts.find((account) => account.id === id),
  );
  if (
    accounts.some(
      (account) =>
        !account || account.status !== 'active' || account.unavailable,
    )
  )
    throw Error('Choose owned available connected accounts.');
  return accounts.map((account) => ({
    id: account!.id,
    name: account!.name,
    platform: account!.platform,
  }));
}
async function readWorkspace(
  command: Extract<StudioCommand, { tool: 'read_workspace' }>,
  options: NativeOptions,
  context: StudioWorkspaceContext,
) {
  const args = studioToolSchemas.read_workspace.parse(command.args);
  const current = nativeScope(command, options, context);
  const workspace = await ownedWorkspace(context, options);
  const organizationId = args.organizationId ?? current.campaignId;
  const matching = (name: string) =>
    !args.query ||
    name.toLocaleLowerCase().includes(args.query.toLocaleLowerCase());
  if (args.section === 'organizations')
    return nativeResult(
      'completed',
      'Owned organizations. Read the exact organization for its branding, defaults and teams.',
      page(
        workspace.campaigns
          .filter((group) => matching(group.name))
          .map((group) => ({
            id: group.id,
            name: group.name,
            revision: group.revision,
            archived: group.archived,
          })),
        args.offset,
      ),
    );
  if (args.section === 'events')
    return nativeResult(
      'completed',
      'Owned events, including archived events. Archiving and settlement are separate states.',
      page(
        workspace.designs
          .filter(
            (event) =>
              (!args.organizationId ||
                event.campaignId === args.organizationId) &&
              matching(event.name),
          )
          .map((event) => ({
            id: event.id,
            name: event.name,
            revision: event.revision,
            organizationId: event.campaignId,
            teamId: event.teamId,
            archived: !!event.archived,
            settled: !!event.settled,
          })),
        args.offset,
      ),
    );
  const group = workspace.campaigns.find(
    (group) => group.id === organizationId,
  );
  if (!group)
    throw Error('Read organizations and choose an owned organization ID.');
  if (args.section === 'teams') {
    const response = await nativeRead<{ teams: Team[] }>(
      '/api/teams?' + new URLSearchParams({ organizationId: group.id }),
      context,
      options.signal,
    );
    if (response.teams.some((team) => team.organizationId !== group.id))
      throw Error('The team list changed scope.');
    return nativeResult(
      'completed',
      'Named teams in this organization. An event may also have no team.',
      page(
        response.teams
          .filter((team) => matching(team.name))
          .map(({ id, name, revision, organizationId }) => ({
            id,
            name,
            revision,
            organizationId,
          })),
        args.offset,
      ),
    );
  }
  const eventIdentity = {
    id: current.id,
    organizationId: current.campaignId,
    teamId: current.teamId ?? null,
  };
  const groupIdentity = {
    id: group.id,
    name: group.name,
    revision: group.revision,
  };
  if (args.section === 'branding')
    return nativeResult(
      'completed',
      'Saved branding and current event overrides. Asset IDs identify existing owned branding; use each assets.nextOffset to read the remaining assets.',
      {
        organization: {
          ...groupIdentity,
          branding: brandView(group.brandBrief, group.brandKit, args.offset),
        },
        event: {
          ...eventIdentity,
          branding: brandView(
            current.organizationOverrides?.brandBrief,
            current.organizationOverrides?.brandKit,
            args.offset,
          ),
        },
      },
    );
  const defaults = await nativeRead<OrganizationDefaults>(
    defaultsUrl(group.id),
    context,
    options.signal,
  );
  if (defaults.organizationId !== group.id)
    throw Error('Organization defaults changed scope.');
  return nativeResult(
    'completed',
    'Saved account defaults and current event overrides. An unset default differs from an explicit empty account list. Read branding separately for asset IDs. Use each nextOffset to read all selected accounts.',
    {
      organization: groupIdentity,
      accountDefaults: {
        revision: defaults.revision,
        configured: defaults.revision > 0,
        accountIds: page(defaults.connectedAccountIds, args.offset).rows,
        nextOffset: page(defaults.connectedAccountIds, args.offset).nextOffset,
      },
      event: {
        ...eventIdentity,
        accounts: current.organizationOverrides?.connectedAccountIds
          ? page(current.organizationOverrides.connectedAccountIds, args.offset)
              .rows
          : null,
        nextOffset: page(
          current.organizationOverrides?.connectedAccountIds ?? [],
          args.offset,
        ).nextOffset,
      },
    },
  );
}

function chosenBrand(
  choice: NonNullable<Command['args']['branding']>,
  base: { brandBrief?: string; brandKit?: BrandKit },
  workspace: WorkspaceIndex,
  event: Campaign,
) {
  if (choice.mode !== 'set') {
    exactFields(choice, ['mode']);
    return choice.mode === 'clear'
      ? { brandBrief: '', brandKit: readBrandKit(null) }
      : {};
  }
  let source = base;
  if (choice.sourceOrganizationId) {
    source = required(
      workspace.campaigns.find(
        (group) => group.id === choice.sourceOrganizationId && !group.archived,
      ),
      'Read the owned source organization before copying its branding.',
    );
  }
  const kit = structuredClone(readBrandKit(source.brandKit));
  const known = [
    ...workspace.campaigns.flatMap((group) =>
      kitAssets(readBrandKit(group.brandKit)),
    ),
    ...kitAssets(readBrandKit(event.organizationOverrides?.brandKit)),
  ];
  const pick = (id: string) =>
    required(
      known.find((asset) => assetId(asset.url) === id),
      'Choose an existing owned brand asset ID returned by read_workspace.',
    );
  if (choice.primaryColor !== undefined) kit.primaryColor = choice.primaryColor;
  if (choice.secondaryColors !== undefined)
    kit.secondaryColors = choice.secondaryColors;
  if (choice.logoAssetId && choice.removeLogo)
    throw Error('Choose a logo or remove it, not both.');
  if (choice.iconAssetId && choice.removeIcon)
    throw Error('Choose an icon or remove it, not both.');
  if (choice.logoAssetId) kit.logo = pick(choice.logoAssetId);
  if (choice.iconAssetId) kit.icon = pick(choice.iconAssetId);
  if (choice.removeLogo) {
    delete kit.logo;
    delete kit.logoVariants;
  }
  if (choice.removeIcon) delete kit.icon;
  if (choice.sponsorAssetIds)
    kit.sponsorLogos = choice.sponsorAssetIds.map(pick);
  return {
    brandBrief: choice.brief ?? source.brandBrief ?? '',
    brandKit: brandKitSchema.parse(kit),
  };
}
function accountIds(choice: NonNullable<Command['args']['accounts']>) {
  if (choice.mode !== 'set') exactFields(choice, ['mode']);
  return choice.mode === 'inherit'
    ? undefined
    : choice.mode === 'clear'
      ? []
      : required(choice.accountIds, 'Supply the exact account IDs to set.');
}
async function prepare(
  command: Command,
  options: NativeOptions,
  context: StudioWorkspaceContext,
): Promise<NativePlan> {
  const args = studioToolSchemas.manage_workspace.parse(command.args);
  const current = structuredClone(nativeScope(command, options, context));
  const allowed: Record<Command['args']['action'], string[]> = {
    create_organization: ['name'],
    rename_organization: ['targetId', 'name'],
    create_team: ['organizationId', 'name'],
    rename_team: ['targetId', 'name'],
    assign_event: ['assignment'],
    event_branding: ['branding'],
    event_accounts: ['accounts'],
    organization_branding: ['targetId', 'branding'],
    organization_accounts: ['targetId', 'accounts'],
    archive_event: ['targetId'],
    restore_event: ['targetId'],
    connect_account: [],
  };
  exactFields(args, ['action', ...allowed[args.action]]);
  const mutate = async (url: string, method: string, payload: unknown) => {
    const saved = await api<{
      id?: string;
      revision?: number;
      organizationId?: string;
      name?: string;
      archived?: boolean;
    }>(url, { method, body: JSON.stringify(payload) });
    context.cache.invalidatePrefix('/api/campaign-groups');
    context.cache.invalidatePrefix('/api/teams');
    context.cache.invalidatePrefix('/api/organization-defaults');
    context.cache.invalidate('/api/workspace');
    context.refreshWorkspace();
    return nativeResult('completed', 'Native workspace change saved.', {
      id: saved.id,
      revision: saved.revision,
      organizationId: saved.organizationId,
      name: saved.name,
      archived: saved.archived,
    });
  };
  const reviewEvent = (
    summary: string,
    update: (value: Campaign) => Campaign,
    check?: NativePlan['check'],
  ): NativePlan => ({
    summary: `${summary}\nEvent: ${q(current.name)}.`,
    check,
    apply: async () => {
      const saved = await saveNativeEvent(context, current, update);
      return nativeResult('completed', 'Event change saved.', {
        eventId: saved.id,
        revision: saved.revision,
        archived: saved.archived ?? false,
      });
    },
  });
  if (args.action === 'create_organization') {
    const name = required(args.name, 'Supply the organization name.');
    return {
      summary: `Create organization ${q(name)} with empty branding and no configured account defaults. The current event stays assigned where it is.`,
      apply: () =>
        mutate('/api/campaign-groups', 'POST', {
          name,
          brandBrief: '',
          brandKit: readBrandKit(null),
          pinned: false,
          archived: false,
        }),
    };
  }
  if (args.action === 'connect_account')
    return {
      summary:
        'Open the native organization and account controls in this screen. You must choose the account and complete provider OAuth yourself; this does not connect an account or change credentials.',
      apply: async () => {
        required(
          context.openAccountControls,
          'Native account controls are unavailable.',
        )();
        return nativeResult(
          'completed',
          'Native account controls opened. No account has been connected; complete the provider authorization there.',
        );
      },
    };
  if (args.action === 'create_team' || args.action === 'rename_team') {
    const name = required(args.name, 'Supply the team name.');
    const team =
      args.action === 'rename_team'
        ? await nativeRead<Team>(
            '/api/teams/' + required(args.targetId, 'Choose the team ID.'),
            context,
            options.signal,
            true,
          )
        : null;
    if (team && team.id !== args.targetId)
      throw Error('Team identity changed.');
    const group = await ownedOrganization(
      team?.organizationId ??
        required(args.organizationId, 'Choose the organization.'),
      context,
      options,
    );
    const payload = team
      ? teamUpdateSchema.parse({ name, revision: team.revision })
      : teamInputSchema.parse({ name, organizationId: group.id });
    return {
      summary: `${team ? `Rename team ${q(team.name)} (${team.id}), revision ${team.revision}, to` : 'Create team'} ${q(name)} in organization ${q(group.name)} (${group.id}).`,
      check: async () => {
        sameNativeValue(
          group,
          await ownedOrganization(group.id, context, options),
        );
        if (team)
          sameNativeValue(
            team,
            await nativeRead(
              '/api/teams/' + team.id,
              context,
              options.signal,
              true,
            ),
          );
      },
      apply: () =>
        mutate(
          team ? '/api/teams/' + team.id : '/api/teams',
          team ? 'PUT' : 'POST',
          payload,
        ),
    };
  }
  if (args.action === 'assign_event') {
    const assignment = required(
      args.assignment,
      'Choose an organization and team ID, or an explicit null team.',
    );
    const group = await ownedOrganization(
      assignment.organizationId,
      context,
      options,
    );
    const team = await ownedTeam(assignment.teamId, group.id, context, options);
    const edit = {
      ...eventDetailsValues(current),
      campaignId: group.id,
      teamId: team?.id ?? null,
    };
    return reviewEvent(
      `Assign this event to ${q(group.name)} (${group.id})${team ? ` / ${q(team.name)} (${team.id})` : ', with no team'}. Existing explicit branding/account overrides remain. Inherited defaults follow the chosen organization.`,
      (value) => applyEventDetailsEdit(value, current, edit),
      async () => {
        sameNativeValue(
          group,
          await ownedOrganization(group.id, context, options),
        );
        sameNativeValue(
          team,
          await ownedTeam(team?.id ?? null, group.id, context, options),
        );
      },
    );
  }
  if (args.action === 'archive_event' || args.action === 'restore_event') {
    const id = args.targetId ?? current.id;
    const target =
      id === current.id
        ? current
        : await nativeRead<Campaign>(
            '/api/designs/' + id,
            context,
            options.signal,
            true,
          );
    if (target.id !== id) throw Error('Event identity changed.');
    const archived = args.action === 'archive_event';
    if (!!target.archived === archived)
      throw Error(
        archived
          ? 'This event is already archived.'
          : 'This event is already active in the workspace.',
      );
    const group = await ownedOrganization(
      required(target.campaignId, 'This event needs an owned organization.'),
      context,
      options,
    );
    const summary = `${archived ? 'Archive' : 'Restore'} event ${q(target.name)} in ${q(group.name)}. ${archived ? 'It leaves the sidebar and remains in Archived events. Posters and conversation are retained.' : 'It returns to the event list.'} Your current screen stays open.`;
    if (id === current.id)
      return reviewEvent(
        summary,
        (value) => ({ ...value, archived }),
        async () => {
          sameNativeValue(
            group,
            await ownedOrganization(group.id, context, options),
          );
        },
      );
    return {
      summary,
      check: async () => {
        sameNativeValue(
          group,
          await ownedOrganization(group.id, context, options),
        );
        sameNativeValue(
          target,
          await nativeRead('/api/designs/' + id, context, options.signal, true),
        );
      },
      apply: async () => {
        const result = await mutate('/api/designs/' + id, 'PUT', {
          ...target,
          archived,
        });
        context.cache.invalidate('design:' + id);
        return result;
      },
    };
  }
  const eventChoice =
    args.action === 'event_branding' || args.action === 'event_accounts';
  const group = await ownedOrganization(
    eventChoice
      ? required(current.campaignId, 'Choose an organization first.')
      : required(args.targetId, 'Choose the organization ID.'),
    context,
    options,
  );
  if (args.action === 'rename_organization') {
    const name = required(args.name, 'Supply the organization name.');
    return {
      summary: `Rename organization ${q(group.name)} (${group.id}), revision ${group.revision}, to ${q(name)}.`,
      check: async () =>
        sameNativeValue(
          group,
          await ownedOrganization(group.id, context, options),
        ),
      apply: () => mutate(groupUrl(group.id), 'PUT', { ...group, name }),
    };
  }
  if (
    args.action === 'event_accounts' ||
    args.action === 'organization_accounts'
  ) {
    const choice = required(
      args.accounts,
      'Choose set, clear or inherit accounts.',
    );
    if (!eventChoice && choice.mode === 'inherit')
      throw Error(
        'Organizations support set or clear account defaults; only events inherit.',
      );
    const ids = accountIds(choice);
    const accounts = await ownedAccountChoices(ids ?? [], context, options);
    const summary = `${eventChoice ? 'Event accounts' : `Account defaults for organization ${q(group.name)} (${group.id})`}: ${ids === undefined ? 'inherit the organization defaults' : ids.length ? JSON.stringify(accounts) : 'explicitly no accounts'}. This changes defaults, not connected accounts or accepted publications.`;
    const checkAccounts = async () => {
      sameNativeValue(
        group,
        await ownedOrganization(group.id, context, options),
      );
      sameNativeValue(
        accounts,
        await ownedAccountChoices(ids ?? [], context, options),
      );
    };
    if (eventChoice) {
      const edit = eventDetailsValues(current);
      edit.organizationOverrides.connectedAccountIds = ids;
      return reviewEvent(
        summary,
        (value) => applyEventDetailsEdit(value, current, edit),
        checkAccounts,
      );
    }
    const defaults = await nativeRead<OrganizationDefaults>(
      defaultsUrl(group.id),
      context,
      options.signal,
      true,
    );
    if (defaults.organizationId !== group.id)
      throw Error('Organization defaults changed scope.');
    const payload = organizationDefaultsInputSchema.parse({
      organizationId: group.id,
      connectedAccountIds: ids,
      revision: defaults.revision,
    });
    return {
      summary: `${summary}\nDefaults revision ${defaults.revision}.`,
      check: async () => {
        await checkAccounts();
        sameNativeValue(
          defaults,
          await nativeRead(
            defaultsUrl(group.id),
            context,
            options.signal,
            true,
          ),
        );
      },
      apply: () => mutate('/api/organization-defaults', 'PUT', payload),
    };
  }
  const choice = required(args.branding, 'Supply an explicit branding choice.');
  if (!eventChoice && choice.mode === 'inherit')
    throw Error(
      'Organizations support set or clear branding; only events inherit.',
    );
  const workspace = await ownedWorkspace(context, options, true);
  const before = eventChoice
    ? { ...group, ...current.organizationOverrides }
    : group;
  const next = chosenBrand(choice, before, workspace, current);
  const summary = `${eventChoice ? 'Event branding' : `Brand defaults for organization ${q(group.name)} (${group.id}), revision ${group.revision}`}: ${choice.mode === 'inherit' ? 'inherit organization branding' : JSON.stringify(brandView(next.brandBrief, next.brandKit))}. Existing poster images are not changed.`;
  const check = async () => {
    sameNativeValue(group, await ownedOrganization(group.id, context, options));
    const latest = await ownedWorkspace(context, options, true);
    sameNativeValue(workspace.campaigns, latest.campaigns);
  };
  if (eventChoice) {
    const edit = eventDetailsValues(current);
    edit.organizationOverrides = eventOrganizationOverridesSchema.parse({
      ...edit.organizationOverrides,
      brandBrief: next.brandBrief,
      brandKit: next.brandKit,
    });
    return reviewEvent(
      summary,
      (value) => applyEventDetailsEdit(value, current, edit),
      check,
    );
  }
  return {
    summary,
    check,
    apply: () => mutate(groupUrl(group.id), 'PUT', { ...group, ...next }),
  };
}
export async function executeWorkspaceCommand(
  command: StudioCommand,
  options: NativeOptions,
  context: StudioWorkspaceContext,
) {
  try {
    nativeScope(command, options, context, false);
    if (command.tool === 'read_workspace') {
      const result = await readWorkspace(command, options, context);
      nativeScope(command, options, context);
      return result;
    }
    if (command.tool !== 'manage_workspace')
      return nativeResult(
        'unavailable',
        'This adapter handles workspace actions only.',
      );
    return await reviewNative(command, options, context, () =>
      prepare(command, options, context),
    );
  } catch (cause) {
    return nativeFailure(cause, options);
  }
}
