import { ApiError, database } from './server';
import { requestUser } from './request-user';
import type { Campaign } from './document';
import {
  organizationDefaultsInputSchema,
  revisionInputSchema,
  savedPinInputSchema,
  savedPinUpdateSchema,
  teamInputSchema,
  teamUpdateSchema,
  type OrganizationDefaults,
  type SavedPin,
  type Team,
} from './event-workspace';

const owner = () => requestUser().id;
const timestamp = () => new Date().toISOString();
const conflict = () =>
  new ApiError('This item changed or was deleted. Refresh and try again.', 409);
type Row = Record<string, unknown>;
export function teamFromRow(row: Row): Team {
  return {
    id: String(row.id),
    organizationId: String(row.organization_id),
    name: String(row.name),
    revision: Number(row.revision),
    updatedAt: String(row.updated_at),
  };
}
function pinFromRow(row: Row): SavedPin {
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    organizationId: String(row.organization_id),
    teamId: typeof row.team_id === 'string' ? row.team_id : null,
    label: String(row.label),
    address: row.address as SavedPin['address'],
    lat: Number(row.lat),
    lng: Number(row.lng),
    revision: Number(row.revision),
    updatedAt: String(row.updated_at),
  };
}

async function requireOrganization(organizationId: string, active = false) {
  const row = await database()
    .prepare(
      'SELECT id,archived FROM campaign_groups WHERE id=? AND owner_id=?',
    )
    .bind(organizationId, owner())
    .first<{ id: string; archived: number }>();
  if (!row) throw new ApiError('Organization not found.', 404);
  if (active && row.archived)
    throw new ApiError('Choose an active organization.', 400);
}
async function requireTeam(
  organizationId: string,
  teamId: string | null | undefined,
) {
  if (!teamId) return;
  if (
    !(await database()
      .prepare(
        'SELECT id FROM event_teams WHERE id=? AND organization_id=? AND owner_id=?',
      )
      .bind(teamId, organizationId, owner())
      .first())
  )
    throw new ApiError('Team not found in this organization.', 404);
}

/** The same owner/provider resolver used by publishing, only on explicit writes. */
export async function validateConnectedAccountIds(ids: string[]) {
  if (!ids.length) return;
  const { listSocialAccounts } = await import('./social');
  const available = new Set(
    (await listSocialAccounts(false)).accounts.map((account) => account.id),
  );
  if (ids.some((id) => !available.has(id)))
    throw new ApiError(
      'A connected account was not found in your workspace. Refresh accounts and try again.',
      404,
    );
}

export async function validateEventWorkspaceReferences(
  event: Campaign,
  previous?: Campaign,
) {
  if (!event.campaignId)
    throw new ApiError(
      'Choose an active organization before saving this event.',
    );
  await requireOrganization(event.campaignId, true);
  await requireTeam(event.campaignId, event.teamId);
  if (
    event.organizationOverrides?.connectedAccountIds &&
    JSON.stringify(event.organizationOverrides.connectedAccountIds) !==
      JSON.stringify(previous?.organizationOverrides?.connectedAccountIds)
  )
    await validateConnectedAccountIds(
      event.organizationOverrides.connectedAccountIds,
    );
}

/** Preserve additive metadata when an older client saves the same event. */
export function preserveEventWorkspaceFields(
  input: Campaign,
  stored: Campaign,
): Campaign {
  const result = { ...input };
  for (const key of [
    'teamId',
    'lifecycle',
    'carouselGroups',
    'organizationOverrides',
  ] as const) {
    if (input[key] === undefined && stored[key] !== undefined)
      Object.assign(result, { [key]: stored[key] });
  }
  return result;
}

