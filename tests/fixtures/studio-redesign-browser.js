/* Run AFTER studio-ui-browser.js and normal WorkOS sign-in, on localhost only.
 * All fixture writes remain in memory. No providers or database writes occur.
 * Reload removes this fixture. Real authentication and free Maps reads remain. */
(async () => {
  if (
    !['localhost', '127.0.0.1'].includes(location.hostname) ||
    !window.__studioQA
  )
    throw Error(
      'Install the base local browser fixture after authentication first.',
    );
  if (window.__eventQA)
    throw Error('Reload before reinstalling Event fixtures.');
  const { blankCampaign } = await import('/lib/document.ts');
  const { studioCommandNeedsConfirmation } =
    await import('/lib/studio-tools.ts');
  const { imageDocument } = await import('/lib/image-design.ts');
  const { eventPosterCanvas, eventPosterThumbnail } =
    await import('/lib/canvases.ts');
  const fallbackFetch = window.fetch.bind(window);
  const stamp = new Date().toISOString();
  const id = (n) => '10000000-0000-4000-8000-' + String(n).padStart(12, '0');
  const json = (value, status = 200) => Response.json(value, { status });
  const clone = (value) => structuredClone(value);
  const groups = [
    {
      id: id(1),
      name: 'Northstar',
      brandBrief: '',
      pinned: false,
      archived: false,
      revision: 1,
      updatedAt: stamp,
    },
    {
      id: id(2),
      name: 'Community Arts & Culture Association',
      brandBrief: '',
      pinned: false,
      archived: false,
      revision: 1,
      updatedAt: stamp,
    },
  ];
  const teams = [
    {
      id: id(3),
      name: 'Edmonton',
      organizationId: id(1),
      revision: 1,
      updatedAt: stamp,
    },
    {
      id: id(4),
      name: 'Calgary',
      organizationId: id(1),
      revision: 1,
      updatedAt: stamp,
    },
  ];
  const poster = (n, name, format, size, color) => {
    const [width, height] = size;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="${color}"/><circle cx="${width * 0.76}" cy="${height * 0.22}" r="${width * 0.38}" fill="#f6b37b"/><path d="M0 ${height * 0.6} Q${width * 0.5} ${height * 0.35} ${width} ${height * 0.75}V${height}H0Z" fill="#263e38"/><text x="${width * 0.08}" y="${height * 0.48}" font-family="Georgia" font-size="${width * 0.14}" fill="#faf4e6">The Long</text><text x="${width * 0.08}" y="${height * 0.59}" font-family="Georgia" font-size="${width * 0.14}" fill="#faf4e6">Table</text><text x="${width * 0.08}" y="${height * 0.81}" font-family="Arial" font-size="${width * 0.034}" fill="#faf4e6">OCTOBER 24 · 6 PM · GARDEN HALL</text><text x="${width * 0.08}" y="${height * 0.9}" font-family="Arial" font-size="${width * 0.027}" fill="#faf4e6">SIMULATED UI TEST POSTER</text></svg>`;
    const src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    return {
      id: id(n),
      name,
      format,
      document: imageDocument(
        src,
        format,
        format === 'custom' ? { width, height } : undefined,
      ),
    };
  };
  const posters = [
    poster(21, 'Dinner announcement', 'portrait', [1080, 1350], '#c56e44'),
    poster(22, 'The menu', 'square', [1080, 1080], '#96765a'),
    poster(23, 'Meet the hosts', 'square', [1080, 1080], '#826848'),
    poster(24, 'Story invitation', 'story', [1080, 1920], '#99513b'),
  ];
  const makeEvent = (n, name, options = {}) => ({
    ...blankCampaign(name, id(1)),
    id: id(n),
    teamId: null,
    revision: 1,
    updatedAt: stamp,
    event: {
      title: name,
      organizer: 'Northstar',
      date: 'October 24, 2026',
      time: '6 PM',
      venue: 'Garden Hall',
      description: 'A community dinner. Everyone is welcome.',
      website: '',
    },
    ...options,
  });
  const first = makeEvent(10, 'The Long Table', {
    teamId: id(3),
    canvases: posters,
    activeCanvasId: posters[0].id,
    canvasFormat: posters[0].format,
    document: posters[0].document,
    carouselGroups: [
      {
        id: id(25),
        name: 'Meet your hosts',
        canvasIds: [posters[2].id, posters[1].id],
      },
    ],
    messages: [
      {
        id: id(50),
        role: 'user',
        text: 'Help me prepare our community dinner.',
        createdAt: stamp,
      },
      {
        id: id(51),
        role: 'assistant',
        text: 'Here are the event posters. We can refine any of them, or prepare your sharing draft.',
        canvasIds: posters.map((p) => p.id),
        createdAt: stamp,
      },
    ],
  });
  const events = new Map(
    [
      first,
      makeEvent(11, 'Winter Open House'),
      makeEvent(12, 'September Volunteer Welcome', {
        settled: true,
        lifecycle: {
          endsAt: '2026-09-28T20:00:00Z',
          timeZone: 'America/Edmonton',
          settlement: 'auto',
        },
      }),
      makeEvent(13, 'Spring Gathering', { archived: true }),
    ].map((e) => [e.id, e]),
  );
  const accounts = [
    'instagram',
    'instagram',
    'whatsapp',
    'x',
    'youtube',
    'linkedin',
    'discord',
    'slack',
    'tiktok',
  ].map((platform, n) => ({
    id: id(200 + n),
    profileId: id(300 + n),
    groupId: id(400),
    provider: 'zernio',
    platform,
    name:
      n === 0
        ? 'Northstar · Edmonton'
        : n === 1
          ? 'Northstar · Calgary'
          : platform === 'slack'
            ? '#events · Northstar'
            : 'Northstar · ' + platform,
    connectionName: 'Northstar',
    username: 'northstar.events',
    status: 'active',
    placementId: null,
  }));
  const qa = (window.__eventQA = {
    groups,
    teams,
    events,
    accounts,
    posters,
    writes: [],
    reads: [],
    jobs: new Map(),
    messages: new Map(),
    agentCommands: [],
    lastResults: [],
    defaults: new Map(),
    savedPins: [],
    audio: {
      supported: true,
      tracks: [
        {
          id: '7001',
          name: 'Evening lights',
          artist: 'Fixture artist',
          duration: 120,
          preview: false,
          excerpt: { id: '7002', duration: 15, preview: false },
        },
      ],
      favorites: ['7001', '7099'],
    },
    delay: 120,
    firstEventId: first.id,
    nextAgent: null,
    generationDelay: 9000,
  });
  qa.preparedMedia = new Map();
  qa.storePreparedMedia = (id, blob, fail = false) =>
    new Promise((resolve, reject) => {
      const worker = navigator.serviceWorker.controller;
      if (!worker?.scriptURL.endsWith('/__irsal_test_media__.js')) {
        reject(Error('Install the local test media worker first.'));
        return;
      }
      const channel = new MessageChannel();
      const timer = setTimeout(
        () => reject(Error('Test media transport timed out')),
        5000,
      );
      channel.port1.onmessage = () => {
        clearTimeout(timer);
        resolve();
      };
      worker.postMessage({ id, blob, fail }, [channel.port2]);
    });
  const NativeXHR = window.XMLHttpRequest;
  window.XMLHttpRequest = class extends NativeXHR {
    open(method, url, ...rest) {
      this.fixtureMethod = method;
      this.fixtureUrl = new URL(url, location.origin);
      return super.open(method, url, ...rest);
    }
    send(body) {
      if (
        this.fixtureUrl.origin !== location.origin ||
        !this.fixtureUrl.pathname.startsWith('/api/') ||
        this.fixtureUrl.pathname.startsWith('/api/auth/')
      )
        return super.send(body);
      qa.writes.push({
        path: this.fixtureUrl.pathname,
        method: this.fixtureMethod,
        body: { bytes: body?.size, fixtureXHR: true },
      });
      const finish = (status, result) => {
        Object.defineProperties(this, {
          status: { value: status },
          responseText: { value: JSON.stringify(result) },
          readyState: { value: 4 },
        });
        this.dispatchEvent(new Event('load'));
      };
      if (this.fixtureUrl.pathname !== '/api/social/media') {
        queueMicrotask(() =>
          finish(409, { error: 'XHR blocked by local browser fixture' }),
        );
        return;
      }
      void createImageBitmap(body)
        .then(async (bitmap) => {
          const query = this.fixtureUrl.searchParams;
          const media = {
            id: crypto.randomUUID(),
            kind: 'image',
            name: query.get('name') || 'Poster.jpg',
            contentType: 'image/jpeg',
            bytes: body.size,
            width: bitmap.width,
            height: bitmap.height,
            canvasId: query.get('canvasId'),
            sourceFingerprint: query.get('sourceFingerprint'),
            presentation: query.get('presentation'),
          };
          bitmap.close();
          qa.preparedMedia.set(media.id, body);
          await qa.storePreparedMedia(media.id, body);
          finish(201, { media });
        })
        .catch(() =>
          finish(422, { error: 'Fixture image could not be decoded' }),
        );
    }
  };
  for (const e of events.values())
    qa.messages.set(e.id, clone(e.messages || []));
  const base = window.__studioQA;
  for (const post of base.posts) {
    post.designId = first.id;
    post.account = accounts[0];
    post.campaignId = id(1);
    post.campaignName = 'Northstar';
  }
  const appendHistory = (event) => {
    const old = qa.messages.get(event.id) || [];
    for (const message of event.messages || [])
      if (!old.some((m) => m.id === message.id)) old.push(clone(message));
    qa.messages.set(event.id, old);
  };
  const summary = (e) => ({
    id: e.id,
    name: e.name,
    campaignId: e.campaignId,
    teamId: e.teamId,
    lifecycle: e.lifecycle,
    updated_at: e.updatedAt,
    revision: e.revision,
    pinned: Number(!!e.pinned),
    archived: Number(!!e.archived),
    settled: Number(!!e.settled),
    draft: Number(!e.document.layers.length && !e.messages?.length),
    preview: e.document.layers[0]?.src,
    thumbnail: eventPosterThumbnail(e),
    background:
      eventPosterCanvas(e)?.document.background ?? e.document.background,
  });
  window.fetch = async (input, init = {}) => {
    const url = new URL(
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url,
      location.origin,
    );
    if (
      url.origin !== location.origin ||
      !url.pathname.startsWith('/api/') ||
      url.pathname.startsWith('/api/auth/') ||
      url.pathname === '/api/maps/config'
    )
      return fallbackFetch(input, init);
    const method = (
      init.method ?? (input instanceof Request ? input.method : 'GET')
    ).toUpperCase();
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : {};
    const path = url.pathname;
    const isWrite = !['GET', 'HEAD'].includes(method);
    (isWrite ? qa.writes : qa.reads).push(
      isWrite ? { path, method, body: clone(body) } : path + url.search,
    );
    if (qa.delay) await new Promise((r) => setTimeout(r, qa.delay));
    if (path === '/api/workspace')
      return json({
        campaigns: groups,
        teams,
        designs: [...events.values()].map(summary),
      });
    if (path === '/api/campaign-groups' && method === 'POST') {
      const group = {
        ...body,
        id: crypto.randomUUID(),
        pinned: false,
        archived: false,
        revision: 1,
        updatedAt: new Date().toISOString(),
      };
      groups.push(group);
      return json(group, 201);
    }
    if (path.startsWith('/api/campaign-groups/')) {
      const index = groups.findIndex((g) => g.id === path.split('/').at(-1));
      if (index < 0) return json({ error: 'Organization not found.' }, 404);
      if (method === 'PUT') {
        if (body.revision !== groups[index].revision)
          return json({ error: 'Organization changed.' }, 409);
        groups[index] = {
          ...groups[index],
          ...body,
          revision: body.revision + 1,
        };
      }
      return json(groups[index]);
    }
    if (path === '/api/status')
      return json({
        ai: true,
        copywriting: true,
        social: true,
        publishing: true,
        socialProvider: 'zernio',
        socialSandbox: true,
        workspace: 'private-preview',
      });
    if (path === '/api/accounts')
      return json({
        provider: 'zernio',
        configured: true,
        publishing: true,
        sandbox: true,
        accounts,
        connections: [],
      });
    if (path === '/api/voice/session')
      return method === 'GET'
        ? json({ available: true, assistantAvailable: true })
        : json(
            {
              error:
                'Microphone is intentionally disabled in this simulated browser run.',
            },
            503,
          );
    if (path === '/api/studio-agent/runs')
      return json(isWrite ? { stopped: true } : { eventId: url.searchParams.get('eventId'), entries: [], nextCursor: null });
    if (path === '/api/studio-agent') {
      if (!isWrite) return json({ available: true });
      if (body.kind === 'resume') {
        qa.lastResults.push(body.result);
        return json({
          status: 'completed',
          text: body.result.summary,
          canvasIds: body.result.canvasIds || [],
          backgroundWork: body.result.status === 'accepted',
        });
      }
      const event = events.get(body.eventId),
        user = event?.messages?.find((m) => m.id === body.userMessageId);
      if (!event || !user)
        return json({ error: 'Fixture: latest saved user turn missing.' }, 409);
      let intent = qa.nextAgent;
      qa.nextAgent = null;
      if (!intent && /rename.+(?:event|dinner)/i.test(user.text))
        intent = {
          tool: 'update_event',
          args: { name: 'The Long Table · Edmonton' },
        };
      if (!intent && /generate|create.+poster/i.test(user.text))
        intent = {
          tool: 'generate_poster',
          args: {
            mode: 'new',
            instruction: user.text,
            sourceCanvasId: null,
            format: null,
          },
        };
      if (intent) {
        const command = {
          ...intent,
          eventId: event.id,
          revision: event.revision,
          userMessageId: user.id,
          operationId: crypto.randomUUID(),
          requiresConfirmation: studioCommandNeedsConfirmation(intent),
        };
        qa.agentCommands.push(command);
        return json({
          status: 'command',
          command,
          continuation: 'fixture-native-adapter-continuation',
        });
      }
      return json({
        status: 'completed',
        text: 'We can plan the event, refine your posters, or prepare a sharing draft. Your current work stays available across Studio screens.',
        canvasIds: [],
        backgroundWork: false,
      });
    }
    if (/^\/api\/designs\/[^/]+\/messages$/.test(path)) {
      const event = events.get(path.split('/')[3]);
      if (!event) return json({ error: 'Event not found' }, 404);
      const all = qa.messages.get(event.id) || [],
        before = Number(url.searchParams.get('before') || all.length),
        limit = Number(url.searchParams.get('limit') || 50),
        start = Math.max(0, before - limit);
      return json({
        eventId: event.id,
        revision: event.revision,
        messages: all
          .slice(start, before)
          .map((m, i) => ({ ...m, position: String(start + i + 1) })),
        nextCursor: start ? String(start) : null,
      });
    }
    if (/^\/api\/(?:designs|campaigns)(?:\/[^/]+)?$/.test(path)) {
      const eventId = path.split('/')[3];
      if (method === 'DELETE') {
        events.delete(eventId);
        return json({ ok: true });
      }
      if (isWrite) {
        const saved = {
          ...body,
          id: method === 'POST' ? crypto.randomUUID() : eventId,
          revision:
            method === 'POST' ? 1 : (events.get(eventId)?.revision || 0) + 1,
          updatedAt: new Date().toISOString(),
        };
        events.set(saved.id, saved);
        appendHistory(saved);
        return json(saved);
      }
      if (eventId)
        return events.has(eventId)
          ? json(events.get(eventId))
          : json({ error: 'Not found' }, 404);
      return json([...events.values()].map(summary));
    }
    if (path === '/api/organization-defaults') {
      if (!isWrite && qa.holdDefaults)
        await new Promise((resolve) => {
          qa.releaseDefaults = resolve;
        });
      if (!isWrite && qa.defaultError)
        return json({ error: qa.defaultError }, 503);
      const orgId =
        url.searchParams.get('organizationId') || body.organizationId;
      if (isWrite)
        qa.defaults.set(orgId, {
          ...body,
          revision: (qa.defaults.get(orgId)?.revision || 0) + 1,
        });
      return json(
        qa.defaults.get(orgId) || {
          organizationId: orgId,
          revision: 0,
          connectedAccountIds: [],
          updatedAt: stamp,
        },
      );
    }
    if (path === '/api/teams') {
      if (method === 'POST') {
        const team = {
          ...body,
          id: crypto.randomUUID(),
          revision: 1,
          updatedAt: stamp,
        };
        teams.push(team);
        return json(team, 201);
      }
      return json({
        teams: teams.filter(
          (team) =>
            !url.searchParams.has('organizationId') ||
            team.organizationId === url.searchParams.get('organizationId'),
        ),
      });
    }
    if (path.startsWith('/api/teams/')) {
      const index = teams.findIndex(
        (team) => team.id === path.split('/').at(-1),
      );
      if (index < 0) return json({ error: 'Team not found.' }, 404);
      if (isWrite && body.revision !== teams[index].revision)
        return json({ error: 'Team changed.' }, 409);
      if (method === 'PUT')
        teams[index] = {
          ...teams[index],
          ...body,
          revision: body.revision + 1,
        };
      if (method === 'DELETE') {
        if (
          [...events.values()].some(
            (event) => event.teamId === teams[index].id,
          ) ||
          qa.savedPins.some((pin) => pin.teamId === teams[index].id)
        )
          return json(
            {
              error:
                'Move this team’s events and saved pins before deleting it.',
            },
            409,
          );
        teams.splice(index, 1);
        return json({ ok: true });
      }
      return json(teams[index]);
    }
    if (path === '/api/social/destinations')
      return json({
        choices: [{ id: 'fixture-channel', name: 'events' }],
        privacy: [
          { id: 'PUBLIC_TO_EVERYONE', name: 'Everyone' },
          { id: 'SELF_ONLY', name: 'Only me' },
        ],
        commercial: [
          { id: 'none', name: 'No commercial content' },
          { id: 'your_brand', name: 'Your brand' },
        ],
        canPost: true,
        maxVideoSeconds: null,
        interactions: { allow_comment: true },
        flairs: [],
        rules: [],
      });
    if (path === '/api/social/audio') {
      if (method === 'PUT') {
        qa.audio.favorites = body.favorite
          ? [...new Set([...qa.audio.favorites, body.id])]
          : qa.audio.favorites.filter((id) => id !== body.id);
        return json({ ok: true });
      }
      return json(qa.audio);
    }
    if (path.startsWith('/api/saved-pins/')) {
      const id = path.split('/').at(-1);
      const index = qa.savedPins.findIndex((pin) => pin.id === id);
      if (index < 0) return json({ error: 'Saved pin not found.' }, 404);
      if (isWrite && body.revision !== qa.savedPins[index].revision)
        return json(
          { error: 'Saved pin changed. Refresh and try again.' },
          409,
        );
      if (method === 'DELETE') {
        qa.savedPins.splice(index, 1);
        return json({ ok: true });
      }
      if (method === 'PUT')
        qa.savedPins[index] = {
          ...qa.savedPins[index],
          ...body,
          revision: body.revision + 1,
        };
      return json(qa.savedPins[index]);
    }
    if (path === '/api/saved-pins') {
      if (isWrite) {
        const pin = {
          ...body,
          id: crypto.randomUUID(),
          revision: 1,
          updatedAt: stamp,
        };
        qa.savedPins.push(pin);
        return json(pin);
      }
      return json({
        pins: qa.savedPins.filter(
          (p) => p.organizationId === url.searchParams.get('organizationId'),
        ),
      });
    }
    if (path === '/api/generate') {
      if (!isWrite)
        return json({
          jobs: [...qa.jobs.values()]
            .filter((j) => !j.acknowledged)
            .map(
              ({
                source: _source,
                operation: _operation,
                brief: _brief,
                comments: _comments,
                ...job
              }) => job,
            ),
        });
      const source = clone(events.get(body.job.designId));
      if (!source) return json({ error: 'Save the Event first' }, 409);
      const job = {
        id: body.job.requestId,
        designId: source.id,
        status: 'queued',
        progress: 'Generating poster…',
        createdAt: stamp,
        source,
        operation: body.job,
        brief: body.brief,
        comments: [],
        format: body.format,
        acceptedAt: Date.now(),
      };
      qa.jobs.set(job.id, job);
      return json(
        {
          id: job.id,
          designId: job.designId,
          status: job.status,
          progress: job.progress,
          createdAt: stamp,
        },
        202,
      );
    }
    if (path.startsWith('/api/generate/')) {
      const job = qa.jobs.get(path.split('/')[3]);
      if (!job) return json({ error: 'Job not found' }, 404);
      if (method === 'PATCH') return json({ token: 'fixture-claim' });
      if (method === 'DELETE') {
        job.acknowledged = true;
        return json({ ok: true });
      }
      if (Date.now() - job.acceptedAt > qa.generationDelay) {
        job.status = 'succeeded';
        job.progress = 'Poster ready';
        job.result = {
          event: job.source.event,
          document: posters[0].document,
          message: 'Your new poster is ready.',
          reflow: false,
          timings: { image_ms: 8600, total_ms: 9000 },
        };
      }
      return json(job);
    }
    if (path === '/api/captions')
      return json({
        caption:
          'An evening at the long table. Join us October 24 at 6 PM in Garden Hall. Everyone is welcome.',
      });
    if (path === '/api/social/carousel')
      return json({
        canvasIds: [posters[2].id, posters[1].id],
        reason: 'Two related square posters.',
      });
    if (path === '/api/social/review')
      return json({
        valid: true,
        destinations:
          body.targets?.map((t) => ({
            id: t.accountId,
            name: accounts.find((a) => a.id === t.accountId)?.name,
          })) || [],
      });
    if (path === '/api/publish' && isWrite) {
      const at = body.schedules?.[0]?.at;
      const deliveries = body.targets.map((target) => ({
        ...base.posts[2],
        id: crypto.randomUUID(),
        batchId: body.requestId,
        designId: body.designId,
        account: accounts.find((a) => a.id === target.accountId),
        format: target.format,
        caption: target.caption,
        media: target.media,
        status: at ? 'scheduled' : 'queued',
        scheduledAt: at || null,
        canCancel: !!at,
        canRetry: false,
        records: [],
        createdAt: new Date().toISOString(),
      }));
      base.posts.push(...deliveries);
      return json({ requestId: body.requestId, deliveries }, 202);
    }
    if (path === '/api/social/recipients')
      return json({
        choices: [
          { id: 'fixture-contact', name: 'Jamie · event volunteer' },
          { id: 'fixture-group', name: 'Long Table planning group' },
        ],
        nextCursor: null,
      });
    if (/^\/api\/publish\/[^/]+\/comments$/.test(path))
      return json({
        comments: [
          {
            id: 'fixture-comment',
            body: 'Looking forward to the dinner!',
            author: 'Simulated guest',
            postedAt: stamp,
            likes: 2,
            hidden: false,
            attachments: [],
            replies: [],
          },
        ],
        nextPage: null,
        nextCursor: null,
        unavailable: null,
      });
    return fallbackFetch(input, init);
  };
  qa.setHistory = (count = 125) => {
    const old = Array.from({ length: count }, (_, i) => ({
      id: id(1000 + i),
      role: i % 2 ? 'assistant' : 'user',
      text: `Earlier conversation turn ${i + 1}`,
      createdAt: stamp,
    }));
    qa.messages.set(first.id, [...old, ...first.messages]);
  };
  return {
    firstEventId: first.id,
    organizationId: id(1),
    eventCount: events.size,
    accountCount: accounts.length,
    simulated: true,
  };
})().catch((error) => {
  throw error;
});
