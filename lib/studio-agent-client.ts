import type { DesignMessage } from './document.ts';
import {
  STUDIO_BASE_TURN_ROUNDS,
  STUDIO_MAX_PARENT_TURN_ROUNDS,
} from './studio-agent-limits.ts';
import { studioAgentReplyId } from './event-conversation.ts';
import type { ImageAttachment } from './image-attachments.ts';
import {
  studioNativeReview,
  studioReviewEvidenceMatches,
  studioReviewMatchesCommand,
  freezeStudioSnapshot,
  type StudioAgentExecution,
  type StudioMediaReviewEvidence,
  type StudioShareReview,
} from './studio-native-review.ts';
import {
  studioCommandLabel,
  studioCommandNeedsConfirmation,
  studioToolResultSchema,
  studioToolSchemas,
  STUDIO_CHILD_READ_TOOLS,
  studioDelegationSchema,
  type StudioAgentActivity,
  type StudioAgentContext,
  type StudioAgentReply,
  type StudioAgentRequest,
  type StudioCommand,
  type StudioToolResult,
  type StudioDelegation,
} from './studio-tools.ts';
import {
  studioAgentRunsFromJournal,
  type StudioAgentRun,
  type StudioAgentJournalEntry,
  type StudioAgentToolActivity,
} from './studio-agent-runs.ts';

export type StudioAgentSendOptions = {
  source?: 'text' | 'voice';
  messageId?: string;
  attachments?: ImageAttachment[];
};
export type StudioAgentConfirmation = {
  command: StudioCommand;
  summary: string;
  review?: StudioShareReview;
};
export type StudioAgentSnapshot = {
  busy: boolean;
  activity: StudioAgentActivity;
  error: string | null;
  confirmation: StudioAgentConfirmation | null;
  runs: StudioAgentRun[];
};
export type StudioAgentOptions = {
  eventId: string | null;
  getContext: () => Promise<StudioAgentContext>;
  appendMessages: (messages: DesignMessage[]) => Promise<void>;
  execute: (
    command: StudioCommand,
    context: StudioAgentExecution,
  ) => Promise<StudioToolResult>;
  onActivity?: (activity: StudioAgentActivity) => void;
  stopRun?: (eventId: string, runId: string, agentId?: string) => Promise<void>;
};
export const emptyStudioAgentSnapshot = (
  eventId: string | null,
): StudioAgentSnapshot => ({
  busy: false,
  activity: { eventId, phase: 'idle', label: '' },
  error: null,
  confirmation: null,
  runs: [],
});

