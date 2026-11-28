/* Local UI fixture. Providers, voice transport and writes are simulated in memory. */
(() => {
  if (
    !['localhost', '127.0.0.1'].includes(location.hostname) ||
    !window.__eventQA
  )
    throw Error('Install the local Studio fixture first.');
  // Native fetch requires its Window receiver; a detached call throws Illegal invocation.
  const baseFetch = window.fetch.bind(window);
  const json = (value) => Response.json(value);
  const pending = new Set();
  const childContinuations = new Set();
  const journal = [];
  const children = new Map();
  const qa = (window.__agentQA = {
    holdChildren: true,
    requests: [],
    release() {
      qa.holdChildren = false;
      for (const resolve of pending) resolve();
      pending.clear();
    },
    voiceTime: 0,
    voiceSent: [],
    navigationRequests: [],
    transcript(text, delegate = true) {
      qa.voiceTime += 3000;
      qa.channel.onmessage({
        data: JSON.stringify({
          type: 'session.input_transcript.delta',
          event_id: crypto.randomUUID(),
          delta: text,
          start_ms: qa.voiceTime,
          end_ms: qa.voiceTime + 1000,
        }),
      });
      if (delegate) qa.channel.onmessage({ data: JSON.stringify({ type: 'session.delegation.created', offset_ms: qa.voiceTime + 1000, delegation: { id: crypto.randomUUID(), target: 'client' } }) });
    },
  });
  async function wait(signal) {
    if (!qa.holdChildren) return;
    await new Promise((resolve, reject) => {
      const release = () => {
        signal?.removeEventListener('abort', abort);
        pending.delete(release);
        resolve();
      };
      const abort = () => {
        pending.delete(release);
        reject(new DOMException('Aborted', 'AbortError'));
      };
      if (signal?.aborted) return abort();
      pending.add(release);
      signal?.addEventListener('abort', abort, { once: true });
    });
  }
  const complete = (text) => ({
    status: 'completed',
    text,
    canvasIds: [],
    backgroundWork: false,
  });
  function simulated(input, event) {
    const at = new Date().toISOString();
    if (input.kind === 'start') {
      const tasks = [
        {
          name: 'Plan review',
          instruction: 'Read the plan and identify the next preparation tasks.',
        },
        {
          name: 'Guest review',
          instruction:
            'Read the guest list and summarize attendance readiness.',
        },
      ];
      const delegations = tasks.map((task) => ({
        id: crypto.randomUUID(),
        ...task,
        authorization: crypto.randomUUID(),
      }));
      for (const child of delegations)
        children.set(child.authorization, {
          ...child,
          runId: input.userMessageId,
          eventId: input.eventId,
        });
      journal.push({
        kind: 'run_started',
        id: input.userMessageId + ':start',
        runId: input.userMessageId,
        eventId: input.eventId,
        source: event.messages.at(-1).source ?? 'text',
        at,
      });
      return {
        status: 'command',
        command: {
          tool: 'delegate_tasks',
          args: { tasks },
          eventId: event.id,
          revision: event.revision,
          userMessageId: input.userMessageId,
          operationId: crypto.randomUUID(),
          requiresConfirmation: false,
        },
        continuation: 'fixture-parent',
        delegations,
      };
    }
    if (input.kind === 'child_start') {
      const child = children.get(input.authorization);
      const continuation = 'fixture-child-' + child.id;
      children.set(continuation, child);
      journal.push({
        kind: 'child_started',
        id: child.id + ':start',
        runId: child.runId,
        eventId: child.eventId,
        agentId: child.id,
        name: child.name,
        instruction: child.instruction,
        source: event.messages.at(-1).source ?? 'text',
        at,
      });
      return {
        status: 'command',
        command: {
          tool: 'read_event_operations',
          args: { section: child.name === 'Plan review' ? 'plan' : 'guests' },
          eventId: event.id,
          revision: event.revision,
          userMessageId: child.runId,
          operationId: crypto.randomUUID(),
          requiresConfirmation: false,
        },
        continuation,
      };
    }
    const child = children.get(input.continuation);
    if (child) {
      const text =
        child.name === 'Plan review'
          ? 'The plan is ready for review.\n\n- Confirm the welcome team.\n- Check the seating plan.\n- Keep the garden entrance clear.'
          : 'The guest list has **6 confirmed people** and **2 waiting** in this local fixture.\n\nReview capacity before promoting the waitlist.';
      journal.push({
        kind: 'child_message',
        id: child.id + ':reply',
        runId: child.runId,
        eventId: child.eventId,
        agentId: child.id,
        at,
        message: {
          id: child.id + ':reply',
          role: 'assistant',
          text,
          source: event.messages.at(-1).source ?? 'text',
          createdAt: at,
        },
      });
      journal.push({
        kind: 'child_finished',
        id: child.id + ':complete',
        runId: child.runId,
        eventId: child.eventId,
        agentId: child.id,
        status: 'completed',
        at,
      });
      return complete(text);
    }
    const runId = event.messages.findLast(
      (message) => message.role === 'user',
    ).id;
    journal.push({
      kind: 'run_finished',
      id: runId + ':complete',
      runId,
      eventId: event.id,
      status: 'completed',
      at,
    });
    return complete(
      '## Dinner preparation\n\nBoth subagents have reported back.\n\n1. Confirm the welcome team and seating plan.\n2. Review capacity before promoting guests.\n\nYour saved posters are available below.',
    );
  }
  window.fetch = async (input, init = {}) => {
    const url = new URL(
      typeof input === 'string' ? input : input.url,
      location.origin,
    );
    const method = init.method ?? 'GET';
    const body =
      typeof init.body === 'string' && init.body.startsWith('{')
        ? JSON.parse(init.body)
        : null;
    if (url.pathname === '/api/studio-agent/runs') {
      if (window.__agentFixtureHistory)
        return json(
          await window.__agentFixtureHistory({
            method,
            body,
            eventId: url.searchParams.get('eventId'),
          }),
        );
      return json(
        method === 'POST'
          ? { stopped: true }
          : {
              eventId: url.searchParams.get('eventId'),
              entries: journal,
              nextCursor: null,
            },
      );
    }
    if (url.pathname === '/api/studio-agent' && method === 'POST') {
      qa.requests.push(body);
      if (body.kind === 'resume' && childContinuations.has(body.continuation))
        await wait(init.signal);
      init.signal?.throwIfAborted();
      const event = structuredClone(window.__eventQA.events.get(body.eventId));
      const reply = window.__agentFixtureCall
        ? await window.__agentFixtureCall({ input: body, event })
        : simulated(body, event);
      init.signal?.throwIfAborted();
      if (body.kind === 'child_start' && reply.status === 'command')
        childContinuations.add(reply.continuation);
      return json(reply);
    }
    if (url.pathname === '/api/voice/navigation' && method === 'POST') {
      qa.navigationRequests.push(body);
      const result = window.__voiceNavigationFixtureCall ? await window.__voiceNavigationFixtureCall({ input: body }) : { destination: 'none' };
      init.signal?.throwIfAborted();
      return json(result);
    }
    if (url.pathname === '/api/voice/session')
      return json(
        method === 'GET'
          ? { available: true, assistantAvailable: true }
          : {
              sdp: 'fixture-sdp',
              model: 'gpt-live-1',
            },
      );
    if (/^\/api\/designs\/[^/]+\/messages$/.test(url.pathname) && method === 'POST') {
      const event = window.__eventQA.events.get(url.pathname.split('/')[3]);
      if (!event) return json({ error: 'Event not found' }, 404);
      const messages = window.__eventQA.messages.get(event.id) || [];
      for (const message of body.messages)
        if (!messages.some((existing) => existing.id === message.id)) messages.push(structuredClone(message));
      window.__eventQA.messages.set(event.id, messages);
      return json({ eventId: event.id, revision: event.revision, messages: body.messages.map((message) => ({ ...messages.find((existing) => existing.id === message.id), position: String(messages.findIndex((existing) => existing.id === message.id) + 1) })) });
    }
    return baseFetch(input, init);
  };
  const context = new AudioContext();
  qa.audioContext = context;
  const stream = context.createMediaStreamDestination().stream;
  qa.voiceStream = stream;
  Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
    configurable: true,
    // A camera request gets its own stream, as in a browser, so the scanner never stops the microphone.
    value: async (constraints) => (constraints?.video ? document.createElement('canvas').captureStream(1) : stream),
  });
  window.RTCPeerConnection = class {
    connectionState = 'connected';
    addTrack() {}
    createDataChannel() {
      const channel = {
        readyState: 'open',
        close() {
          channel.readyState = 'closed';
        },
        send(raw) {
          const event = JSON.parse(raw);
          qa.voiceSent.push(event);
          if (event.type === 'session.input_audio.mute' || event.type === 'session.input_audio.unmute')
            queueMicrotask(() => channel.onmessage?.({ data: JSON.stringify({ type: event.type === 'session.input_audio.mute' ? 'session.input_audio.muted' : 'session.input_audio.unmuted', client_event_id: event.event_id }) }));
        },
      };
      qa.channel = channel;
      return channel;
    }
    async createOffer() {
      return { type: 'offer', sdp: 'fixture-sdp' };
    }
    async setLocalDescription() {}
    async setRemoteDescription() {
      queueMicrotask(() => {
        qa.channel.onopen?.();
        qa.channel.onmessage?.({ data: JSON.stringify({ type: 'session.started' }) });
      });
    }
    close() {
      this.connectionState = 'closed';
    }
  };
})();
