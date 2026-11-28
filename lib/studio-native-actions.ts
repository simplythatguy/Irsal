import type { Campaign } from './document.ts';
import { canvasesFor, renameCanvas } from './canvases.ts';
import {
  carouselGroupSchema,
  eventLifecycleSchema,
} from './event-workspace.ts';
import { updateEvent } from './event-content.ts';
import { publicEventDate } from './event-dates.ts';
import type { StudioCommand } from './studio-tools.ts';

/** Reversible assistant actions use the same saved Event and undo boundary as the UI. */
export function applyStudioEventCommand(
  event: Campaign,
  command: Extract<StudioCommand, { tool: 'update_event' | 'manage_posters' }>,
): Campaign {
  if (command.eventId !== event.id)
    throw new Error('The selected event changed.');
  if (command.tool === 'update_event') {
    const { name, details, endsAt, timeZone, settlement } = command.args;
    if (
      event.lifecycle?.startsAt &&
      details &&
      ((details.date !== undefined && details.date !== event.event.date) ||
        (details.time !== undefined && details.time !== event.event.time))
    )
      throw new Error(
        'Use Event details to change the exact event date or time. The saved schedule controls the public page.',
      );
    let next = details
      ? updateEvent(event, { ...event.event, ...details })
      : event;
    if (name !== undefined) next = { ...next, name: name.trim() };
    if (
      endsAt !== undefined ||
      timeZone !== undefined ||
      settlement !== undefined
    ) {
      const lifecycle = eventLifecycleSchema.parse({
        ...(event.lifecycle ?? {
          settlement: event.settled ? 'settled' : 'auto',
        }),
        ...(settlement !== undefined ? { settlement } : {}),
        ...(endsAt !== undefined ? { endsAt: endsAt ?? undefined } : {}),
        ...(endsAt === null && !event.lifecycle?.startsAt
          ? { timeZone: undefined }
          : timeZone !== undefined
            ? { timeZone }
            : {}),
      });
      next = {
        ...next,
        lifecycle,
        settled: lifecycle.settlement === 'settled',
      };
      if (lifecycle.startsAt && lifecycle.timeZone)
        next = updateEvent(next, {
          ...next.event,
          ...publicEventDate(lifecycle.startsAt, lifecycle.timeZone),
        });
    }
    return next;
  }
  const { action, canvasIds, name, groupId } = command.args;
  const posters = canvasesFor(event);
  if (canvasIds.some((id) => !posters.some((poster) => poster.id === id)))
    throw new Error('One of these posters is no longer in this event.');
  if (action === 'rename') {
    if (canvasIds.length !== 1 || !name?.trim())
      throw new Error('Choose one poster and a name.');
    return renameCanvas(event, canvasIds[0], name);
  }
  if (action === 'ungroup') {
    if (
      !groupId ||
      !event.carouselGroups?.some((group) => group.id === groupId)
    )
      throw new Error('Choose an existing carousel group.');
    return {
      ...event,
      carouselGroups: event.carouselGroups.filter(
        (group) => group.id !== groupId,
      ),
    };
  }
  if (groupId && !event.carouselGroups?.some((group) => group.id === groupId))
    throw new Error('This carousel group is no longer available.');
  if (!groupId && (event.carouselGroups?.length ?? 0) >= 12)
    throw new Error('Keep up to 12 carousel groups in this event.');
  if (
    canvasIds.some(
      (id) =>
        !posters.find((poster) => poster.id === id)?.document.layers.length,
    )
  )
    throw new Error('Finish each poster before adding it to a carousel group.');
  const group = carouselGroupSchema.parse({
    id: groupId ?? command.operationId,
    name,
    canvasIds,
  });
  return {
    ...event,
    carouselGroups: [
      ...(event.carouselGroups ?? []).filter((item) => item.id !== group.id),
      group,
    ],
  };
}