/** Instance belongs to one mounted authenticated Event. No private cross-session cache. */
export class StudioAgentSession {
  private entries: StudioAgentJournalEntry[] = [];
  private runId: string | null = null;
  private children = new Map<string, AbortController>();
  private options: StudioAgentOptions;
  private controller: AbortController | null = null;
  private approval: {
    operationId: string;
    resolve: (
      approval: false | { reviewEvidence?: StudioMediaReviewEvidence },
    ) => void;
  } | null = null;
  private accepted = false;
  private snapshot: StudioAgentSnapshot;
  private disposed = false;
  private scope: string | null;
  private startedAsDraft: boolean;
  private observedSavedEvent = false;
  private changed: (value: StudioAgentSnapshot) => void;
  private request: typeof fetch;
  constructor(
    options: StudioAgentOptions,
    changed: (value: StudioAgentSnapshot) => void,
    // The default transport keeps native fetch's global receiver: a detached
    // call throws Illegal invocation in strict browsers. Custom transports are
    // stored untouched and still run as standalone functions.
    request: typeof fetch = (...args) => globalThis.fetch(...args),
  ) {
    this.options = options;
    this.scope = options.eventId;
    this.startedAsDraft = options.eventId === 'draft';
    this.snapshot = emptyStudioAgentSnapshot(options.eventId);
    this.changed = changed;
    this.request = request;
  }
  update(options: StudioAgentOptions) {
    this.options = options;
    if (options.eventId === this.scope && options.eventId !== 'draft')
      this.observedSavedEvent = true;
  }
  publish() {
    this.changed(this.snapshot);
  }
  adoptSavedEvent(eventId: string | null) {
    if (
      this.scope !== 'draft' ||
      !eventId ||
      eventId === 'draft' ||
      !this.controller
    )
      return false;
    this.scope = eventId;
    this.set({ activity: { ...this.snapshot.activity, eventId } });
    return true;
  }
  matchesEvent(eventId: string | null) {
    return (
      this.scope === eventId ||
      (this.startedAsDraft &&
        !this.observedSavedEvent &&
        !!this.controller &&
        eventId === 'draft')
    );
  }
  private set(patch: Partial<StudioAgentSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    if (!this.disposed) {
      this.changed(this.snapshot);
      if (patch.activity) this.options.onActivity?.(patch.activity);
    }
  }
  private record(entry: StudioAgentJournalEntry) {
    const index = this.entries.findIndex((saved) => saved.id === entry.id);
    if (index < 0) this.entries.push(entry);
    else this.entries[index] = entry;
    const runs = studioAgentRunsFromJournal(this.entries, true);
    for (const run of runs) {
      if (!run.endedAt && (run.id !== this.runId || !this.controller))
        run.status = 'interrupted';
      for (const child of run.children)
        if (!child.endedAt && !this.children.has(child.id))
          child.status = 'interrupted';
    }
    this.set({ runs });
  }
  hydrate(entries: StudioAgentJournalEntry[]) {
    const local = this.entries;
    this.entries = [
      ...new Map(
        [...local, ...entries].map((entry) => [entry.id, entry]),
      ).values(),
    ].sort((left, right) => Date.parse(left.at) - Date.parse(right.at));
    if (this.entries.length) this.record(this.entries[0]!);
  }
  private tool(
    eventId: string,
    runId: string,
    activity: StudioAgentToolActivity,
    agentId?: string,
  ) {
    this.record({
      kind: 'tool',
      id: activity.id + ':' + activity.status,
      eventId,
      runId,
      at: activity.endedAt ?? activity.startedAt,
      ...(agentId ? { agentId } : {}),
      activity,
    });
  }
  private persistStop(agentId?: string) {
    if (!this.runId || !this.scope || this.scope === 'draft') return;
    void this.options
      .stopRun?.(this.scope, this.runId, agentId)
      .catch(() => {});
  }
  stopChild(agentId: string) {
    const controller = this.children.get(agentId);
    if (!controller) return;
    controller.abort();
    this.children.delete(agentId);
    if (this.runId && this.scope)
      this.record({
        kind: 'child_finished',
        id: agentId + ':stopped',
        eventId: this.scope,
        runId: this.runId,
        agentId,
        status: 'stopped',
        at: new Date().toISOString(),
      });
    this.persistStop(agentId);
  }
  private active(controller: AbortController) {
    return (
      !this.disposed &&
      this.controller === controller &&
      !controller.signal.aborted
    );
  }
  stop() {
    for (const agentId of this.children.keys()) this.stopChild(agentId);
    if (this.runId && this.scope && this.controller) {
      this.record({
        kind: 'run_finished',
        id: this.runId + ':stopped',
        eventId: this.scope,
        runId: this.runId,
        status: 'stopped',
        at: new Date().toISOString(),
      });
      this.persistStop();
    }
    this.controller?.abort();
    this.controller = null;
    this.approval?.resolve(false);
    this.approval = null;
    this.set({
      busy: false,
      confirmation: null,
      activity: {
        eventId: this.options.eventId,
        phase: 'stopped',
        label: this.accepted
          ? 'Assistant stopped. Accepted work continues in background.'
          : 'Assistant stopped',
        backgroundWork: this.accepted,
      },
    });
  }
  dispose() {
    this.disposed = true;
    this.stop();
  }
  confirm(operationId: string, reviewEvidence?: StudioMediaReviewEvidence) {
    if (this.approval?.operationId === operationId) {
      const confirmation = this.snapshot.confirmation;
      if (
        confirmation?.command.tool === 'submit_share' &&
        (!confirmation.review ||
          !studioReviewEvidenceMatches(confirmation.review, reviewEvidence))
      )
        return;
      this.approval.resolve(
        reviewEvidence
          ? { reviewEvidence: freezeStudioSnapshot(reviewEvidence) }
          : {},
      );
      this.approval = null;
    }
  }
  decline(operationId: string) {
    if (this.approval?.operationId === operationId) {
      this.approval.resolve(false);
      this.approval = null;
    }
  }
  /** Accepted background work (a poster job) finished after its tool returned: its row reads the outcome. */
  settle(operationId: string, result: StudioToolResult) {
    const accepted = this.entries.findLast(
      (entry) => entry.kind === 'tool' && entry.activity.id === operationId,
    );
    if (accepted?.kind !== 'tool' || accepted.activity.status !== 'accepted')
      return;
    const at = new Date().toISOString();
    this.record({
      ...accepted,
      id: operationId + ':settled',
      at,
      activity: {
        ...accepted.activity,
        status: result.status,
        endedAt: at,
        summary: result.summary,
      },
    });
  }
  private async exchange(
    input: StudioAgentRequest,
    signal: AbortSignal,
  ): Promise<StudioAgentReply> {
    const request = this.request;
    const response = await request('/api/studio-agent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      signal,
    });
    const result = (await response.json()) as StudioAgentReply & {
      error?: string;
    };
    if (!response.ok)
      throw new Error(
        result.error || 'The assistant could not finish this turn.',
      );
    if (!['command', 'completed'].includes(result.status))
      throw new Error('Invalid assistant response.');
    return result;
  }
  async send(
    text: string,
    sendOptions: StudioAgentSendOptions = {},
  ): Promise<string | null> {
    if (
      this.controller ||
      this.disposed ||
      !this.options.eventId ||
      (!text.trim() && !sendOptions.attachments?.length)
    )
      return null;
    if (text.length > 10000) {
      this.set({ error: 'Keep your message under 10,000 characters.' });
      return null;
    }
    const options = this.options;
    let eventId = options.eventId!;
    const controller = new AbortController();
    this.controller = controller;
    this.accepted = false;
    const userMessageId = sendOptions.messageId ?? crypto.randomUUID();
    this.runId = userMessageId;
    const source = sendOptions.source ?? 'text';
    const seen = new Set<string>();
    this.set({
      busy: true,
      error: null,
      confirmation: null,
      activity: { eventId, phase: 'thinking', label: 'Thinking' },
    });
    try {
      await options.appendMessages([
        {
          id: userMessageId,
          role: 'user',
          text,
          source,
          createdAt: new Date().toISOString(),
          ...(sendOptions.attachments?.length
            ? { attachments: sendOptions.attachments }
            : {}),
        },
      ]);
      if (!this.active(controller)) return null;
      let context = await options.getContext();
      if (!this.active(controller)) return null;
      if (eventId === 'draft' && context.eventId !== 'draft') {
        if (this.scope !== 'draft' && this.scope !== context.eventId)
          throw new Error(
            'The selected Event changed while your first message was saved.',
          );
        this.scope = context.eventId;
        eventId = context.eventId;
        this.set({
          activity: { eventId, phase: 'thinking', label: 'Thinking' },
        });
      }
      if (context.eventId !== eventId)
        throw new Error('The Event changed before this message was sent.');
      this.record({
        kind: 'run_started',
        id: userMessageId + ':start',
        eventId,
        runId: userMessageId,
        source,
        at: new Date().toISOString(),
      });
      let reply = await this.exchange(
        { kind: 'start', ...context, userMessageId },
        controller.signal,
      );
      for (
        let steps = 0;
        steps < STUDIO_MAX_PARENT_TURN_ROUNDS && this.active(controller);
        steps++
      ) {
        for (const activity of reply.activities ?? [])
          this.tool(eventId, userMessageId, activity);
        if (reply.status === 'completed') {
          const message: DesignMessage = {
            id: studioAgentReplyId(userMessageId),
            role: 'assistant',
            text: reply.text.slice(0, 10000),
            source,
            createdAt: new Date().toISOString(),
            ...(reply.canvasIds.length ? { canvasIds: reply.canvasIds } : {}),
          };
          await options.appendMessages([message]);
          if (!this.active(controller)) return null;
          this.accepted ||= reply.backgroundWork;
          this.set({
            activity: {
              eventId,
              phase: 'completed',
              label: 'New reply',
              backgroundWork: this.accepted,
            },
          });
          this.record({
            kind: 'run_finished',
            id: userMessageId + ':complete',
            eventId,
            runId: userMessageId,
            status: 'completed',
            at: new Date().toISOString(),
          });
          return message.text;
        }
        const { command } = reply;
        if (
          command.eventId !== eventId ||
          command.userMessageId !== userMessageId ||
          seen.has(command.operationId)
        )
          throw new Error(
            'Duplicate or incorrectly scoped assistant operation was stopped.',
          );
        if (
          !context.capabilities.includes(command.tool) ||
          !Object.hasOwn(studioToolSchemas, command.tool)
        )
          throw new Error('This assistant action is unavailable.');
        studioToolSchemas[command.tool].parse(command.args);
        seen.add(command.operationId);
        context = await options.getContext();
        if (!this.active(controller)) return null;
        if (
          context.eventId !== eventId ||
          context.revision !== command.revision
        )
          throw new Error(
            'The Event changed. Send a new message to use its latest state.',
          );
        this.set({
          activity: {
            eventId,
            phase: 'working',
            label: studioCommandLabel(command),
            operationId: command.operationId,
          },
        });
        const startedAt = new Date().toISOString();
        this.tool(eventId, userMessageId, {
          id: command.operationId,
          tool: command.tool,
          label: studioCommandLabel(command),
          status: 'running',
          startedAt,
        });
        let confirmed = false;
        const nativeResult =
          command.tool === 'delegate_tasks'
            ? await this.delegate(
                reply.delegations,
                command,
                eventId,
                source,
                controller,
              )
            : await options.execute(command, {
                signal: controller.signal,
                confirmed,
              });
        // Extract the symbol channel before schema parsing; only the bounded text
        // result can cross the server/model continuation boundary below.
        const review = studioNativeReview(nativeResult);
        let result = studioToolResultSchema.parse(nativeResult);
        // Preview for these operations must never mutate. Native adapter owns exact receipt/grant checks.
        const external = studioCommandNeedsConfirmation(command);
        if (external && ['completed', 'accepted'].includes(result.status))
          throw new Error(
            'External actions require a concrete Chat review before execution.',
          );
        if (!this.active(controller)) return null;
        this.tool(eventId, userMessageId, {
          id: command.operationId,
          tool: command.tool,
          label: studioCommandLabel(command),
          status: result.status,
          startedAt,
          endedAt: new Date().toISOString(),
          summary: result.summary,
        });
        if (
          result.status === 'needs_confirmation' &&
          command.tool !== 'generate_poster'
        ) {
          if (
            command.tool === 'submit_share' &&
            (!review || !studioReviewMatchesCommand(review, command))
          )
            throw new Error(
              'The exact prepared media review is unavailable. Nothing was sent. Prepare the sharing draft again.',
            );
          this.set({
            confirmation: {
              command,
              summary: result.summary,
              ...(review ? { review } : {}),
            },
            activity: {
              eventId,
              phase: 'confirmation',
              label: 'Review in Chat',
              operationId: command.operationId,
            },
          });
          const approval = await new Promise<
            false | { reviewEvidence?: StudioMediaReviewEvidence }
          >((resolve) => {
            this.approval = { operationId: command.operationId, resolve };
          });
          confirmed = !!approval;
          if (!this.active(controller)) return null;
          this.set({ confirmation: null });
          if (confirmed) {
            const current = await options.getContext();
            if (!this.active(controller)) return null;
            if (
              current.eventId !== eventId ||
              current.revision !== command.revision
            )
              throw new Error(
                'The Event changed after review. Review the latest draft before continuing.',
              );
            this.set({
              activity: {
                eventId,
                phase: 'working',
                label: studioCommandLabel(command),
                operationId: command.operationId,
              },
            });
            result = studioToolResultSchema.parse(
              await options.execute(command, {
                signal: controller.signal,
                confirmed: true,
                ...(approval
                  ? { reviewEvidence: approval.reviewEvidence }
                  : {}),
              }),
            );
          } else
            result = {
              status: 'cancelled',
              summary:
                'The user declined this proposed action; nothing was dispatched.',
            };
        }
        if (!this.active(controller)) return null;
        this.tool(eventId, userMessageId, {
          id: command.operationId,
          tool: command.tool,
          label: studioCommandLabel(command),
          status: result.status,
          startedAt,
          endedAt: new Date().toISOString(),
          summary: result.summary,
        });
        this.accepted ||= result.status === 'accepted';
        context = await options.getContext();
        if (!this.active(controller)) return null;
        if (context.eventId !== eventId)
          throw new Error(
            'The Event changed during this operation. Accepted work stays with the original Event.',
          );
        this.set({
          activity: {
            eventId,
            phase: 'thinking',
            label: 'Thinking',
            backgroundWork: this.accepted,
          },
        });
        reply = await this.exchange(
          {
            kind: 'resume',
            eventId,
            revision: context.revision,
            continuation: reply.continuation,
            operationId: command.operationId,
            result,
            confirmed,
          },
          controller.signal,
        );
      }
      if (this.active(controller))
        throw new Error(
          'This assistant turn reached its action limit. Your saved work is retained. Send a new message to continue.',
        );
      return null;
    } catch (error) {
      if (this.active(controller)) {
        const message =
          error instanceof Error
            ? error.message
            : 'The assistant could not finish this turn.';
        this.set({
          error: message,
          activity: {
            eventId,
            phase: 'error',
            label: message,
            backgroundWork: this.accepted,
          },
        });
        this.record({
          kind: 'run_finished',
          id: userMessageId + ':error',
          eventId,
          runId: userMessageId,
          status: 'error',
          error: message,
          at: new Date().toISOString(),
        });
      }
      return null;
    } finally {
      if (this.controller === controller) {
        this.controller = null;
        this.approval = null;
        this.set({ busy: false, confirmation: null });
      }
    }
  }

  private async delegate(
    delegations: StudioDelegation[] | undefined,
    command: Extract<StudioCommand, { tool: 'delegate_tasks' }>,
    eventId: string,
    source: 'text' | 'voice',
    parent: AbortController,
  ): Promise<StudioToolResult> {
    if (
      !delegations ||
      !delegations.every(
        (task) => studioDelegationSchema.safeParse(task).success,
      ) ||
      delegations.length !== command.args.tasks.length ||
      delegations.some(
        (task, index) =>
          task.name !== command.args.tasks[index]?.name ||
          task.instruction !== command.args.tasks[index]?.instruction,
      ) ||
      new Set(delegations.map((task) => task.id)).size !== delegations.length
    )
      throw new Error('The subagent authorization is unavailable.');
    const results = await Promise.all(
      delegations.map((task) =>
        this.runChild(task, command, eventId, source, parent),
      ),
    );
    return {
      status: 'completed',
      summary: results
        .map((result) => result.name + ': ' + result.summary.slice(0, 1100))
        .join('\n')
        .slice(0, 4000),
      data: {
        children: results.map(({ id, name, status, summary }) => ({
          id,
          name,
          status,
          summary: summary.slice(0, 3000),
        })),
      },
    };
  }
  private async runChild(
    task: StudioDelegation,
    parentCommand: StudioCommand,
    eventId: string,
    source: 'text' | 'voice',
    parent: AbortController,
  ) {
    const runId = parentCommand.userMessageId;
    const controller = new AbortController();
    const deadline = AbortSignal.timeout(120000);
    this.children.set(task.id, controller);
    const abort = () => controller.abort();
    parent.signal.addEventListener('abort', abort, { once: true });
    deadline.addEventListener('abort', abort, { once: true });
    const startedAt = new Date().toISOString();
    this.record({
      kind: 'child_started',
      id: task.id + ':start',
      eventId,
      runId,
      agentId: task.id,
      name: task.name,
      instruction: task.instruction,
      source,
      at: startedAt,
    });
    this.record({
      kind: 'child_message',
      id: task.id + ':task',
      eventId,
      runId,
      agentId: task.id,
      at: startedAt,
      message: {
        id: task.id + ':task',
        role: 'user',
        text: task.instruction,
        source,
        createdAt: startedAt,
      },
    });
    try {
      let reply = await this.exchange(
        {
          kind: 'child_start',
          eventId,
          revision: parentCommand.revision,
          authorization: task.authorization,
        },
        controller.signal,
      );
      const seen = new Set<string>();
      for (let step = 0; step < STUDIO_BASE_TURN_ROUNDS; step++) {
        controller.signal.throwIfAborted();
        if (!this.active(parent))
          throw new DOMException('Assistant stopped', 'AbortError');
        for (const activity of reply.activities ?? [])
          this.tool(eventId, runId, activity, task.id);
        if (reply.status === 'completed') {
          const at = new Date().toISOString();
          this.record({
            kind: 'child_message',
            id: task.id + ':reply',
            eventId,
            runId,
            agentId: task.id,
            at,
            message: {
              id: task.id + ':reply',
              role: 'assistant',
              text: reply.text,
              source,
              createdAt: at,
            },
          });
          this.record({
            kind: 'child_finished',
            id: task.id + ':complete',
            eventId,
            runId,
            agentId: task.id,
            status: 'completed',
            at,
          });
          return {
            id: task.id,
            name: task.name,
            status: 'completed',
            summary: reply.text,
          };
        }
        const childCommand = reply.command;
        if (
          !STUDIO_CHILD_READ_TOOLS.some((tool) => tool === childCommand.tool) ||
          childCommand.eventId !== eventId ||
          childCommand.userMessageId !== runId ||
          seen.has(childCommand.operationId)
        )
          throw new Error('An invalid subagent action was stopped.');
        seen.add(childCommand.operationId);
        const toolAt = new Date().toISOString();
        this.tool(
          eventId,
          runId,
          {
            id: childCommand.operationId,
            tool: childCommand.tool,
            label: studioCommandLabel(childCommand),
            status: 'running',
            startedAt: toolAt,
          },
          task.id,
        );
        const result = studioToolResultSchema.parse(
          await this.options.execute(childCommand, {
            signal: controller.signal,
            confirmed: false,
          }),
        );
        controller.signal.throwIfAborted();
        if (
          result.status === 'accepted' ||
          result.status === 'needs_confirmation'
        )
          throw new Error(
            'A read-only subagent cannot submit or review native actions.',
          );
        this.tool(
          eventId,
          runId,
          {
            id: childCommand.operationId,
            tool: childCommand.tool,
            label: studioCommandLabel(childCommand),
            status: result.status,
            startedAt: toolAt,
            endedAt: new Date().toISOString(),
            summary: result.summary,
          },
          task.id,
        );
        reply = await this.exchange(
          {
            kind: 'resume',
            eventId,
            revision: childCommand.revision,
            continuation: reply.continuation,
            operationId: childCommand.operationId,
            result,
            confirmed: false,
          },
          controller.signal,
        );
      }
      throw new Error('This subagent reached its turn limit.');
    } catch (error) {
      const stopped =
        !deadline.aborted &&
        (controller.signal.aborted || !this.active(parent));
      const summary = deadline.aborted
        ? 'The subagent reached its two-minute time limit.'
        : stopped
          ? 'Subagent stopped.'
          : error instanceof Error
            ? error.message
            : 'The subagent could not finish.';
      this.record({
        kind: 'child_finished',
        id: task.id + (stopped ? ':stopped' : ':error'),
        eventId,
        runId,
        agentId: task.id,
        status: stopped ? 'stopped' : 'error',
        ...(stopped ? {} : { error: summary }),
        at: new Date().toISOString(),
      });
      return {
        id: task.id,
        name: task.name,
        status: stopped ? 'stopped' : 'error',
        summary,
      };
    } finally {
      parent.signal.removeEventListener('abort', abort);
      deadline.removeEventListener('abort', abort);
      this.children.delete(task.id);
    }
  }
}
