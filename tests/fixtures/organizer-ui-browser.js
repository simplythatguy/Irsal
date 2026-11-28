/* Isolated organizer browser data. Install after the Studio/operations fixtures. */
(async () => {
  if (!['localhost', '127.0.0.1'].includes(location.hostname) || !window.__operationsQA)
    throw Error('Install the local Studio and operations fixtures first.');
  const { emptyTicketing } = await import('/lib/event-ticketing.ts');
  const { eventPageDetails } = await import('/lib/event-operations.ts');
  const { eventSchedule } = await import('/lib/event-schedule.ts');
  const { publicEventDate } = await import('/lib/event-dates.ts');
  const fallback = window.fetch.bind(window);
  const eventId = '10000000-0000-4000-8000-000000000010';
  const id = (n) => '20000000-0000-4000-8000-' + String(n).padStart(12, '0');
  const stamp = '2026-10-12T12:00:00.000Z';
  const json = (body, status = 200) => Response.json(body, { status });
  const state = window.__organizerQA = {
    calls: [], ticketing: new Map(), discounts: new Map(), reports: new Map(), delayQueries: new Set(),
    pendingSearches: new Map(), delayAdmission: false, releaseAdmission: null,
    pageSize: null,
    listedTotal: null,
  };
  const event = window.__eventQA.events.get(eventId);
  event.lifecycle = {
    startsAt: '2036-10-24T18:00:00.000Z', endsAt: '2036-10-24T21:00:00.000Z',
    timeZone: 'America/Edmonton', settlement: 'auto',
  };
  const settings = {
    ...emptyTicketing(), contactEmail: 'host@example.test',
    startsAt: '2036-10-24T17:00:00.000Z', endsAt: '2036-10-24T21:00:00.000Z',
    timeZone: 'America/Edmonton', closesAt: '2036-10-24T20:00:00.000Z',
    tickets: [{
      id: id(1), name: 'Dinner admission', description: '', price: 2500,
      capacity: 100, minPerOrder: 1, maxPerOrder: 4, opensAt: null, closesAt: null,
      hidden: false, accessCode: '', checkInOpensAt: null, checkInClosesAt: null,
    }],
  };
  state.ticketing.set(eventId, { eventId, revision: 1, settings, counts: {} });
  window.__operationsQA.registrations.set(eventId, {
    eventId, revision: 1, slug: null, state: 'draft', capacity: null,
    registered: 4, snapshot: null, designRevision: null, updatedAt: stamp,
  });
  const people = ['Mina', 'Alex', 'Sam', 'Lee'].map((name, i) => ({
    id: id(10 + i), name, email: '', answers: [],
    checkedInAt: i === 0 ? stamp : null,
  }));
  const party = {
    id: id(20), eventId, revision: 1, name: 'Mina Example', email: 'mina@example.test',
    partySize: 4, status: 'going', source: 'manual', notes: '', checkedInAt: null,
    checkedInCount: 1, createdAt: stamp, updatedAt: stamp, admissions: people,
  };
  window.__operationsQA.guests.set(eventId, [party, {
    ...party, id: id(21), name: 'Jordan Example', email: 'jordan@example.test',
    partySize: 1, checkedInCount: 0, admissions: [],
  }]);
  const plan = window.__operationsQA.plans.get(eventId);
  plan.plan.tasks = [
    { id: id(30), title: 'Book venue', phase: 'prepare', owner: 'Taylor', due: '2026-10-11', notes: '', done: false, status: 'todo' },
    { id: id(31), title: 'Confirm caterer', phase: 'prepare', owner: 'Sam', due: '2026-10-12', notes: '', done: false, status: 'todo' },
  ];
  plan.plan.agenda = [
    { id: id(40), title: 'Evening session', time: '23:00', duration: 90, dayOffset: 0, owner: '', notes: '', done: false },
    { id: id(41), title: 'Wrap up', time: '00:30', duration: 30, dayOffset: 1, owner: '', notes: '', done: false },
  ];
  state.reports.set(eventId, {
    events: [{ id: eventId, label: 'The Long Table', registrations: 3, people: 8, checked_in: 4 }],
    tickets: [{ label: 'Dinner admission', event: 'The Long Table', status: 'going', people: 8, checked_in: 4 }],
    sources: [], daily: [
      { date: '2026-10-12', registrations: 2, people: 5 },
      { date: '2026-10-11', registrations: 1, people: 3 },
    ], timeZone: 'Pacific/Kiritimati', generatedAt: stamp,
  });
  const summarize = (rows) => ({
    // A test can report a longer list than it serves, so the list search appears.
    total: state.listedTotal ?? rows.length,
    going: rows.filter((g) => g.status === 'going').reduce((sum, g) => sum + g.partySize, 0),
    waitlist: rows.filter((g) => g.status === 'waitlist').reduce((sum, g) => sum + g.partySize, 0),
    cancelled: rows.filter((g) => g.status === 'cancelled').reduce((sum, g) => sum + g.partySize, 0),
    checkedIn: rows.reduce((sum, g) => sum + (g.checkedInCount ?? (g.checkedInAt ? g.partySize : 0)), 0),
  });
  window.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url, location.origin);
    if (!url.pathname.startsWith('/api/events/')) return fallback(input, init);
    const [, , , currentId, resource, guestId] = url.pathname.split('/');
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(init.body) : {};
    state.calls.push({ path: url.pathname + url.search, method, body });
    if (resource === 'discounts') {
      const current = state.discounts.get(currentId) ?? { eventId: currentId, revision: 0, settings: { currency: 'cad', offers: [] }, uses: {} };
      if (method === 'PUT') {
        if (body.revision !== current.revision || !body.confirmed) return json({ error: 'Discount settings changed.' }, 409);
        current.settings = body.settings; current.revision++;
        state.discounts.set(currentId, current);
      }
      return json(current);
    }
    if (resource === 'ticketing') {
      const current = state.ticketing.get(currentId) ?? { eventId: currentId, revision: 0, settings: emptyTicketing(), counts: {} };
      if (method === 'PUT') {
        if (body.revision !== current.revision) return json({ error: 'Ticket settings changed.' }, 409);
        current.settings = body.settings;
        current.revision++;
        state.ticketing.set(currentId, current);
      }
      return json(current);
    }
    if (resource === 'registration' && method === 'PUT') {
      const current = window.__operationsQA.registrations.get(currentId);
      const campaign = window.__eventQA.events.get(currentId);
      const tickets = state.ticketing.get(currentId);
      if (body.revision !== current.revision || body.designRevision !== campaign.revision || body.ticketingRevision !== tickets.revision)
        return json({ error: 'The reviewed event changed.' }, 409);
      if (body.state === 'open') {
        const schedule = eventSchedule(campaign, tickets.settings);
        tickets.settings = { ...tickets.settings, ...schedule };
        tickets.revision++;
        current.snapshot = { ...eventPageDetails(campaign), ...schedule, ...publicEventDate(schedule.startsAt, schedule.timeZone), coverAssetId: null };
        current.slug = 'fixture-long-table';
      }
      Object.assign(current, { state: body.state, capacity: body.capacity, designRevision: campaign.revision, revision: current.revision + 1, updatedAt: stamp });
      return json(current);
    }
    if (resource === 'reports') return json(state.reports.get(currentId) ?? { events: [], tickets: [], sources: [], daily: [], generatedAt: stamp });
    if (resource === 'check-in') {
      if (body.checkIn && state.delayAdmission) await new Promise((resolve) => { state.releaseAdmission = resolve; });
      const row = window.__operationsQA.guests.get(currentId).find((g) => g.id === id(20));
      if ((body.checkIn || body.undo) && body.revision !== row.revision) return json({ error: 'Guest changed.' }, 409);
      if (body.checkIn || body.undo) {
        row.checkedInAt = body.undo ? null : stamp;
        row.checkedInCount = body.undo ? 0 : row.partySize;
        row.admissions = row.admissions.map((person) => ({ ...person, checkedInAt: body.undo ? null : stamp }));
        row.revision++;
      }
      return json(row);
    }
    if (resource === 'guests' && method === 'PUT') {
      const rows = window.__operationsQA.guests.get(currentId);
      const row = rows.find((g) => g.id === guestId);
      if (body.revision !== row.revision) return json({ error: 'Guest changed.' }, 409);
      Object.assign(row, body, { revision: row.revision + 1, updatedAt: stamp });
      if (body.checkedIn !== undefined) {
        row.checkedInAt = body.checkedIn ? stamp : null;
        row.checkedInCount = body.checkedIn ? row.partySize : 0;
        row.admissions = row.admissions.map((person) => ({ ...person, checkedInAt: body.checkedIn ? stamp : null }));
      }
      return json(row);
    }
    if (resource === 'guests' && method === 'GET') {
      const rows = window.__operationsQA.guests.get(currentId) ?? [];
      const search = url.searchParams.get('search')?.toLowerCase() ?? '';
      const filter = url.searchParams.get('status') ?? 'all';
      const matches = rows.filter((g) => (!search || (g.name + g.email).toLowerCase().includes(search)) && (filter === 'all' || (filter === 'checked-in' ? g.checkedInCount > 0 : filter === 'not-checked-in' ? g.status === 'going' && g.checkedInCount < g.partySize : g.status === filter)));
      const offset = Number(url.searchParams.get('cursor') ?? '0');
      const limit = state.pageSize ?? 50;
      const result = {
        guests: matches.slice(offset, offset + limit),
        summary: summarize(rows), limit, truncated: false,
        nextCursor: offset + limit < matches.length ? String(offset + limit) : null,
      };
      if (state.delayQueries.has(search)) await new Promise((resolve) => { state.pendingSearches.set(search, resolve); });
      return json(result);
    }
    return fallback(input, init);
  };
  return 'Organizer fixture installed. All writes remain in memory.';
})().catch((error) => { throw error; });
