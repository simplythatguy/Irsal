import { z } from 'zod';

const identity = z.string().min(1).max(100);
const time = z.iso.datetime({ offset: true });
export const studioAgentRunStatusSchema = z.enum([
  'thinking',
  'working',
  'completed',
  'stopped',
  'error',
  'interrupted',
]);
export type StudioAgentRunStatus = z.infer<typeof studioAgentRunStatusSchema>;
export const studioAgentMessageSchema = z
  .object({
    id: identity,
    role: z.enum(['user', 'assistant']),
    text: z.string().max(10000),
    source: z.enum(['text', 'voice']),
    createdAt: time,
  })
  .strict();
export type StudioAgentMessage = z.infer<typeof studioAgentMessageSchema>;
export const studioAgentToolActivitySchema = z
  .object({
    id: identity,
    tool: z.string().min(1).max(80),
    label: z.string().max(200),
    status: z.enum([
      'running',
      'completed',
      'accepted',
      'needs_confirmation',
      'unavailable',
      'failed',
      'cancelled',
    ]),
    startedAt: time,
    endedAt: time.optional(),
    summary: z.string().max(4000).optional(),
  })
  .strict();
export type StudioAgentToolActivity = z.infer<
  typeof studioAgentToolActivitySchema
>;
export type StudioSubagentRun = {
  id: string;
  parentMessageId: string;
  name: string;
  instruction: string;
  status: StudioAgentRunStatus;
  startedAt: string;
  endedAt?: string;
  messages: StudioAgentMessage[];
  tools: StudioAgentToolActivity[];
  error?: string;
};
export type StudioAgentRun = {
  id: string;
  eventId: string;
  userMessageId: string;
  source: 'text' | 'voice';
  status: StudioAgentRunStatus;
  startedAt: string;
  endedAt?: string;
  tools: StudioAgentToolActivity[];
  children: StudioSubagentRun[];
};
const base = {
  id: z.string().min(1).max(160),
  eventId: z.uuid(),
  runId: identity,
  at: time,
};
export const studioAgentJournalEntrySchema = z.discriminatedUnion('kind', [
  z
    .object({
      ...base,
      kind: z.literal('run_started'),
      source: z.enum(['text', 'voice']),
    })
    .strict(),
  z
    .object({
      ...base,
      kind: z.literal('run_finished'),
      status: z.enum(['completed', 'stopped', 'error']),
      error: z.string().max(4000).optional(),
    })
    .strict(),
  z
    .object({
      ...base,
      kind: z.literal('child_started'),
      agentId: z.uuid(),
      name: z.string().min(1).max(80),
      instruction: z.string().min(1).max(4000),
      source: z.enum(['text', 'voice']),
    })
    .strict(),
  z
    .object({
      ...base,
      kind: z.literal('child_message'),
      agentId: z.uuid(),
      message: studioAgentMessageSchema,
    })
    .strict(),
  z
    .object({
      ...base,
      kind: z.literal('child_finished'),
      agentId: z.uuid(),
      status: z.enum(['completed', 'stopped', 'error']),
      error: z.string().max(4000).optional(),
    })
    .strict(),
  z
    .object({
      ...base,
      kind: z.literal('child_step'),
      agentId: z.uuid(),
      operationId: z.uuid(),
    })
    .strict(),
  z
    .object({
      ...base,
      kind: z.literal('tool'),
      agentId: z.uuid().optional(),
      activity: studioAgentToolActivitySchema,
    })
    .strict(),
]);
export type StudioAgentJournalEntry = z.infer<
  typeof studioAgentJournalEntrySchema
>;
export type StudioAgentJournalPage = {
  eventId: string;
  entries: StudioAgentJournalEntry[];
  nextCursor: string | null;
};

export function studioAgentRunsFromJournal(
  entries: readonly StudioAgentJournalEntry[],
  live = false,
): StudioAgentRun[] {
  const runs = new Map<string, StudioAgentRun>();
  for (const entry of entries) {
    if (entry.kind === 'run_started') {
      if (!runs.has(entry.runId))
        runs.set(entry.runId, {
          id: entry.runId,
          eventId: entry.eventId,
          userMessageId: entry.runId,
          source: entry.source,
          status: 'thinking',
          startedAt: entry.at,
          tools: [],
          children: [],
        });
      continue;
    }
    const run = runs.get(entry.runId);
    if (!run) continue;
    if (entry.kind === 'child_step') continue;
    if (entry.kind === 'run_finished') {
      if (run.status === 'stopped') continue;
      run.status = entry.status;
      run.endedAt = entry.at;
    } else if (entry.kind === 'child_started') {
      if (!run.children.some((child) => child.id === entry.agentId))
        run.children.push({
          id: entry.agentId,
          parentMessageId: entry.runId,
          name: entry.name,
          instruction: entry.instruction,
          status: 'thinking',
          startedAt: entry.at,
          messages: [],
          tools: [],
        });
    } else if (entry.kind === 'child_message') {
      const child = run.children.find((value) => value.id === entry.agentId);
      if (
        child &&
        !child.messages.some((message) => message.id === entry.message.id)
      )
        child.messages.push(entry.message);
    } else if (entry.kind === 'child_finished') {
      const child = run.children.find((value) => value.id === entry.agentId);
      if (child) {
        if (child.status === 'stopped') continue;
        child.status = entry.status;
        child.endedAt = entry.at;
        if (entry.error) child.error = entry.error;
      }
    } else {
      const target = entry.agentId
        ? run.children.find((child) => child.id === entry.agentId)
        : run;
      if (!target) continue;
      const index = target.tools.findIndex(
        (tool) => tool.id === entry.activity.id,
      );
      if (index < 0) target.tools.push(entry.activity);
      else target.tools[index] = entry.activity;
      if (!target.endedAt)
        target.status =
          entry.activity.status === 'running' ? 'working' : 'thinking';
    }
  }
  return [...runs.values()].map((run) => {
    if (!live && !run.endedAt) run.status = 'interrupted';
    for (const child of run.children) {
      if (!live && !child.endedAt) child.status = 'interrupted';
    }
    return run;
  });
}
