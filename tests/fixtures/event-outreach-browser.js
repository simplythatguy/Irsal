/* Local, in-memory Message and Invite fixture. Reload removes it. Nothing is sent. */
(() => {
  if (!['localhost', '127.0.0.1'].includes(location.hostname))
    throw Error('Outreach fixtures only run locally.');
  const baseFetch = window.fetch.bind(window);
  const eventId = '10000000-0000-4000-8000-000000000010';
  const first = ['Amara', 'Ben', 'Chloe', 'Dev', 'Elena', 'Farid', 'Grace', 'Hiro', 'Isla', 'Jonah', 'Kemi', 'Leo', 'Maya', 'Noor'];
  const person = (group, index) => {
    const name = first[index % first.length] + ' ' + group.slice(0, 1).toUpperCase() + (index + 1);
    return { id: crypto.randomUUID(), revision: 1, name, email: name.toLowerCase().replace(/\s+/g, '.') + '@example.test' };
  };
  const roster = (group, count) => Array.from({ length: count }, (_, index) => person(group, index));
  const groups = {
    going: [...roster('going', 42), { id: crypto.randomUUID(), revision: 1, name: 'Walk-in guest', email: '' }],
    checked_in: roster('checked', 12),
    not_checked_in: roster('waiting', 30),
    waitlist: roster('list', 3),
    invited: [],
  };
  const today = (hours, minutes) => {
    const date = new Date();
    date.setHours(hours, minutes, 0, 0);
    return date.toISOString();
  };
  const state = (window.__outreachQA = {
    configured: true,
    conflictOnConfirm: false,
    batches: new Map(),
    requests: new Map(),
    reads: 0,
    invited: [
      { id: crypto.randomUUID(), email: 'priya.shah@example.test', name: 'Priya Shah', status: 'pending', invitedAt: today(0, 16), respondedAt: null, delivery: 'delivered' },
    ],
    candidates: [
      { email: 'priya.shah@example.test', name: 'Priya Shah', source: 'past_guest' },
      { email: 'marco.ruiz@example.test', name: 'Marco Ruiz', source: 'past_guest' },
      { email: 'lena.fischer@example.test', name: 'Lena Fischer', source: 'past_guest' },
      { email: 'tomas.berg@example.test', name: 'Tomas Berg', source: 'contact' },
      { email: 'aisha.bello@example.test', name: 'Aisha Bello', source: 'contact' },
    ],
  });
  const json = (body, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const configuration = () => ({ provider: 'fixture', configured: state.configured, sending: state.configured ? 'enabled' : 'disabled', deliveryVerified: false });
  const counts = (recipients, delivered = 0) => ({ recipients: recipients.length, waiting: 0, sent: 0, delivered, failed: 0, unknown: 0, cancelled: 0 });
  const summary = (batch) => {
    const { recipients, excluded, preview, ...rest } = batch;
    void recipients; void excluded; void preview;
    return rest;
  };
  const recipient = (row, type) => ({
    id: crypto.randomUUID(), type, recipientId: row.id ?? crypto.randomUUID(), recipientRevision: 1,
    name: row.name ?? '', email: row.email, state: 'review', attention: '', acceptedAt: null, deliveredAt: null,
  });
  const newBatch = (kind, body, recipients, excluded) => {
    const now = new Date().toISOString();
    return {
      id: crypto.randomUUID(), kind, revision: 1, state: 'review', audience: body.audience ?? null,
      subject: kind === 'message' ? 'A message about your event' : 'You are invited',
      message: body.message ?? '', preview: body.message ?? 'You are invited to the event.',
      pageRevision: 1, recipientCount: recipients.length, counts: counts(recipients),
      sendAt: now, createdAt: now, expiresAt: new Date(Date.now() + 900000).toISOString(),
      confirmedAt: null, cancelledAt: null, recipients, excluded,
    };
  };
  const read = (batch) => {
    if (batch.state === 'confirmed') {
      batch.counts = { ...batch.counts, delivered: Math.max(0, batch.recipientCount - 1), sent: batch.recipientCount };
      batch.recipients = batch.recipients.map((row, index) =>
        index < batch.recipientCount - 1 ? { ...row, state: 'delivered', deliveredAt: new Date().toISOString() } : row);
    }
    return batch;
  };
  const decide = (batch, body, kind) => {
    if (!batch || batch.kind !== kind) return json({ error: 'Not found.' }, 404);
    if (!state.configured) return json({ error: 'Email sending is not set up.' }, 503);
    if (body.revision !== batch.revision) return json({ error: 'This review changed.' }, 409);
    return null;
  };
  window.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url, location.origin);
    const match = url.pathname.match(/^\/api\/events\/([^/]+)\/(messages|invitations)(?:\/([^/]+))?(?:\/(confirm|cancel))?$/);
    if (!match || decodeURIComponent(match[1]) !== eventId) return baseFetch(input, init);
    const [, , resource, part, action] = match;
    const method = (init.method ?? 'GET').toUpperCase();
    const body = init.body ? JSON.parse(init.body) : {};
    const kind = resource === 'messages' ? 'message' : 'invitation';
    const items = () => [...state.batches.values()].filter((batch) => batch.kind === kind).map((batch) => summary(read(batch))).reverse();
    if (method === 'GET' && !part) {
      if (kind === 'message')
        return json({
          configuration: configuration(),
          audiences: Object.fromEntries(Object.entries(groups).map(([key, rows]) => [key, { guests: rows.length, reachable: rows.filter((row) => row.email).length }])),
          items: items(),
        });
      return json({ configuration: configuration(), invited: state.invited, candidates: state.candidates, items: items() });
    }
    if (method === 'GET' && part) {
      state.reads++;
      const batch = state.batches.get(part);
      return batch ? json(read(batch)) : json({ error: 'Not found.' }, 404);
    }
    if (method === 'POST' && part === 'review') {
      if (!state.configured) return json({ error: 'Email sending is not set up.' }, 503);
      const replay = state.requests.get(body.requestId);
      if (replay) return json(replay);
      let batch;
      if (kind === 'message') {
        const rows = groups[body.audience] ?? [];
        batch = newBatch(kind, body,
          rows.filter((row) => row.email).map((row) => recipient(row, 'guest')),
          rows.filter((row) => !row.email).map((row) => ({ type: 'guest', id: row.id, name: row.name, email: '', reason: 'no_email' })));
      } else {
        const invited = new Set(state.invited.map((row) => row.email));
        batch = newBatch(kind, body,
          body.people.filter((row) => !invited.has(row.email)).map((row) => recipient(row, 'invitation')),
          body.people.filter((row) => invited.has(row.email)).map((row) => ({ type: 'person', id: null, name: row.name ?? '', email: row.email, reason: 'already_invited' })));
      }
      state.batches.set(batch.id, batch);
      state.requests.set(body.requestId, batch);
      return json(batch);
    }
    if (method === 'POST' && action) {
      const batch = state.batches.get(part);
      const refused = decide(batch, body, kind);
      if (refused) return refused;
      if (action === 'cancel') {
        Object.assign(batch, { state: 'cancelled', revision: batch.revision + 1, cancelledAt: new Date().toISOString() });
        return json(batch);
      }
      if (state.conflictOnConfirm) {
        state.conflictOnConfirm = false;
        return json({ error: 'The guest list changed. Review the message again.' }, 409);
      }
      const now = new Date().toISOString();
      Object.assign(batch, {
        state: 'confirmed', revision: batch.revision + 1, confirmedAt: now,
        recipients: batch.recipients.map((row) => ({ ...row, state: 'accepted', acceptedAt: now })),
        counts: { ...batch.counts, sent: batch.recipientCount },
      });
      if (kind === 'invitation')
        state.invited.push(...batch.recipients.map((row) => ({ id: row.recipientId, email: row.email, name: row.name, status: 'pending', invitedAt: now, respondedAt: null, delivery: 'accepted' })));
      return json(batch);
    }
    return json({ error: 'Unsupported outreach fixture call.' }, 400);
  };
})();
