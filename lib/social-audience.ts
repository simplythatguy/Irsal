import { ApiError, database } from './server';
import { requestUser } from './request-user';
import { requireZernioAccount, listZernioAccounts } from './zernio-accounts';
import { zernio, zernioProfile, ZernioError } from './zernio';
import { object, objects, numericMetrics, canonicalJson } from './social-state';
import { sha256 } from './social-media';
import { providerPlatform, type SocialAccount } from './social-contract';
import { executeSocialOperation } from './zernio-operation';
import { inboxTemplates } from './social-inbox';
import {
  audienceCreateSchema,
  audienceActionSchema,
  type AudienceKind,
  type AudienceItem,
  type AudienceList,
  type AudienceDetail,
} from './social-audience-contract';
const text = (v: unknown) => (typeof v === 'string' ? v : '');
const singular: Record<AudienceKind, string> = {
  contacts: 'contact',
  broadcasts: 'broadcast',
  sequences: 'sequence',
  'comment-automations': 'automation',
  workflows: 'workflow',
};
const listKey = (kind: AudienceKind) =>
  kind === 'comment-automations' ? 'automations' : kind;
function item(raw: Record<string, unknown>): AudienceItem {
  return {
    id: text(raw.id),
    name: text(raw.name),
    status:
      text(raw.status) ||
      (raw.isActive === true
        ? 'active'
        : raw.isActive === false
          ? 'paused'
          : ''),
    preview:
      text(raw.messagePreview) ||
      text(raw.dmMessage) ||
      text(object(raw.message).text),
    tags: Array.isArray(raw.tags)
      ? raw.tags.filter((t): t is string => typeof t === 'string')
      : [],
    email: text(raw.email),
    company: text(raw.company),
    notes: text(raw.notes),
    subscribed: raw.isSubscribed === true,
    blocked: raw.isBlocked === true,
    counts: numericMetrics(
      Object.fromEntries(
        Object.entries(raw).filter(([k]) =>
          /Count$|^total|^stepsCount$/.test(k),
        ),
      ),
    ),
    scheduledAt: text(raw.scheduledAt) || null,
    updatedAt: text(raw.updatedAt) || null,
  };
}
async function remember(
  kind: AudienceKind,
  raw: Record<string, unknown>,
  account: SocialAccount,
) {
  const id = text(raw.id);
  if (!id || !/^[-\w]{1,150}$/.test(id)) return false;
  if (kind !== 'contacts' && raw.accountId !== account.profileId) return false;
  const profile = zernioProfile(account.groupId),
    db = database(),
    owner = requestUser().id;
  await db
    .prepare(`INSERT INTO social_resources(kind,provider_id,owner_id,profile_id,account_id)
 VALUES(?,?,?,?,?) ON CONFLICT(kind,provider_id) DO UPDATE SET observed_at=now()
 WHERE social_resources.owner_id=excluded.owner_id AND social_resources.profile_id=excluded.profile_id`)
    .bind(
      kind,
      id,
      owner,
      profile,
      kind === 'contacts' ? null : account.profileId,
    )
    .run();
  return !!(await db
    .prepare(
      'SELECT provider_id FROM social_resources WHERE kind=? AND provider_id=? AND owner_id=? AND profile_id=?',
    )
    .bind(kind, id, owner, profile)
    .first());
}
async function owned(kind: AudienceKind, id: string, account: SocialAccount) {
  const row = await database()
    .prepare(
      'SELECT account_id FROM social_resources WHERE kind=? AND provider_id=? AND owner_id=? AND profile_id=?',
    )
    .bind(kind, id, requestUser().id, zernioProfile(account.groupId))
    .first<{ account_id: string | null }>();
  if (!row || (row.account_id && row.account_id !== account.profileId))
    throw new ApiError(
      'This item is not in your workspace. Refresh the list.',
      404,
    );
  const response = await zernio(`${kind}/${encodeURIComponent(id)}`),
    raw = object(response[singular[kind]]);
  if (
    raw.id !== id ||
    (raw.accountId && raw.accountId !== account.profileId) ||
    (raw.profileId && raw.profileId !== zernioProfile(account.groupId))
  )
    throw new ApiError('This item no longer belongs to this connection.', 409);
  if (kind === 'contacts' && !raw.profileId) {
    // Contact details omit profileId. Reconfirm membership through the scoped
    // listing rather than trusting a mapping after an external profile move.
    let confirmed = false;
    for (let skip = 0; skip < 1000; skip += 200) {
      const page = await zernio(
        `contacts?${new URLSearchParams({ profileId: zernioProfile(account.groupId), search: text(raw.name), limit: '200', skip: String(skip) })}`,
      );
      if (!Array.isArray(page.contacts))
        throw new ZernioError('Contact ownership could not be verified.', 0);
      if (objects(page.contacts).some((c) => c.id === id)) {
        confirmed = true;
        break;
      }
      if (object(page.pagination).hasMore !== true) break;
    }
    if (!confirmed)
      throw new ApiError(
        'This contact could not be verified in your workspace. Refresh the contact list.',
        409,
      );
  }
  return { raw, response };
}
export async function listAudience(
  kind: AudienceKind,
  accountId?: string,
  skip = 0,
  search = '',
): Promise<AudienceList> {
  const accounts = (await listZernioAccounts(false)).accounts.filter((a) =>
    [
      'whatsapp',
      'instagram',
      'facebook',
      'telegram',
      'x',
      'bluesky',
      'reddit',
      'slack',
    ].includes(a.platform),
  );
  const account = accountId
    ? accounts.find((a) => a.id === accountId)
    : accounts[0];
  if (accountId && !account) throw new ApiError('Account not found.', 404);
  if (!account) return { accounts, accountId: null, items: [], nextSkip: null };
  const q = new URLSearchParams({
    profileId: zernioProfile(account.groupId),
    limit: '50',
    skip: String(skip),
  });
  if (kind === 'contacts') {
    if (search) q.set('search', search);
  }
  const result = await zernio(`${kind}?${q}`);
  if (!Array.isArray(result[listKey(kind)]))
    throw new ZernioError('This list could not be read.', 0);
  const items: AudienceItem[] = [];
  for (const raw of objects(result[listKey(kind)]))
    if (await remember(kind, raw, account)) items.push(item(raw));
  return {
    accounts,
    accountId: account.id,
    items,
    nextSkip: object(result.pagination).hasMore === true ? skip + 50 : null,
  };
}
export async function audienceDetail(
  kind: AudienceKind,
  id: string,
  accountId: string,
  skip = 0,
): Promise<AudienceDetail> {
  const account = await requireZernioAccount(accountId),
    { raw } = await owned(kind, id, account);
  const out: AudienceDetail = {
    item: item(raw),
    reviewHash: await sha256(canonicalJson(raw)),
    message: text(object(raw.message).text) || text(raw.dmMessage),
    steps: objects(raw.steps).map((s) => ({
      delayMinutes: Number(s.delayMinutes),
      text: text(object(s.message).text) || text(object(s.template).name),
    })),
    recipients: [],
    logs: [],
    nextSkip: null,
  };
  if (kind === 'broadcasts') {
    const r = await zernio(
      `${kind}/${encodeURIComponent(id)}/recipients?limit=50&skip=${skip}`,
    );
    if (!Array.isArray(r.recipients))
      throw new ZernioError('Recipient receipts could not be read.', 0);
    out.recipients = objects(r.recipients).map((c) => ({
      id: text(c.id),
      name: text(c.contactName) || text(c.name) || text(c.phone),
      status: text(c.status),
      error: text(c.error),
    }));
    out.nextSkip = object(r.pagination).hasMore === true ? skip + 50 : null;
  }
  if (kind === 'sequences') {
    const r = await zernio(
      `${kind}/${encodeURIComponent(id)}/enrollments?limit=50&skip=${skip}`,
    );
    if (!Array.isArray(r.enrollments))
      throw new ZernioError('Enrollment receipts could not be read.', 0);
    out.recipients = objects(r.enrollments).map((c) => ({
      id: text(c.id),
      name: text(c.contactName) || text(c.name),
      status: text(c.status),
      error: text(c.error),
    }));
    out.nextSkip = object(r.pagination).hasMore === true ? skip + 50 : null;
  }
  if (kind === 'comment-automations' || kind === 'workflows') {
    const r = await zernio(
      `${kind}/${encodeURIComponent(id)}/${kind === 'workflows' ? 'executions' : 'logs'}?limit=50&skip=${skip}`,
    );
    if (!Array.isArray(r.logs ?? r.executions))
      throw new ZernioError('Execution history could not be read.', 0);
    out.logs = objects(r.logs ?? r.executions).map((l) => ({
      id: text(l.id),
      status: text(l.status),
      at: text(l.createdAt),
      error: text(l.error),
    }));
    out.nextSkip = object(r.pagination).hasMore === true ? skip + 50 : null;
  }
  return out;
}
async function templateFor(
  account: SocialAccount,
  template: { name: string; language: string } | undefined,
) {
  if (account.platform !== 'whatsapp') return undefined;
  if (!template) throw new ApiError('Choose an approved WhatsApp template.');
  const available = (await inboxTemplates(account.profileId)).templates.find(
    (t) => t.name === template.name && t.language === template.language,
  );
  if (!available) throw new ApiError('This template is no longer approved.');
  if (available.variables.length)
    throw new ApiError(
      'For this automation, choose a template without unfilled variables. Use Inbox to fill a personalised template.',
    );
  return { name: available.name, language: available.language };
}
export async function createAudience(value: unknown) {
  const input = audienceCreateSchema.parse(value),
    account = await requireZernioAccount(input.accountId),
    profileId = zernioProfile(account.groupId),
    kind = input.kind;
  if (kind === 'workflows')
    throw new ApiError(
      'Use keyword replies or sequences to create an event automation. Existing workflows can be monitored and paused here.',
    );
  const body: Record<string, unknown> = {
    profileId,
    accountId: account.profileId,
    platform: providerPlatform(account.platform),
    name: input.name,
  };
  if (kind === 'contacts') {
    if (!input.identifier) {
      delete body.accountId;
      delete body.platform;
    }
    Object.assign(body, {
      email: input.email,
      company: input.company,
      notes: input.notes,
      tags: input.tags ?? [],
      isSubscribed: input.subscribed === true,
      ...(input.identifier ? { platformIdentifier: input.identifier } : {}),
    });
  }
  if (kind === 'broadcasts') {
    body.template = await templateFor(account, input.template);
    if (account.platform !== 'whatsapp') {
      if (!input.message?.trim())
        throw new ApiError('Write the message first.');
      body.message = { text: input.message };
    }
  }
  if (kind === 'sequences') {
    if (!input.steps?.length)
      throw new ApiError('Add at least one reminder step.');
    body.steps = [];
    for (let i = 0; i < input.steps.length; i++) {
      const step = input.steps[i],
        template = await templateFor(account, step.template);
      if (!template && !step.message?.trim())
        throw new ApiError('Write a message for every step.');
      (body.steps as unknown[]).push({
        order: i,
        delayMinutes: step.delayMinutes,
        ...(template ? { template } : { message: { text: step.message } }),
      });
    }
    body.exitOnReply = true;
    body.exitOnUnsubscribe = true;
  }
  if (kind === 'comment-automations') {
    if (!['instagram', 'facebook'].includes(account.platform))
      throw new ApiError('Keyword replies require Instagram or Facebook.');
    if (
      !input.confirmed ||
      !input.keywords?.length ||
      !input.message?.trim() ||
      input.message.length > 1000
    )
      throw new ApiError(
        'Review your keywords and DM reply before enabling this automation.',
      );
    Object.assign(body, {
      trigger: 'comment',
      keywords: input.keywords,
      matchMode: 'word',
      dmMessage: input.message,
      linkTracking: false,
    });
  }
  const result = await executeSocialOperation({
    requestId: input.requestId,
    accountId: account.profileId,
    resourceId: `create:${kind}:${input.requestId}`,
    kind: `${kind}.create`,
    path: kind,
    body,
  });
  if (result.resourceId) {
    const response = await zernio(
      `${kind}/${encodeURIComponent(result.resourceId)}`,
    );
    await remember(kind, object(response[singular[kind]]), account);
  }
  return result;
}
export async function actAudience(value: unknown) {
  const input = audienceActionSchema.parse(value),
    account = await requireZernioAccount(input.accountId),
    { raw } = await owned(input.kind, input.id, account);
  if ((await sha256(canonicalJson(raw))) !== input.reviewHash)
    throw new ApiError(
      'This item changed. Refresh and review it before continuing.',
      409,
    );
  const kind = input.kind,
    action = input.action;
  let path = `${kind}/${encodeURIComponent(input.id)}`,
    method = 'POST',
    body: Record<string, unknown> = {};
  if (action === 'delete') method = 'DELETE';
  else if (action === 'update' && kind === 'contacts') {
    method = 'PATCH';
    body = {
      name: input.changes?.name,
      tags: input.changes?.tags,
      notes: input.changes?.notes,
      isSubscribed: input.changes?.subscribed,
    };
  } else if (
    ['send', 'schedule', 'cancel', 'recipients'].includes(action) &&
    kind === 'broadcasts'
  ) {
    path += '/' + action;
    if (['send', 'schedule'].includes(action) && raw.status !== 'draft')
      throw new ApiError(
        'Only a draft broadcast can be sent or scheduled.',
        409,
      );
    if (action === 'schedule') {
      if (
        !input.scheduledAt ||
        Date.parse(input.scheduledAt) < Date.now() + 60000
      )
        throw new ApiError('Choose a future send time.');
      body = { scheduledAt: input.scheduledAt };
    }
  } else if (
    ['activate', 'pause', 'enroll'].includes(action) &&
    ['sequences', 'workflows'].includes(kind)
  ) {
    if (action === 'enroll' && kind !== 'sequences')
      throw new ApiError('Use the workflow trigger to start a workflow.');
    path += '/' + action;
  } else if (
    ['activate', 'pause'].includes(action) &&
    kind === 'comment-automations'
  ) {
    method = 'PATCH';
    body = { isActive: action === 'activate' };
  } else throw new ApiError('This action is not available.');
  if (['enroll', 'recipients'].includes(action)) {
    if (!input.contactIds?.length)
      throw new ApiError('Choose recipients first.');
    for (const id of new Set(input.contactIds)) {
      const contact = await owned('contacts', id, account);
      if (
        contact.raw.isSubscribed !== true ||
        contact.raw.isBlocked === true ||
        !objects(contact.response.channels).some(
          (c) => c.accountId === account.profileId && c.isSubscribed === true,
        )
      )
        throw new ApiError(
          'A selected contact has opted out or has no subscribed channel on this account.',
        );
    }
    body = { contactIds: [...new Set(input.contactIds)] };
  }
  return executeSocialOperation({
    requestId: input.requestId,
    accountId: account.profileId,
    resourceId: input.id,
    kind: `${kind}.${action}`,
    path,
    method,
    body,
  });
}