export async function listTeams(organizationId: string): Promise<Team[]> {
  await requireOrganization(organizationId);
  return (
    await database()
      .prepare(
        'SELECT * FROM event_teams WHERE organization_id=? AND owner_id=? ORDER BY name,id',
      )
      .bind(organizationId, owner())
      .all()
  ).results.map(teamFromRow);
}
export async function getTeam(id: string): Promise<Team> {
  const row = await database()
    .prepare('SELECT * FROM event_teams WHERE id=? AND owner_id=?')
    .bind(id, owner())
    .first();
  if (!row) throw new ApiError('Team not found.', 404);
  return teamFromRow(row);
}
export async function createTeam(value: unknown): Promise<Team> {
  const input = teamInputSchema.parse(value);
  await requireOrganization(input.organizationId, true);
  const row = await database()
    .prepare(`INSERT INTO event_teams(id,owner_id,organization_id,name,updated_at)
    SELECT ?,owner_id,id,?,? FROM campaign_groups WHERE id=? AND owner_id=? AND archived=0 RETURNING *`)
    .bind(
      crypto.randomUUID(),
      input.name,
      timestamp(),
      input.organizationId,
      owner(),
    )
    .first();
  if (!row) throw conflict();
  return teamFromRow(row);
}
export async function updateTeam(id: string, value: unknown): Promise<Team> {
  const input = teamUpdateSchema.parse(value);
  const row = await database()
    .prepare(`UPDATE event_teams SET name=?,revision=revision+1,updated_at=?
    WHERE id=? AND owner_id=? AND revision=? RETURNING *`)
    .bind(input.name, timestamp(), id, owner(), input.revision)
    .first();
  if (!row) throw conflict();
  return teamFromRow(row);
}
export async function deleteTeam(id: string, value: unknown) {
  const { revision } = revisionInputSchema.parse(value);
  const db = database();
  try {
    const result = await db.batch([
      db
        .prepare(
          'SELECT id FROM event_teams WHERE id=? AND owner_id=? AND revision=? FOR UPDATE',
        )
        .bind(id, owner(), revision),
      db
        .prepare(`DELETE FROM event_teams WHERE id=? AND owner_id=? AND revision=?
        AND NOT EXISTS(SELECT 1 FROM campaigns WHERE team_id=? AND owner_id=?)
        AND NOT EXISTS(SELECT 1 FROM saved_pins WHERE team_id=? AND owner_id=?) RETURNING id`)
        .bind(id, owner(), revision, id, owner(), id, owner()),
    ]);
    if (!result[1].results.length) {
      if (result[0].results.length)
        throw new ApiError(
          'Move this team’s events and saved pins before deleting it.',
          409,
        );
      throw conflict();
    }
  } catch (error) {
    if (
      error &&
      typeof error === 'object' &&
      'code' in error &&
      error.code === '23503'
    )
      throw new ApiError(
        'Move this team’s events and saved pins before deleting it.',
        409,
      );
    throw error;
  }
  return { deleted: id };
}

