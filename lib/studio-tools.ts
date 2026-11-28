import { z } from 'zod';
import type { SocialOptions } from './social-contract.ts';
import type { StudioAgentToolActivity } from './studio-agent-runs.ts';
import { studioNavigationCommandSchema } from './studio-navigation.ts';
import {
  eventOperationsToolSchemas,
  eventOperationsCommandLabel,
  eventOperationsNeedsConfirmation,
} from './event-operations-agent-tools.ts';

// A deliberate native-option subset. Grants, consent assertions and internal
// caption/review fingerprints are created only by the native review adapter.
export const studioShareOptionsSchema = z
  .object({
    conversationId: z.string().min(1).max(1000).optional(),
    recipientName: z.string().max(200).optional(),
    destinationId: z.string().max(200).optional(),
    altText: z.string().max(1000).optional(),
    title: z.string().max(300).optional(),
    collaborators: z
      .array(z.string().regex(/^[a-zA-Z0-9._]{1,30}$/))
      .max(3)
      .optional(),
    userTags: z
      .array(
        z
          .object({
            username: z.string().regex(/^[a-zA-Z0-9._]{1,30}$/),
            x: z.number().min(0).max(1),
            y: z.number().min(0).max(1),
            mediaIndex: z.number().int().min(0).max(11),
          })
          .strict(),
      )
      .max(20)
      .optional(),
    privacy: z.string().min(1).max(80).optional(),
    commercialContentType: z
      .enum(['none', 'brand_organic', 'brand_content'])
      .optional(),
    allowComment: z.boolean().optional(),
    autoAddMusic: z.boolean().optional(),
    musicSoundId: z
      .string()
      .regex(/^\d{1,40}$/)
      .optional(),
    musicCountry: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .optional(),
  })
  .strict() satisfies z.ZodType<SocialOptions>;

