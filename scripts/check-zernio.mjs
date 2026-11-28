import { createHash, randomUUID } from 'node:crypto';
import { readFile, mkdir, writeFile, rename } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';

// Read-only by default. The explicit smoke flag sends ONE message to the
// caller's activated WhatsApp sandbox phone. Never uses a live account.
const smoke = process.argv.includes('--sandbox-smoke');
const unknown = process.argv
  .slice(2)
  .filter((arg) => arg !== '--sandbox-smoke');
if (unknown.length)
  throw Error('Usage: node scripts/check-zernio.mjs [--sandbox-smoke]');
let local = {};
try {
  local = parseEnv(await readFile('.env.local', 'utf8'));
} catch (error) {
  if (error.code !== 'ENOENT') throw Error('Could not read .env.local.');
}
const key = (process.env.ZERNIO_API_KEY || local.ZERNIO_API_KEY || '').trim();
if (!key) throw Error('Set ZERNIO_API_KEY in .env.local or the environment.');

const object = (value) =>
  value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const records = (value) => (Array.isArray(value) ? value.map(object) : []);

async function request(path, init = {}) {
  let response;
  try {
    response = await fetch(`https://zernio.com/api/v1/${path}`, {
      ...init,
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        ...init.headers,
      },
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    // No automatic retry: inbox failures can be ambiguous even with a key.
    throw Error(
      'Zernio request did not return a response. No automatic retry was made.',
    );
  }
  const parsed = await response.json().catch(() => null);
  const body = object(parsed);
  if (!response.ok) {
    const code =
      typeof body.code === 'string' && /^[\w.-]{1,80}$/.test(body.code)
        ? body.code
        : 'provider_error';
    throw Error(`Zernio returned HTTP ${response.status} (${code}).`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw Error(
      'Zernio returned an unreadable response. No automatic retry was made.',
    );
  }
  return body;
}

async function main() {
  // Sequential to keep the preflight comfortably below provider burst limits.
  const profiles = records((await request('profiles')).profiles);
  const accounts = records((await request('accounts')).accounts);
  const numbers = await request('phone-numbers');
  const sessions = records(
    (await request('whatsapp/sandbox/sessions')).sessions,
  );
  const sandbox = object(numbers.sandbox);
  const active = sessions.filter(
    (session) =>
      session.status === 'active' && Date.parse(session.expiresAt) > Date.now(),
  );
  console.log(
    JSON.stringify(
      {
        checkedAt: new Date().toISOString(),
        authenticated: true,
        profileCount: profiles.length,
        connectedAccounts: accounts.map((account) => ({
          platform: account.platform,
          active: account.isActive === true,
        })),
        whatsappSandbox: {
          available:
            sandbox.isSandbox === true && typeof sandbox.accountId === 'string',
          sessions: sessions.map((session) => ({
            status: session.status,
            phoneEnding: String(session.phoneE164 || '').slice(-4),
            expiresAt: session.expiresAt,
          })),
          ready: active.length === 1,
        },
        mode: smoke ? 'sandbox-smoke' : 'read-only',
      },
      null,
      2,
    ),
  );
  if (!smoke) return;
  if (
    sandbox.isSandbox !== true ||
    typeof sandbox.accountId !== 'string' ||
    active.length !== 1
  ) {
    throw Error(
      'Activate exactly one WhatsApp sandbox phone before running the smoke test. Nothing was sent.',
    );
  }
  const accountId = sandbox.accountId;
  const conversations = records(
    (
      await request(
        `inbox/conversations?${new URLSearchParams({
          // The shared sandbox is not a normal connected account: the live
          // accountId filter returns an empty list for it. Match BOTH sender
          // and activated recipient below before reading or sending anything.
          platform: 'whatsapp',
          limit: '100',
        })}`,
      )
    ).data,
  );
  const conversation = conversations.find(
    (row) =>
      row.platform === 'whatsapp' &&
      row.accountId === accountId &&
      String(row.participantId).replace(/\D/g, '') ===
        String(active[0].phoneE164).replace(/\D/g, ''),
  );
  if (!conversation || typeof conversation.id !== 'string') {
    throw Error(
      'No matching sandbox conversation yet. Reply to the activation message first. Nothing was sent.',
    );
  }
  const messagePath = `inbox/conversations/${encodeURIComponent(conversation.id)}/messages`;
  const readMessages = async () =>
    records(
      (
        await request(
          `${messagePath}?${new URLSearchParams({
            accountId,
            limit: '100',
            sortOrder: 'desc',
          })}`,
        )
      ).messages,
    );
  const before = await readMessages();
  const incomingReplyObserved = before.some(
    (message) => message.direction === 'incoming',
  );
  if (
    !before.some(
      (message) =>
        message.direction === 'incoming' &&
        Date.now() - Date.parse(message.createdAt) < 23 * 3600_000,
    ) &&
    !(Date.now() - Date.parse(active[0].activatedAt) < 23 * 3600_000)
  ) {
    throw Error(
      'Reply to the sandbox again to open a fresh messaging window. Nothing was sent.',
    );
  }
  const directory = resolve('work/zernio-research');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const ledgerPath = resolve(directory, 'sandbox-smoke-receipt.json');
  const identity = createHash('sha256').update(key).digest('hex');
  let ledger;
  try {
    ledger = JSON.parse(await readFile(ledgerPath, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT')
      throw Error(
        'Existing sandbox receipt could not be read. Nothing was sent.',
      );
  }
  if (
    ledger &&
    (ledger.identity !== identity ||
      ledger.accountId !== accountId ||
      ledger.conversationId !== conversation.id)
  ) {
    throw Error(
      'Existing smoke receipt belongs to a different sandbox session. Nothing was sent.',
    );
  }
  if (!ledger) {
    const requestId = randomUUID();
    const body = {
      accountId,
      message: `Irsal sandbox test ${requestId.slice(0, 8)}: sending and receiving are being checked. You can reply to this message.`,
    };
    ledger = {
      identity,
      accountId,
      conversationId: conversation.id,
      requestId,
      body,
      startedAt: new Date().toISOString(),
      state: 'attempt-recorded',
    };
    // Exclusive creation arbitrates simultaneous invocations before any send.
    await writeFile(ledgerPath, JSON.stringify(ledger, null, 2), {
      flag: 'wx',
      mode: 0o600,
    });
    const result = await request(messagePath, {
      method: 'POST',
      headers: { 'Idempotency-Key': requestId },
      body: JSON.stringify(body),
    });
    const data = object(result.data);
    if (
      result.success !== true ||
      typeof data.messageId !== 'string' ||
      data.partialFailure
    ) {
      throw Error(
        'Sandbox send is unconfirmed. Its attempt is recorded; reruns only reconcile, never resend.',
      );
    }
    ledger = { ...ledger, state: 'accepted', messageId: data.messageId };
    const temporary = `${ledgerPath}.${randomUUID()}.tmp`;
    await writeFile(temporary, JSON.stringify(ledger, null, 2), {
      mode: 0o600,
    });
    await rename(temporary, ledgerPath);
  }
  const messages = await readMessages();
  const matches = messages.filter(
    (message) =>
      message.direction === 'outgoing' &&
      (message.id === ledger.messageId ||
        message.message === ledger.body.message),
  );
  console.log(
    JSON.stringify(
      {
        sandboxSmoke: {
          incomingReplyObserved,
          recordedAttempt: true,
          matchingOutgoingMessages: matches.length,
          accepted: ledger.state === 'accepted',
          deliveryStatus: matches[0]?.deliveryStatus ?? 'unconfirmed',
          delivered: matches.some((message) =>
            ['delivered', 'read'].includes(message.deliveryStatus),
          ),
          duplicateObserved: matches.length > 1,
          rerunBehavior:
            'read existing receipt and reconcile only; never send again',
        },
      },
      null,
      2,
    ),
  );
  if (
    matches.length !== 1 ||
    !matches.some((message) =>
      ['delivered', 'read'].includes(message.deliveryStatus),
    )
  ) {
    process.exitCode = 2;
  }
}

await main().catch((error) => {
  // Never print provider bodies, headers, request URLs, or credentials.
  console.error(
    error.message?.replaceAll(key, '[redacted]') || 'Zernio preflight failed.',
  );
  process.exitCode = 1;
});
