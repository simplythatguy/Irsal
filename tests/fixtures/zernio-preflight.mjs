import { appendFile, readFile, writeFile } from 'node:fs/promises';

// Loaded only into isolated child processes by zernio-preflight.test.mjs.
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(input);
  if (url.origin !== 'https://zernio.com' || init.redirect !== 'error') {
    throw Error('Unexpected request destination.');
  }
  const method = init.method || 'GET';
  await appendFile(
    'requests.jsonl',
    JSON.stringify({ path: url.pathname, method }) + '\n',
  );
  const json = (body, status = 200) => Response.json(body, { status });
  const accountId = 'sandbox-account';
  if (method === 'GET') {
    switch (url.pathname) {
      case '/api/v1/profiles':
        return json({ profiles: [{ _id: 'profile' }] });
      case '/api/v1/accounts':
        return json({ accounts: [] });
      case '/api/v1/phone-numbers':
        return json({ sandbox: { accountId, isSandbox: true } });
      case '/api/v1/whatsapp/sandbox/sessions':
        return json({
          sessions: process.env.FIXTURE_INACTIVE
            ? []
            : [
                {
                  id: 'session',
                  status: 'active',
                  phoneE164: '15555550123',
                  expiresAt: new Date(Date.now() + 86400_000).toISOString(),
                },
              ],
        });
      case '/api/v1/inbox/conversations':
        return json({
          data: [
            {
              id: 'conversation',
              platform: 'whatsapp',
              accountId,
              participantId: '15555550123',
            },
          ],
        });
      case '/api/v1/inbox/conversations/conversation/messages': {
        let outgoing = [];
        try {
          outgoing = JSON.parse(await readFile('outgoing.json', 'utf8'));
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
        }
        return json({
          messages: [
            {
              id: 'incoming',
              direction: 'incoming',
              createdAt: new Date().toISOString(),
              message: 'Verified',
            },
            ...outgoing,
          ],
        });
      }
    }
  }
  if (
    method === 'POST' &&
    url.pathname === '/api/v1/inbox/conversations/conversation/messages'
  ) {
    if (!init.headers['Idempotency-Key'])
      throw Error('Missing idempotency key.');
    if (process.env.FIXTURE_AMBIGUOUS) throw Error('Simulated lost response.');
    const body = JSON.parse(init.body);
    if (body.accountId !== accountId) throw Error('Wrong sandbox account.');
    await writeFile(
      'outgoing.json',
      JSON.stringify([
        {
          id: 'message',
          direction: 'outgoing',
          message: body.message,
          deliveryStatus: 'delivered',
        },
      ]),
    );
    return json({ success: true, data: { messageId: 'message' } });
  }
  throw Error('Unexpected request in isolated fixture.');
};
