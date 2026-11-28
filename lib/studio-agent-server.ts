import { database, ApiError } from './server';
import { requestUser } from './request-user';
import { designFromRow } from './workspace';

/** Resolve ownership in SQL before exposing any event content or minting credentials. */
export async function ownedStudioAgentEvent(
  eventId: string,
  allowArchivedReadRestore = false,
) {
  const row = await database()
    .prepare(
      'SELECT c.payload::text,c.group_id FROM campaigns c JOIN campaign_groups g ON g.id=c.group_id AND g.owner_id=c.owner_id WHERE c.id=? AND c.owner_id=? AND g.archived=0',
    )
    .bind(eventId, requestUser().id)
    .first<{ payload: string; group_id: string | null }>();
  if (!row) throw new ApiError('Active Event not found.', 404);
  const event = designFromRow(row);
  if (event.archived && !allowArchivedReadRestore)
    throw new ApiError('Reopen this Event before using the assistant.', 409);
  return event;
}
