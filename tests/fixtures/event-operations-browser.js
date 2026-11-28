/* Local, in-memory planning and guest fixture. Reload removes it. */
(async () => {
  if (
    !['localhost', '127.0.0.1'].includes(location.hostname) ||
    !window.__eventQA
  )
    throw Error('Install local Studio fixtures first.');
  const { emptyEventPlan, eventPlanTemplate } =
    await import('/lib/event-operations.ts');
  // Native fetch requires its Window receiver; a detached call throws Illegal invocation.
  const baseFetch = window.fetch.bind(window);
  const plans = new Map(),
    guests = new Map(),
    registrations = new Map();
  const state = (window.__operationsQA = {
    plans,
    guests,
    registrations,
    failPlan: false,
    calls: [],
  });
  const eventId = '10000000-0000-4000-8000-000000000010';
  const plan = eventPlanTemplate('gathering');
  plan.goal = 'Bring 60 neighbours together for good food and new connections.';
  plan.target = 60;
  plan.tasks.forEach((t, i) => {
    t.done = i < 3;
    t.owner = i % 2 ? 'Taylor' : 'Sam';
    t.due = '2026-10-22';
  });
  plan.agenda = [
    {
      id: crypto.randomUUID(),
      title: 'Doors open & welcome drinks',
      time: '18:00',
      duration: 30,
      owner: 'Taylor',
      notes: 'Welcome guests at the garden entrance.',
      done: false,
    },
    {
      id: crypto.randomUUID(),
      title: 'Dinner at the long table',
      time: '18:30',
      duration: 90,
      owner: 'Sam',
      notes: 'Vegetarian and gluten-free options are marked.',
      done: false,
    },
    {
      id: crypto.randomUUID(),
      title: 'A toast to the neighbourhood',
      time: '20:00',
      duration: 15,
      owner: 'Taylor',
      notes: '',
      done: false,
    },
  ];
  plan.expenses = [
    {
      id: crypto.randomUUID(),
      title: 'Garden Hall',
      estimated: 35000,
      actual: 35000,
      paid: true,
    },
    {
      id: crypto.randomUUID(),
      title: 'Food & drinks',
      estimated: 48000,
      actual: 46500,
      paid: false,
    },
    {
      id: crypto.randomUUID(),
      title: 'Flowers & table settings',
      estimated: 9000,
      actual: null,
      paid: false,
    },
  ];
  plan.reflection =
    'Welcome team arrives at 5:30 PM. Keep the garden entrance clear for guests.';
  plans.set(eventId, {
    eventId,
    revision: 1,
    updatedAt: new Date().toISOString(),
    plan,
  });
  guests.set(
    eventId,
    [
      ['Alex Chen', 'going', 2],
      ['Morgan Patel', 'going', 1],
      ['Jordan Rivera', 'going', 3],
      ['Casey Williams', 'waitlist', 2],
      ['Riley Thompson', 'cancelled', 1],
    ].map(([name, status, partySize], i) => ({
      id: crypto.randomUUID(),
      eventId,
      revision: 1,
      name,
      email: name.toLowerCase().split(' ')[0] + '@example.test',
      partySize,
      status,
      source: 'manual',
      notes: '',
      checkedInAt: i === 0 ? new Date().toISOString() : null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })),
  );
  window.fetch = async (input, init = {}) => {
    const url = new URL(
      typeof input === 'string' ? input : input.url,
      location.origin,
    );
    if (!url.pathname.startsWith('/api/events/')) return baseFetch(input, init);
    const [, , , id, resource, guestId] = url.pathname.split('/');
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(init.body) : {};
    state.calls.push({ path: url.pathname + url.search, method });
    const json = (x, status = 200) => Response.json(x, { status });
    if (resource === 'plan') {
      const current = plans.get(id) ?? {
        eventId: id,
        revision: 0,
        updatedAt: null,
        plan: emptyEventPlan(),
      };
      if (state.failPlan)
        return json({ error: 'Simulated connection interruption.' }, 503);
      if (method === 'PUT') {
        if (body.revision !== current.revision)
          return json({ error: 'Event changed. Refresh and retry.' }, 409);
        plans.set(id, {
          ...current,
          plan: body.plan,
          revision: current.revision + 1,
          updatedAt: new Date().toISOString(),
        });
      }
      return json(plans.get(id) ?? current);
    }
    if (resource === 'registration')
      return json(
        registrations.get(id) ?? {
          eventId: id,
          revision: 0,
          slug: null,
          state: 'draft',
          capacity: null,
          registered: 0,
          snapshot: null,
          designRevision: null,
          updatedAt: null,
        },
      );
    if (resource === 'guests') {
      const rows = guests.get(id) ?? [];
      if (method === 'POST' && guestId === 'import') {
        rows.push(
          ...body.guests.map((g) => ({
            ...g,
            revision: 1,
            eventId: id,
            source: 'import',
            checkedInAt: null,
            createdAt: new Date().toISOString(),
          })),
        );
        guests.set(id, rows);
        return json({ imported: body.guests.length });
      }
      if (method === 'POST') {
        const row = {
          ...body,
          revision: 1,
          eventId: id,
          source: 'manual',
          checkedInAt: null,
          createdAt: new Date().toISOString(),
        };
        rows.push(row);
        guests.set(id, rows);
        return json(row, 201);
      }
      if (method === 'PUT') {
        const i = rows.findIndex((g) => g.id === guestId);
        rows[i] = {
          ...rows[i],
          ...body,
          revision: body.revision + 1,
          checkedInAt: body.checkedIn ? new Date().toISOString() : null,
          ...(body.checkedIn !== undefined
            ? { checkedInCount: body.checkedIn ? rows[i].partySize : 0 }
            : {}),
        };
        return json(rows[i]);
      }
      const count = (s) =>
        rows.filter((g) => g.status === s).reduce((n, g) => n + g.partySize, 0);
      const search = url.searchParams.get('search')?.toLowerCase() ?? '',
        status = url.searchParams.get('status') ?? 'all';
      return json({
        guests: rows.filter(
          (g) =>
            (!search || (g.name + g.email).toLowerCase().includes(search)) &&
            (status === 'all' ||
              (status === 'checked-in'
                ? !!g.checkedInAt || (g.checkedInCount ?? 0) > 0
                : status === 'not-checked-in'
                  ? g.status === 'going' && !g.checkedInAt && (g.checkedInCount ?? 0) < g.partySize
                  : g.status === status)),
        ),
        summary: {
          total: rows.length,
          going: count('going'),
          waitlist: count('waitlist'),
          cancelled: count('cancelled'),
          checkedIn: rows.reduce(
            (n, g) => n + (g.checkedInAt ? g.partySize : (g.checkedInCount ?? 0)),
            0,
          ),
        },
        limit: 200,
        truncated: false,
        nextCursor: null,
      });
    }
    return json({ error: 'Unknown fixture endpoint' }, 404);
  };
})().catch((error) => {
  throw error;
});