export async function listSavedPins(
  organizationId: string,
  teamId?: string | null,
): Promise<SavedPin[]> {
  await requireOrganization(organizationId);
  await requireTeam(organizationId, teamId);
  const filter =
    teamId === undefined
      ? ''
      : teamId === null
        ? ' AND team_id IS NULL'
        : ' AND team_id=?';
  return (
    await database()
      .prepare(
        `SELECT * FROM saved_pins WHERE organization_id=? AND owner_id=?${filter} ORDER BY updated_at DESC,id`,
      )
      .bind(organizationId, owner(), ...(teamId ? [teamId] : []))
      .all()
  ).results.map(pinFromRow);
}
export async function getSavedPin(id: string): Promise<SavedPin> {
  const row = await database()
    .prepare('SELECT * FROM saved_pins WHERE id=? AND owner_id=?')
    .bind(id, owner())
    .first();
  if (!row) throw new ApiError('Saved pin not found.', 404);
  return pinFromRow(row);
}
export async function createSavedPin(value: unknown): Promise<SavedPin> {
  const input = savedPinInputSchema.parse(value);
  await requireOrganization(input.organizationId, true);
  await requireTeam(input.organizationId, input.teamId);
  const row = await database()
    .prepare(`INSERT INTO saved_pins(id,owner_id,organization_id,team_id,label,address,lat,lng,updated_at)
    SELECT ?,owner_id,id,?,?,?::jsonb,?,?,? FROM campaign_groups WHERE id=? AND owner_id=? AND archived=0 RETURNING *`)
    .bind(
      crypto.randomUUID(),
      input.teamId ?? null,
      input.label,
      JSON.stringify(input.address),
      input.lat,
      input.lng,
      timestamp(),
      input.organizationId,
      owner(),
    )
    .first();
  if (!row) throw conflict();
  return pinFromRow(row);
}
export async function updateSavedPin(
  id: string,
  value: unknown,
): Promise<SavedPin> {
  const input = savedPinUpdateSchema.parse(value);
  await requireOrganization(input.organizationId, true);
  await requireTeam(input.organizationId, input.teamId);
  const row = await database()
    .prepare(`UPDATE saved_pins SET organization_id=?,team_id=?,label=?,address=?::jsonb,lat=?,lng=?,revision=revision+1,updated_at=?
    WHERE id=? AND owner_id=? AND revision=?
    AND EXISTS(SELECT 1 FROM campaign_groups WHERE id=? AND owner_id=? AND archived=0) RETURNING *`)
    .bind(
      input.organizationId,
      input.teamId ?? null,
      input.label,
      JSON.stringify(input.address),
      input.lat,
      input.lng,
      timestamp(),
      id,
      owner(),
      input.revision,
      input.organizationId,
      owner(),
    )
    .first();
  if (!row) throw conflict();
  return pinFromRow(row);
}
export async function deleteSavedPin(id: string, value: unknown) {
  const { revision } = revisionInputSchema.parse(value);
  const result = await database()
    .prepare(
      'DELETE FROM saved_pins WHERE id=? AND owner_id=? AND revision=? RETURNING id',
    )
    .bind(id, owner(), revision)
    .first();
  if (!result) throw conflict();
  return { deleted: id };
}

function defaultsFromRow(row: Row): OrganizationDefaults {
  return {
    organizationId: String(row.organization_id),
    connectedAccountIds: row.connected_account_ids as string[],
    revision: Number(row.revision),
    updatedAt: String(row.updated_at),
  };
}
export async function getOrganizationDefaults(
  organizationId: string,
): Promise<OrganizationDefaults> {
  await requireOrganization(organizationId);
  const row = await database()
    .prepare(
      'SELECT * FROM organization_defaults WHERE organization_id=? AND owner_id=?',
    )
    .bind(organizationId, owner())
    .first();
  return row
    ? defaultsFromRow(row)
    : { organizationId, connectedAccountIds: [], revision: 0, updatedAt: '' };
}
export async function saveOrganizationDefaults(
  value: unknown,
): Promise<OrganizationDefaults> {
  const input = organizationDefaultsInputSchema.parse(value);
  await requireOrganization(input.organizationId, true);
  await validateConnectedAccountIds(input.connectedAccountIds);
  const db = database(),
    updatedAt = timestamp(),
    ids = JSON.stringify(input.connectedAccountIds);
  const row =
    input.revision === 0
      ? await db
          .prepare(`INSERT INTO organization_defaults(organization_id,owner_id,connected_account_ids,updated_at)
      SELECT id,owner_id,?::jsonb,? FROM campaign_groups WHERE id=? AND owner_id=? AND archived=0
      ON CONFLICT(organization_id) DO NOTHING RETURNING *`)
          .bind(ids, updatedAt, input.organizationId, owner())
          .first()
      : await db
          .prepare(`UPDATE organization_defaults SET connected_account_ids=?::jsonb,revision=revision+1,updated_at=?
      WHERE organization_id=? AND owner_id=? AND revision=?
      AND EXISTS(SELECT 1 FROM campaign_groups WHERE id=? AND owner_id=? AND archived=0) RETURNING *`)
          .bind(
            ids,
            updatedAt,
            input.organizationId,
            owner(),
            input.revision,
            input.organizationId,
            owner(),
          )
          .first();
  if (!row) throw conflict();
  return defaultsFromRow(row);
}