// Browser-safe protocol only. Provider instructions and credentials stay server-side.
const id = z.string().min(1).max(100);
const targetId = z.string().min(1).max(300);
const color = z.string().regex(/^#[a-fA-F0-9]{6}$/);
const brandPart = z.enum(['colors', 'icon', 'logo', 'sponsorLogos']);
const brandChoice = z
  .object({
    mode: z.enum(['set', 'clear', 'inherit']),
    brief: z.string().max(3000).optional(),
    sourceOrganizationId: z.uuid().optional(),
    primaryColor: color.optional(),
    secondaryColors: z.array(color).max(20).optional(),
    logoAssetId: z.uuid().optional(),
    iconAssetId: z.uuid().optional(),
    sponsorAssetIds: z.array(z.uuid()).max(20).optional(),
    removeLogo: z.boolean().optional(),
    removeIcon: z.boolean().optional(),
  })
  .strict();
const accountChoice = z
  .object({
    mode: z.enum(['set', 'clear', 'inherit']),
    accountIds: z.array(targetId).max(50).optional(),
  })
  .strict();
const ids = z
  .array(id)
  .max(12)
  .refine((items) => new Set(items).size === items.length);
const details = z
  .object({
    title: z.string().min(1).max(150).optional(),
    organizer: z.string().max(200).optional(),
    date: z.string().max(200).optional(),
    time: z.string().max(150).optional(),
    venue: z.string().max(300).optional(),
    description: z.string().max(2500).optional(),
    website: z.string().max(500).optional(),
  })
  .strict();

export const studioToolSchemas = {
  ...eventOperationsToolSchemas,
  navigate_studio: studioNavigationCommandSchema,
  search_web: z
    .object({ query: z.string().trim().min(1).max(1000) })
    .strict(),
  call_human: z.object({}).strict(),
  delegate_tasks: z
    .object({
      tasks: z
        .array(
          z
            .object({
              name: z.string().trim().min(1).max(80),
              instruction: z.string().trim().min(1).max(4000),
            })
            .strict(),
        )
        .min(1)
        .max(3),
    })
    .strict(),
  read_workspace: z
    .object({
      section: z.enum([
        'organizations',
        'teams',
        'defaults',
        'events',
        'branding',
      ]),
      organizationId: z.uuid().optional(),
      query: z.string().max(150).optional(),
      offset: z.number().int().min(0).max(10000).optional(),
    })
    .strict(),
  manage_workspace: z
    .object({
      action: z.enum([
        'create_organization',
        'rename_organization',
        'create_team',
        'rename_team',
        'assign_event',
        'event_branding',
        'event_accounts',
        'organization_branding',
        'organization_accounts',
        'archive_event',
        'restore_event',
        'connect_account',
      ]),
      targetId: z.uuid().optional(),
      organizationId: z.uuid().optional(),
      name: z.string().trim().min(1).max(150).optional(),
      assignment: z
        .object({ organizationId: z.uuid(), teamId: z.uuid().nullable() })
        .strict()
        .optional(),
      branding: brandChoice.optional(),
      accounts: accountChoice.optional(),
    })
    .strict(),
  read_library: z
    .object({
      section: z.enum(['places', 'search_places', 'audio']),
      organizationId: z.uuid().optional(),
      teamId: z.uuid().optional(),
      accountId: targetId.optional(),
      country: z
        .string()
        .regex(/^[A-Z]{2}$/)
        .optional(),
      query: z.string().trim().max(300).optional(),
      favoritesOnly: z.boolean().optional(),
      offset: z.number().int().min(0).max(10000).optional(),
    })
    .strict(),
  manage_library: z
    .object({
      action: z.enum([
        'save_place',
        'update_place',
        'delete_place',
        'reuse_place',
        'favorite_audio',
        'set_audio',
        'preview_audio',
      ]),
      targetId: targetId.optional(),
      place: z
        .object({
          organizationId: z.uuid(),
          teamId: z.uuid().nullable(),
          label: z.string().trim().min(1).max(150),
          sourceId: targetId.optional(),
          point: z
            .object({
              lat: z.number().min(-90).max(90),
              lng: z.number().min(-180).max(180),
            })
            .strict()
            .optional(),
        })
        .strict()
        .optional(),
      audio: z
        .object({
          accountId: targetId,
          country: z
            .string()
            .regex(/^[A-Z]{2}$/)
            .optional(),
          soundId: z
            .string()
            .regex(/^\d{1,40}$/)
            .optional(),
          favorite: z.boolean().optional(),
          mode: z.enum(['sound', 'automatic', 'none']).optional(),
          destinationId: targetId.optional(),
        })
        .strict()
        .optional(),
    })
    .strict(),
  read_event: z
    .object({
      section: z.enum(['overview', 'posters', 'comments', 'share', 'all']),
    })
    .strict(),
  update_event: z
    .object({
      name: z.string().min(1).max(100).optional(),
      details: details.optional(),
      endsAt: z.iso.datetime({ offset: true }).nullable().optional(),
      timeZone: z.string().min(1).max(100).optional(),
      settlement: z.enum(['auto', 'active', 'settled']).optional(),
    })
    .strict(),
  generate_poster: z
    .object({
      mode: z.enum(['new', 'edit', 'new_idea', 'format']),
      instruction: z.string().max(10000),
      sourceCanvasId: id.nullable(),
      format: z
        .object({
          w: z.number().int().min(200).max(5000),
          h: z.number().int().min(200).max(5000),
        })
        .strict()
        .nullable(),
      useBranding: z.array(brandPart).max(4).optional(),
      omitBranding: z.array(brandPart).max(4).optional(),
      /** Independent fresh-concept posters to choose between, one image request each. */
      choices: z.number().int().min(2).max(4).optional(),
    })
    .strict(),
  manage_posters: z
    .object({
      action: z.enum([
        'rename',
        'group',
        'ungroup',
        'select',
        'delete',
        'undo',
        'redo',
        'download',
      ]),
      canvasIds: ids,
      name: z.string().min(1).max(100).nullable(),
      groupId: id.nullable(),
      downloadFormat: z.enum(['png', 'svg', 'youtube_jpeg']).optional(),
    })
    .strict(),
  prepare_share: z
    .object({
      mode: z.enum(['merge', 'replace', 'remove']).optional(),
      accountIds: z.array(targetId).min(1).max(12).optional(),
      canvasIds: ids.optional(),
      placement: z.enum(['post', 'carousel', 'story', 'message']).optional(),
      selection: z
        .object({
          mode: z.enum(['group', 'custom']),
          groupId: id.optional(),
          canvasIds: ids.optional(),
        })
        .strict()
        .optional(),
      instruction: z.string().max(2500),
      destinations: z
        .array(
          z
            .object({
              accountId: targetId,
              placement: z
                .enum(['post', 'carousel', 'story', 'message'])
                .optional(),
              selection: z
                .object({
                  mode: z.enum(['group', 'custom']),
                  groupId: id.optional(),
                  canvasIds: ids.optional(),
                })
                .strict()
                .optional(),
              caption: z.string().max(10000).optional(),
              options: studioShareOptionsSchema.optional(),
            })
            .strict(),
        )
        .min(1)
        .max(30)
        .optional(),
    })
    .strict(),
  submit_share: z
    .object({
      draftId: targetId,
      destinationIds: z
        .array(targetId)
        .min(1)
        .max(30)
        .refine((items) => new Set(items).size === items.length)
        .optional(),
      action: z.enum([
        'publish',
        'schedule',
        'cancel_schedule',
        'retry_failed',
      ]),
      scheduledAt: z.iso.datetime({ offset: true }).nullable(),
      timeZone: z.string().max(100).nullable(),
    })
    .strict(),
  read_monitoring: z
    .object({
      section: z.enum([
        'accounts',
        'deliveries',
        'metrics',
        'comments',
        'inbox',
        'contacts',
      ]),
      targetId: targetId.nullable(),
    })
    .strict(),
  act_monitoring: z
    .object({
      action: z.enum([
        'reply_comment',
        'like_comment',
        'unlike_comment',
        'hide_comment',
        'delete_comment',
        'reply_message',
        'save_contact',
        'delete_contact',
      ]),
      targetId,
      text: z.string().max(5000).nullable(),
    })
    .strict(),
  settings_choice: z
    .object({
      section: z.enum(['appearance', 'keybinds']),
      key: z.string().min(1).max(80),
      value: z.string().max(200),
    })
    .strict(),
};
export type StudioToolName = keyof typeof studioToolSchemas;
export const STUDIO_CHILD_READ_TOOLS = [
  'read_workspace',
  'read_library',
  'read_monitoring',
  'read_event_operations',
] as const;
export type StudioClientToolName = Exclude<StudioToolName, 'read_event'>;
export const STUDIO_CLIENT_TOOLS = Object.keys(studioToolSchemas).filter(
  (name) => name !== 'read_event',
) as StudioClientToolName[];
type CommandBase = {
  operationId: string;
  eventId: string;
  revision: number;
  userMessageId: string;
  requiresConfirmation: boolean;
};
export type StudioCommand = {
  [K in StudioClientToolName]: CommandBase & {
    tool: K;
    args: z.infer<(typeof studioToolSchemas)[K]>;
  };
}[StudioClientToolName];

export function studioCommandNeedsConfirmation(
  command: Pick<StudioCommand, 'tool' | 'args'>,
) {
  return (
    eventOperationsNeedsConfirmation(command) ||
    ['submit_share', 'act_monitoring', 'call_human'].includes(command.tool) ||
    ('action' in command.args &&
      ((command.tool === 'manage_workspace' &&
        command.args.action === 'archive_event') ||
        (command.tool === 'manage_posters' &&
          command.args.action === 'delete') ||
        (command.tool === 'manage_library' &&
          command.args.action === 'delete_place')))
  );
}

export const studioToolResultSchema = z
  .object({
    status: z.enum([
      'completed',
      'accepted',
      'needs_confirmation',
      'unavailable',
      'failed',
      'cancelled',
    ]),
    summary: z.string().min(1).max(4000),
    canvasIds: ids.optional(),
    receiptIds: z.array(targetId).max(24).optional(),
    data: z.json().optional(),
  })
  .strict()
  .refine(
    (result) => JSON.stringify(result).length <= 16000,
    'Tool result is too large.',
  );
export type StudioToolResult = z.infer<typeof studioToolResultSchema>;
export type StudioAgentContext = {
  eventId: string;
  revision: number;
  activeCanvasId?: string;
  capabilities: StudioClientToolName[];
  /** The first sentence of a new event, sent from Create. */
  create?: true;
};
export type StudioAgentActivity = {
  eventId: string | null;
  phase:
    | 'idle'
    | 'thinking'
    | 'working'
    | 'confirmation'
    | 'completed'
    | 'stopped'
    | 'error';
  label: string;
  operationId?: string;
  backgroundWork?: boolean;
};
export type StudioAgentReply =
  | {
      status: 'completed';
      text: string;
      canvasIds: string[];
      backgroundWork: boolean;
      activities?: StudioAgentToolActivity[];
    }
  | {
      status: 'command';
      command: StudioCommand;
      continuation: string;
      activities?: StudioAgentToolActivity[];
      delegations?: StudioDelegation[];
    };
export type StudioDelegation = {
  id: string;
  name: string;
  instruction: string;
  authorization: string;
};
export const studioDelegationSchema = z
  .object({
    id: z.uuid(),
    name: z.string().min(1).max(80),
    instruction: z.string().min(1).max(4000),
    authorization: z.string().min(1).max(350000),
  })
  .strict();

export const studioAgentRequestSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('child_start'),
      eventId: z.uuid(),
      revision: z.number().int().positive(),
      authorization: z.string().min(1).max(350000),
    })
    .strict(),
  z
    .object({
      kind: z.literal('start'),
      eventId: z.uuid(),
      revision: z.number().int().positive(),
      userMessageId: z.string().min(1).max(80),
      activeCanvasId: id.optional(),
      capabilities: z
        .array(z.enum(STUDIO_CLIENT_TOOLS))
        .max(STUDIO_CLIENT_TOOLS.length),
      create: z.literal(true).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('resume'),
      eventId: z.uuid(),
      revision: z.number().int().positive(),
      continuation: z.string().min(1).max(350000),
      operationId: z.uuid(),
      result: studioToolResultSchema,
      confirmed: z.boolean().optional(),
    })
    .strict(),
]);
export type StudioAgentRequest = z.infer<typeof studioAgentRequestSchema>;

