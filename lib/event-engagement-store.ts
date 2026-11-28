import { z } from 'zod';
import { ApiError, database } from './server';
import { requestUser } from './request-user';
import { ownedEvent, guestWriteError } from './event-operations-store';
import { hashEventValue, publicRegistration } from './event-registration-store';
import {
  engagementDraftSchema,
  engagementHostWriteSchema,
  engagementPublicInputSchema,
  engagementQuestionSchema,
  attendeeHubSchema,
  type EngagementRecord,
  type EngagementCapability,
  type AttendeeHubData,
} from './event-engagement';

function engagementError(error: unknown): never {
  if (
    error &&
    typeof error === 'object' &&
    'code' in error &&
    error.code === '42501'
  )
    throw new ApiError('This attendee hub is unavailable.', 403);
  return guestWriteError(error);
}

const storedConfigSchema = z.object({
  revision: z.coerce.number(),
  published_revision: z.coerce.number(),
  draft: engagementDraftSchema,
  published: engagementDraftSchema.nullable(),
});
const storedQuestionSchema = z.object({
  id: z.string(),
  revision: z.coerce.number(),
  round: z.coerce.number(),
  question: z.string(),
  status: z.enum(['pending', 'approved', 'rejected']),
  public_question: z.string(),
  answer: z.string(),
});
export async function readEventEngagement(
  eventId: string,
  requestedRound?: number,
  requestedPage = 1,
): Promise<EngagementRecord> {
  await ownedEvent(eventId);
  const owner = requestUser().id;
  const raw = await database()
    .prepare(
      'SELECT revision,published_revision,draft,published FROM event_engagement WHERE event_id=? AND owner_id=?',
    )
    .bind(eventId, owner)
    .first();
  const row = raw
    ? storedConfigSchema.parse(raw)
    : {
        revision: 0,
        published_revision: 0,
        draft: engagementDraftSchema.parse({}),
        published: null,
      };
  const selectedRound = requestedRound ?? row.published_revision;
  const [questions, responses, count, publications] = await Promise.all([
    database()
      .prepare(
        "SELECT id,revision,round,question,status,public_question,answer FROM event_engagement_questions WHERE event_id=? AND owner_id=? ORDER BY (status='pending') DESC,created_at DESC,id DESC LIMIT 500",
      )
      .bind(eventId, owner)
      .all(),
    database()
      .prepare(
        'SELECT id,poll_id,answer,round FROM event_engagement_responses WHERE event_id=? AND owner_id=? AND round=? ORDER BY created_at DESC,id DESC LIMIT 100 OFFSET ?',
      )
      .bind(eventId, owner, selectedRound, (requestedPage - 1) * 100)
      .all(),
    database()
      .prepare(
        'SELECT count(*)::integer AS total FROM event_engagement_responses WHERE event_id=? AND owner_id=? AND round=?',
      )
      .bind(eventId, owner, selectedRound)
      .first(),
    database()
      .prepare(
        'SELECT p.round,p.snapshot,p.published_at FROM event_engagement_publications p JOIN event_engagement e ON e.event_id=p.event_id WHERE p.event_id=? AND e.owner_id=? ORDER BY p.round DESC LIMIT 100',
      )
      .bind(eventId, owner)
      .all(),
  ]);
  const total = z.object({ total: z.coerce.number() }).parse(count).total;
  return {
    eventId,
    revision: row.revision,
    publishedRevision: row.published_revision,
    draft: row.draft,
    published: row.published,
    rounds: publications.results.map((rawPublication) => {
      const p = z
        .object({
          round: z.coerce.number(),
          snapshot: engagementDraftSchema,
          published_at: z.union([z.string(), z.date()]),
        })
        .parse(rawPublication);
      return {
        round: p.round,
        snapshot: p.snapshot,
        publishedAt:
          p.published_at instanceof Date
            ? p.published_at.toISOString()
            : p.published_at,
      };
    }),
    selectedRound,
    questions: questions.results.map((rawQuestion) => {
      const q = storedQuestionSchema.parse(rawQuestion);
      return engagementQuestionSchema.parse({
        ...q,
        publicQuestion: q.public_question,
      });
    }),
    responses: responses.results.map((rawResponse) => {
      const r = z
        .object({
          id: z.string(),
          poll_id: z.string(),
          answer: z.string(),
          round: z.coerce.number(),
        })
        .parse(rawResponse);
      return { id: r.id, pollId: r.poll_id, answer: r.answer, round: r.round };
    }),
    responseCount: total,
    responsePage: requestedPage,
    responsePages: Math.max(1, Math.ceil(total / 100)),
  };
}
export async function writeEventEngagement(
  eventId: string,
  input: unknown,
): Promise<EngagementRecord> {
  await ownedEvent(eventId, true);
  const value = engagementHostWriteSchema.parse(input);
  try {
    await database()
      .prepare('SELECT irsal_write_engagement(?,?,?,?,?::jsonb)')
      .bind(
        eventId,
        requestUser().id,
        value.requestId,
        await hashEventValue(JSON.stringify(value)),
        JSON.stringify(value),
      )
      .first();
  } catch (error) {
    return engagementError(error);
  }
  return readEventEngagement(eventId);
}
async function source(slug: string, capability: EngagementCapability) {
  const registration = await publicRegistration(slug);
  return {
    eventId: String(registration.event_id),
    hash: await hashEventValue(capability.manageToken),
  };
}
export async function readAttendeeHub(
  slug: string,
  capability: EngagementCapability,
): Promise<AttendeeHubData> {
  const { eventId, hash } = await source(slug, capability);
  try {
    const row = await database()
      .prepare('SELECT irsal_read_engagement(?,?,?) AS hub')
      .bind(eventId, capability.kind, hash)
      .first();
    return z.object({ hub: attendeeHubSchema }).parse(row).hub;
  } catch (error) {
    return engagementError(error);
  }
}
export async function handleAttendeeHub(slug: string, input: unknown) {
  const value = engagementPublicInputSchema.parse(input);
  if (value.action === 'read')
    return { hub: await readAttendeeHub(slug, value), accepted: null };
  const { eventId, hash } = await source(slug, value);
  let accepted: unknown;
  try {
    const row = await database()
      .prepare('SELECT irsal_engagement_submit(?,?,?,?,?,?::jsonb) AS result')
      .bind(
        eventId,
        value.kind,
        hash,
        value.requestId,
        await hashEventValue(JSON.stringify(value)),
        JSON.stringify(value),
      )
      .first();
    accepted = z
      .object({
        result: z.object({
          id: z.string(),
          round: z.number(),
          action: z.enum(['respond', 'question']),
        }),
      })
      .parse(row).result;
  } catch (error) {
    return engagementError(error);
  }
  return { hub: await readAttendeeHub(slug, value), accepted };
}
