import { z } from 'zod';
import {
  studioAgentJournalEntrySchema,
  type StudioAgentJournalPage,
} from './studio-agent-runs.ts';
const pageSchema = z
  .object({
    eventId: z.uuid(),
    entries: z.array(studioAgentJournalEntrySchema),
    nextCursor: z.string().nullable(),
  })
  .strict();
export async function readStudioAgentRuns(
  eventId: string,
  signal?: AbortSignal,
  before?: string,
): Promise<StudioAgentJournalPage> {
  const query = new URLSearchParams({ eventId });
  if (before) query.set('before', before);
  const response = await globalThis.fetch('/api/studio-agent/runs?' + query, { signal });
  const body: unknown = await response.json();
  if (!response.ok)
    throw new Error('Assistant history could not be loaded. Try again.');
  const page = pageSchema.parse(body);
  if (page.eventId !== eventId)
    throw new Error('The Event changed while loading assistant history.');
  return page;
}