export function studioCommandLabel(command: StudioCommand): string {
  switch (command.tool) {
    case 'navigate_studio':
      return 'Opening Studio view';
    case 'search_web':
      return 'Searching the web';
    case 'call_human':
      return 'Call a person';
    case 'read_event_operations':
    case 'manage_event_operations':
      return eventOperationsCommandLabel(command)!;
    case 'delegate_tasks':
      return `Working with ${command.args.tasks.length} subagents`;
    case 'read_workspace':
      return 'Reading your workspace';
    case 'manage_workspace':
      return 'Review workspace change';
    case 'read_library':
      return 'Reading your library';
    case 'manage_library':
      return 'Review library action';
    case 'update_event':
      return 'Updating event details';
    case 'generate_poster':
      return command.args.mode === 'format'
        ? 'Preparing a new size'
        : command.args.choices
          ? `${command.args.choices} posters to choose from`
          : 'Preparing your poster';
    case 'manage_posters':
      return 'Organizing posters';
    case 'prepare_share':
      return 'Preparing your sharing draft';
    case 'submit_share':
      return command.args.action === 'schedule'
        ? 'Schedule reviewed post'
        : command.args.action === 'cancel_schedule'
          ? 'Cancel scheduled post'
          : command.args.action === 'retry_failed'
            ? 'Retry failed destinations'
            : 'Publish reviewed post';
    case 'read_monitoring':
      return 'Checking event activity';
    case 'act_monitoring':
      return {
        reply_comment: 'Reply to comment',
        like_comment: 'Like comment',
        unlike_comment: 'Unlike comment',
        hide_comment: 'Hide comment',
        delete_comment: 'Delete comment',
        reply_message: 'Reply to message',
        save_contact: 'Save contact',
        delete_contact: 'Delete contact',
      }[command.args.action];
    case 'settings_choice':
      return 'Updating your preference';
  }
}
