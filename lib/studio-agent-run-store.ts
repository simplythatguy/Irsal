import { z } from 'zod';
import { database, ApiError } from './server';
import { requestUser } from './request-user';
import {
  studioAgentJournalEntrySchema,
  type StudioAgentJournalEntry,
  type StudioAgentJournalPage,
} from './studio-agent-runs.ts';

export async function appendStudioAgentJournal(entry: StudioAgentJournalEntry) {
  const value = studioAgentJournalEntrySchema.parse(entry);
  const result = await database()
    .prepare(`INSERT INTO studio_agent_run_entries(event_id,owner_id,run_id,entry_id,entry)
    SELECT c.id,c.owner_id,?,?,?::jsonb FROM campaigns c WHERE c.id=? AND c.owner_id=?
    ON CONFLICT(event_id,entry_id) DO NOTHING RETURNING entry_id`)
    .bind(
      value.runId,
      value.id,
      JSON.stringify(value),
      value.eventId,
      requestUser().id,
    )
    .all();
  if (!result.results.length) {
    const existing = await database()
      .prepare(
        'SELECT entry_id FROM studio_agent_run_entries WHERE event_id=? AND owner_id=? AND entry_id=?',
      )
      .bind(value.eventId, requestUser().id, value.id)
      .first();
    if (!existing) throw new ApiError('Event not found.', 404);
  }
}
/** Lock the owned Event only for admission; text activity never changes its revision. */
export async function claimStudioAgentChild(
  entry: Extract<StudioAgentJournalEntry, { kind: 'child_started' }>,
) {
  const value = studioAgentJournalEntrySchema.parse(entry);
  if (value.kind !== 'child_started')
    throw new ApiError('Invalid subagent admission.', 400);
  const db = database();
  const ownerId = requestUser().id;
  const result = await db.batch([
    db
      .prepare('SELECT id FROM campaigns WHERE id=? AND owner_id=? FOR UPDATE')
      .bind(value.eventId, ownerId),
    db
      .prepare(`INSERT INTO studio_agent_run_entries(event_id,owner_id,run_id,entry_id,entry)
      SELECT c.id,c.owner_id,?,?,?::jsonb FROM campaigns c WHERE c.id=? AND c.owner_id=?
      AND EXISTS(SELECT 1 FROM studio_agent_run_entries root WHERE root.event_id=c.id AND root.owner_id=c.owner_id AND root.run_id=? AND root.entry->>'kind'='run_started')
      AND NOT EXISTS(SELECT 1 FROM studio_agent_run_entries ended WHERE ended.event_id=c.id AND ended.owner_id=c.owner_id AND ended.run_id=? AND ended.entry->>'kind'='run_finished')
      AND (SELECT count(*) FROM studio_agent_run_entries children WHERE children.event_id=c.id AND children.owner_id=c.owner_id AND children.run_id=? AND children.entry->>'kind'='child_started')<3
      AND NOT EXISTS(SELECT 1 FROM studio_agent_run_entries child WHERE child.event_id=c.id AND child.owner_id=c.owner_id AND child.entry_id=?)
      ON CONFLICT(event_id,entry_id) DO NOTHING RETURNING entry_id`)
      .bind(
        value.runId,
        value.id,
        JSON.stringify(value),
        value.eventId,
        ownerId,
        value.runId,
        value.runId,
        value.runId,
        value.id,
      ),
  ]);
  if (!result[1]?.results.length)
    throw new ApiError(
      'This subagent already ran, the parent stopped, or the turn reached its three-subagent limit.',
      409,
    );
}
export async function claimStudioAgentChildStep(
  entry: Extract<StudioAgentJournalEntry, { kind: 'child_step' }>,
) {
  const value = studioAgentJournalEntrySchema.parse(entry);
  if (value.kind !== 'child_step')
    throw new ApiError('Invalid subagent step.', 400);
  const db = database();
  const ownerId = requestUser().id;
  const result = await db.batch([
    db
      .prepare('SELECT id FROM campaigns WHERE id=? AND owner_id=? FOR UPDATE')
      .bind(value.eventId, ownerId),
    db
      .prepare(`INSERT INTO studio_agent_run_entries(event_id,owner_id,run_id,entry_id,entry)
      SELECT c.id,c.owner_id,?,?,?::jsonb FROM campaigns c WHERE c.id=? AND c.owner_id=?
      AND EXISTS(SELECT 1 FROM studio_agent_run_entries child WHERE child.event_id=c.id AND child.owner_id=c.owner_id AND child.run_id=? AND child.entry_id=?)
      AND NOT EXISTS(SELECT 1 FROM studio_agent_run_entries ended WHERE ended.event_id=c.id AND ended.owner_id=c.owner_id AND ended.run_id=?
        AND (ended.entry->>'kind'='run_finished' OR (ended.entry->>'kind'='child_finished' AND ended.entry->>'agentId'=?)))
      AND NOT EXISTS(SELECT 1 FROM studio_agent_run_entries step WHERE step.event_id=c.id AND step.owner_id=c.owner_id AND step.entry_id=?)
      ON CONFLICT(event_id,entry_id) DO NOTHING RETURNING entry_id`)
      .bind(
        value.runId,
        value.id,
        JSON.stringify(value),
        value.eventId,
        ownerId,
        value.runId,
        value.agentId + ':start',
        value.runId,
        value.agentId,
        value.id,
      ),
  ]);
  if (!result[1]?.results.length)
    throw new ApiError(
      'This subagent step already ran or its conversation stopped.',
      409,
    );
}
export async function assertStudioAgentChildOpen(
  eventId: string,
  runId: string,
  agentId: string,
) {
  const closed = await database()
    .prepare(`SELECT entry_id FROM studio_agent_run_entries WHERE event_id=? AND owner_id=? AND run_id=?
    AND (entry->>'kind'='run_finished' OR (entry->>'kind'='child_finished' AND entry->>'agentId'=?)) LIMIT 1`)
    .bind(eventId, requestUser().id, runId, agentId)
    .first();
  if (closed) throw new ApiError('This subagent conversation stopped.', 409);
}
const cursorSchema = z.tuple([
  z.literal(1),
  z.uuid(),
  z.string().regex(/^[1-9][0-9]{0,18}$/),
]);
function cursor(eventId: string, before: string | null) {
  if (!before) return null;
  try {
    const value = cursorSchema.parse(
      JSON.parse(atob(before.replaceAll('-', '+').replaceAll('_', '/'))),
    );
    if (
      value[1] !== eventId ||
      BigInt(value[2]) > BigInt('9223372036854775807')
    )
      throw new Error();
    return value[2];
  } catch {
    throw new ApiError('Invalid assistant history cursor.', 400);
  }
}
export async function readStudioAgentJournal(
  eventId: string,
  before: string | null = null,
): Promise<StudioAgentJournalPage> {
  const ownerId = requestUser().id;
  const position = cursor(eventId, before);
  const scope = await database()
    .prepare('SELECT id FROM campaigns WHERE id=? AND owner_id=?')
    .bind(eventId, ownerId)
    .first();
  if (!scope) throw new ApiError('Event not found.', 404);
  const roots = await database()
    .prepare(`SELECT run_id,position::text FROM studio_agent_run_entries
    WHERE event_id=? AND owner_id=? AND entry->>'kind'='run_started' AND (?::bigint IS NULL OR position<?::bigint)
    ORDER BY position DESC LIMIT 21`)
    .bind(eventId, ownerId, position, position)
    .all<{ run_id: string; position: string }>();
  const selected = roots.results.slice(0, 20);
  const entries = selected.length
    ? await database()
        .prepare(`SELECT entry FROM studio_agent_run_entries
    WHERE event_id=? AND owner_id=? AND run_id=ANY(?::text[]) ORDER BY position ASC`)
        .bind(
          eventId,
          ownerId,
          selected.map((root) => root.run_id),
        )
        .all<{ entry: unknown }>()
    : { results: [] };
  const journal = entries.results.map((row) =>
    studioAgentJournalEntrySchema.parse(row.entry),
  );
  return {
    eventId,
    entries: [...journal, ...(await finishedPosterJobs(journal, eventId, ownerId))],
    nextCursor:
      roots.results.length > 20
        ? btoa(JSON.stringify([1, eventId, selected.at(-1)!.position]))
            .replaceAll('+', '-')
            .replaceAll('/', '_')
            .replace(/=+$/, '')
        : null,
  };
}
/**
 * A poster tool returns `accepted` when its job is saved; the image arrives later. The journal
 * stays append-only, so the row's finished state is read from the owner's own generation job
 * (its request ID is the tool's operation ID) and appended after the accepted entry.
 */
