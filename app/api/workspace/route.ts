import { requestUser } from '@/lib/request-user';
import { withAuth } from '@/lib/auth';
import { database, failure } from '@/lib/server';
import { groupFromRow } from '@/lib/workspace';
import { eventIsSettled, type EventLifecycle } from '@/lib/event-workspace';
import { teamFromRow } from '@/lib/event-workspace-store';

async function handleGET() {
  try {
    const db = database();
    const [groups, designs, teams] = await db.batch([
      db
        .prepare(
          'SELECT * FROM campaign_groups WHERE owner_id=? ORDER BY pinned DESC,updated_at DESC',
        )
        .bind(requestUser().id),
      db
        .prepare(`SELECT c.id,c.name,c.group_id AS "campaignId",c.team_id AS "teamId",c.lifecycle,c.updated_at,c.revision,
        (c.summary->>'pinned')::integer AS pinned,
        (c.summary->>'archived')::integer AS archived,
        (c.summary->>'settled')::integer AS settled,
        (c.summary->>'draft')::integer AS draft,
        c.summary->>'preview' AS preview,
        c.summary->>'thumbnail' AS thumbnail,
        c.summary->>'background' AS background,
        COALESCE(NULLIF(c.payload->'eventLocation'->'address'->>'label',''),c.payload->'event'->>'venue') AS venue,
        c.payload->'event'->>'date' AS date,c.payload->'event'->>'time' AS time,
        r.state AS "registrationState",r.registered AS going,r.capacity,
        COALESCE(g.checked_in,0)::integer AS "checkedIn"
        FROM campaigns c
        LEFT JOIN event_registrations r ON r.event_id=c.id AND r.owner_id=c.owner_id
        LEFT JOIN (SELECT event_id,SUM(party_size) AS checked_in FROM event_guests
          WHERE owner_id=? AND status='going' AND checked_in_at IS NOT NULL GROUP BY event_id) g ON g.event_id=c.id
        WHERE c.owner_id=? ORDER BY c.updated_at DESC,c.id DESC`)
        .bind(requestUser().id, requestUser().id),
      db
        .prepare('SELECT * FROM event_teams WHERE owner_id=? ORDER BY name,id')
        .bind(requestUser().id),
    ]);
    const now = Date.now();
    return Response.json(
      {
        campaigns: groups.results.map(groupFromRow),
        designs: designs.results.map(({ registrationState, going, capacity, checkedIn, venue, ...row }) => ({
          ...row,
          venue: typeof venue === 'string' && venue.trim() ? venue.trim() : null,
          registration: registrationState
            ? {
                state: registrationState,
                going: Number(going ?? 0),
                checkedIn: Number(checkedIn ?? 0),
                capacity: capacity === null || capacity === undefined ? null : Number(capacity),
              }
            : null,
          settled: Number(
            eventIsSettled(
              {
                settled: Number(row.settled),
                lifecycle: row.lifecycle as EventLifecycle | null,
              },
              now,
            ),
          ),
          ...(row.lifecycle === null ? { lifecycle: undefined } : {}),
        })),
        teams: teams.results.map(teamFromRow),
      },
      {
        headers: { 'Cache-Control': 'no-store' },
      },
    );
  } catch (error) {
    return failure(error);
  }
}

export const GET = withAuth(handleGET);
