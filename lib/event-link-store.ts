import { database, ApiError } from './server';
import { requestUser } from './request-user';
import {
  ownedEvent,
  readEventRegistration,
  guestWriteError,
} from './event-operations-store';
import { eventLinkWriteSchema } from './event-links';
export async function saveEventLink(eventId: string, input: unknown) {
  const value = eventLinkWriteSchema.parse(input);
  await ownedEvent(eventId, true);
  try {
    await database()
      .prepare('SELECT irsal_set_event_link(?,?,?,?)')
      .bind(eventId, requestUser().id, value.revision, value.slug)
      .first();
    return await readEventRegistration(eventId);
  } catch (error) {
    if ((error as { code?: string }).code === '23505')
      throw new ApiError(
        'This event link is already in use. Choose another name.',
        409,
      );
    return guestWriteError(error);
  }
}
