import {
  ticketingSettingsSchema,
  type RegistrationQuestion,
  type TicketingSettings,
} from './event-ticketing';

/** Copy definitions only. IDs and conditions belong to the receiving event;
 * answers, guests, publication, dates and payment connections never transfer. */
export function copyRegistrationQuestions(
  source: TicketingSettings,
  target: TicketingSettings,
  mapping: Record<string, string | null>,
  mode: 'append' | 'replace',
): RegistrationQuestion[] {
  const from = ticketingSettingsSchema.parse(source),
    to = ticketingSettingsSchema.parse(target);
  if (!from.questions.length)
    throw new Error('This event has no registration questions.');
  const ids = new Map(from.questions.map((q) => [q.id, crypto.randomUUID()]));
  const copied = from.questions.map((question) => {
    const destinations = question.ticketIds.map((id) => {
      if (!(id in mapping))
        throw new Error('Choose where each ticket-specific question belongs.');
      const destination = mapping[id];
      if (
        destination !== null &&
        !to.tickets.some((ticket) => ticket.id === destination)
      )
        throw new Error('A selected ticket type is no longer available.');
      return destination;
    });
    return {
      ...structuredClone(question),
      id: ids.get(question.id)!,
      ticketIds: destinations.includes(null)
        ? []
        : [...new Set(destinations as string[])],
      condition: question.condition
        ? {
            ...question.condition,
            questionId: ids.get(question.condition.questionId)!,
          }
        : null,
    };
  });
  const questions = mode === 'append' ? [...to.questions, ...copied] : copied;
  if (questions.length > 20) throw new Error('Keep up to 20 registration questions. Replace the existing questions or copy a smaller form.');
  const result = ticketingSettingsSchema.safeParse({ ...to, questions });
  if (!result.success) throw new Error(result.error.issues[0].message);
  return result.data.questions;
}
