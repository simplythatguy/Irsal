import { api } from './client.ts';
import type { Campaign } from './document.ts';
import type { ReadCache } from './read-cache.ts';
import { canonicalJson } from './social-state.ts';
import { eventOperationsCreatesRecord } from './event-operations-agent-tools.ts';
import {
  studioCommandNeedsConfirmation,
  studioToolResultSchema,
  type StudioCommand,
  type StudioToolResult,
} from './studio-tools.ts';

/** These callbacks are the same native save/history/control bindings as the UI. */
export type StudioWorkspaceContext = {
  cache: ReadCache;
  getCampaign: () => Campaign;
  assertActive: () => void;
  change: (
    update: (current: Campaign) => Campaign,
    checkpoint?: boolean | 'force',
  ) => void;
  save: () => Promise<Campaign>;
  refreshWorkspace: () => void;
  openAccountControls?: () => void;
  undo?: () => void;
  redo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  busy?: boolean;
};
export type NativeOptions = { signal: AbortSignal; confirmed: boolean };
export type NativePlan = {
  summary: string;
  check?: () => Promise<void>;
  apply: () => Promise<StudioToolResult>;
};
type Review = {
  fingerprint: string;
  eventSnapshot: string;
  createdAt: number;
  creationTurn?: string;
  ready?: Promise<NativePlan>;
  plan?: NativePlan;
  attempted: boolean;
  result?: StudioToolResult;
};
const operationsKey = 'studio-native:operations';
const unconfirmedCreationSummary =
  'A creation from this message is still in progress or may already have been saved. Its outcome is not confirmed, so no further creations will be submitted from this message. Read the saved state before explicitly requesting another creation.';

function creationTurnKey(command: StudioCommand) {
  if (
    (command.tool === 'manage_workspace' &&
      (command.args.action === 'create_organization' ||
        command.args.action === 'create_team')) ||
    (command.tool === 'manage_library' &&
      command.args.action === 'save_place') ||
    eventOperationsCreatesRecord(command)
  )
    return canonicalJson([command.eventId, command.userMessageId]);
}

function blockedCreation(reviews: Map<string, Review>, turn?: string) {
  if (!turn) return;
  for (const previous of reviews.values())
    if (
      previous.creationTurn === turn &&
      previous.attempted &&
      previous.result?.status !== 'completed'
    )
      return nativeResult('unavailable', unconfirmedCreationSummary);
}

export function nativeResult(
  status: StudioToolResult['status'],
  summary: string,
  data?: unknown,
): StudioToolResult {
  return studioToolResultSchema.parse({
    status,
    summary,
    ...(data === undefined ? {} : { data: JSON.parse(JSON.stringify(data)) }),
  });
}
export function nativeScope(
  command: StudioCommand,
  options: NativeOptions,
  context: StudioWorkspaceContext,
  revision = true,
) {
  options.signal.throwIfAborted();
  context.assertActive();
  const current = context.getCampaign();
  if (
    current.archived &&
    !(
      command.tool === 'manage_workspace' &&
      command.args.action === 'restore_event' &&
      (command.args.targetId ?? current.id) === current.id
    )
  )
    throw Error(
      'Restore this archived event before using other native actions.',
    );
  if (
    current.id !== command.eventId ||
    (revision && current.revision !== command.revision)
  )
    throw Error(
      'The event or its revision changed. Read the latest event and review again.',
    );
  return current;
}
export async function nativeRead<T>(
  url: string,
  context: StudioWorkspaceContext,
  signal: AbortSignal,
  fresh = false,
) {
  signal.throwIfAborted();
  context.assertActive();
  const value = await context.cache.read(
    url,
    (sharedSignal) => api<T>(url, { signal: sharedSignal }),
    fresh,
    signal,
  );
  signal.throwIfAborted();
  context.assertActive();
  return value;
}
export function exactFields(args: object, allowed: string[]) {
  if (Object.keys(args).some((key) => !allowed.includes(key)))
    throw Error(
      'This action contains fields for a different operation. Use only its documented fields.',
    );
}
export function required<T>(value: T | undefined | null, message: string): T {
  if (value === undefined || value === null) throw Error(message);
  return value;
}
export function sameNativeValue(before: unknown, after: unknown) {
  if (canonicalJson(before) !== canonicalJson(after))
    throw Error(
      'The reviewed target or its revision changed. Read it again and start a new review.',
    );
}
export async function saveNativeEvent(
  context: StudioWorkspaceContext,
  before: Campaign,
  update: (current: Campaign) => Campaign,
) {
  context.assertActive();
  sameNativeValue(before, context.getCampaign());
  context.change(update, 'force');
  const saved = await context.save();
  if (saved.id !== before.id || saved.revision <= before.revision)
    throw Error(
      'The native save did not confirm the changed event. Check its saved state before trying again.',
    );
  context.cache.invalidate('/api/workspace');
  context.refreshWorkspace();
  return saved;
}