async function finishedPosterJobs(
  journal: StudioAgentJournalEntry[],
  eventId: string,
  ownerId: string,
): Promise<StudioAgentJournalEntry[]> {
  const accepted = journal.filter(
    (entry) =>
      entry.kind === 'tool' &&
      entry.activity.status === 'accepted' &&
      entry.activity.tool.includes('poster'),
  );
  if (!accepted.length) return [];
  const jobs = await database()
    .prepare(`SELECT request_id,status,finished_at FROM generation_jobs
    WHERE owner_id=? AND design_id=? AND request_id=ANY(?::text[]) AND status IN ('succeeded','failed')`)
    .bind(
      ownerId,
      eventId,
      accepted.map((entry) => entry.kind === 'tool' && entry.activity.id),
    )
    .all<{ request_id: string; status: 'succeeded' | 'failed'; finished_at: string | Date | null }>();
  return accepted.flatMap((entry) => {
    const job = jobs.results.find((row) => entry.kind === 'tool' && row.request_id === entry.activity.id);
    if (!job || entry.kind !== 'tool') return [];
    const at = job.finished_at ? new Date(job.finished_at).toISOString() : entry.at;
    return [
      {
        ...entry,
        id: entry.activity.id + ':settled',
        at,
        activity: {
          ...entry.activity,
          status: job.status === 'succeeded' ? 'completed' : 'failed',
          endedAt: at,
          summary:
            job.status === 'succeeded'
              ? 'Your poster is ready.'
              : 'The poster was not made. Ask again in Chat to try once more.',
        },
      },
    ];
  });
}