/** Review is session-owned, exact-command-bound and never evicted to permit replay.
 * Creation APIs lack replay keys. Pending/ambiguous creations also fence their
 * authorizing event/message across operation IDs, actions and changed arguments.
 * Only confirmed completion or a new user message permits further creations. */
export async function reviewNative(
  command: StudioCommand,
  options: NativeOptions,
  context: StudioWorkspaceContext,
  prepare: () => Promise<NativePlan>,
) {
  nativeScope(command, options, context, false);
  if (!/^[a-f\d-]{36}$/i.test(command.operationId))
    throw Error('Invalid native operation ID.');
  let reviews = context.cache.peekState<Map<string, Review>>(operationsKey);
  if (!reviews) {
    reviews = new Map();
    context.cache.rememberState(operationsKey, reviews);
  }
  const fingerprint = canonicalJson(command);
  const needsConfirmation = studioCommandNeedsConfirmation(command);
  let review = reviews.get(command.operationId);
  if (review && review.fingerprint !== fingerprint)
    throw Error(
      'This operation ID already belongs to a different reviewed action.',
    );
  if (review?.result) return review.result;
  if (review?.attempted)
    return nativeResult(
      'unavailable',
      'This action was already dispatched. Its outcome is not confirmed; read the saved state. It will not be repeated.',
    );
  nativeScope(command, options, context);
  const creationTurn = creationTurnKey(command);
  const blocked = blockedCreation(reviews, creationTurn);
  if (blocked) return blocked;
  if (!review) {
    if (options.confirmed && needsConfirmation)
      throw Error('Review this exact native action before confirming it.');
    if (reviews.size >= 256)
      throw Error(
        'This session has reached its native action limit. Reopen Studio before requesting more actions.',
      );
    review = {
      fingerprint,
      eventSnapshot: canonicalJson(context.getCampaign()),
      createdAt: Date.now(),
      creationTurn,
      attempted: false,
    };
    reviews.set(command.operationId, review);
    review.ready = prepare();
  }
  const activeReviews = reviews;
  const assertReview = () => {
    nativeScope(command, options, context);
    if (context.cache.peekState(operationsKey) !== activeReviews)
      throw Error('The authenticated workspace session changed. Review again.');
    if (review!.eventSnapshot !== canonicalJson(context.getCampaign()))
      throw Error(
        'The event changed after this action was prepared. Review again.',
      );
    if (Date.now() - review!.createdAt > 5 * 60_000)
      throw Error(
        'This review expired. Read the target and start a new action.',
      );
  };
  const plan = review.plan ?? (await review.ready!);
  review.plan = plan;
  assertReview();
  if (needsConfirmation && !options.confirmed)
    return nativeResult('needs_confirmation', plan.summary);
  if (needsConfirmation) {
    const saved = await nativeRead<Campaign>(
      '/api/designs/' + encodeURIComponent(command.eventId),
      context,
      options.signal,
      true,
    );
    if (saved.id !== command.eventId || saved.revision !== command.revision)
      throw Error(
        'The saved event changed after review. Read it and review again.',
      );
  }
  await plan.check?.();
  assertReview();
  // Another Confirm may have completed its checks while this one was awaiting.
  if (review.attempted)
    return (
      review.result ??
      nativeResult(
        'unavailable',
        'This exact action is already being submitted.',
      )
    );
  // Different operation IDs can finish asynchronous preflight together. Reserve
  // this turn synchronously with attempted before invoking the creation API.
  const blockedAfterCheck = blockedCreation(activeReviews, creationTurn);
  if (blockedAfterCheck) return blockedAfterCheck;
  review.attempted = true;
  try {
    review.result = await plan.apply();
    return review.result;
  } catch (cause) {
    review.result = nativeResult(
      'failed',
      `${(cause as Error).message || 'Native action failed.'} ${creationTurn ? unconfirmedCreationSummary : 'The request will not be replayed; read the saved state before a new action.'}`.slice(
        0,
        4000,
      ),
    );
    return review.result;
  }
}

export function nativeFailure(cause: unknown, options: NativeOptions) {
  return nativeResult(
    options.signal.aborted ? 'cancelled' : 'failed',
    options.signal.aborted
      ? 'Stopped before the native action.'
      : (
          (cause as Error).message || 'This native action is unavailable.'
        ).slice(0, 4000),
  );
}