export async function stopStudioAgentRun(
  eventId: string,
  runId: string,
  agentId?: string,
) {
  const kind = agentId ? 'child_started' : 'run_started';
  const row = await database()
    .prepare(`SELECT entry FROM studio_agent_run_entries WHERE event_id=? AND owner_id=? AND run_id=?
    AND entry->>'kind'=? AND (?::text IS NULL OR entry->>'agentId'=?::text) LIMIT 1`)
    .bind(
      eventId,
      requestUser().id,
      runId,
      kind,
      agentId ?? null,
      agentId ?? null,
    )
    .first<{ entry: unknown }>();
  if (!row) throw new ApiError('Assistant run not found.', 404);
  const terminal = await database()
    .prepare(`SELECT entry_id FROM studio_agent_run_entries WHERE event_id=? AND owner_id=? AND run_id=?
    AND entry->>'kind'=? AND (?::text IS NULL OR entry->>'agentId'=?::text) LIMIT 1`)
    .bind(
      eventId,
      requestUser().id,
      runId,
      agentId ? 'child_finished' : 'run_finished',
      agentId ?? null,
      agentId ?? null,
    )
    .first();
  if (terminal) return;
  const at = new Date().toISOString();
  await appendStudioAgentJournal(
    agentId
      ? {
          kind: 'child_finished',
          id: agentId + ':stopped',
          eventId,
          runId,
          agentId,
          status: 'stopped',
          at,
        }
      : {
          kind: 'run_finished',
          id: runId + ':stopped',
          eventId,
          runId,
          status: 'stopped',
          at,
        },
  );
}
