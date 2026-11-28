/* Isolated local UI fixture. Search, telephony, provider sockets and writes are simulated. */
(() => {
  if (!['localhost', '127.0.0.1'].includes(location.hostname) || !window.__eventQA || !window.__agentQA)
    throw Error('Install the local Studio and agent fixtures first.');
  const baseFetch = window.fetch.bind(window);
  const NativeSocket = window.WebSocket;
  const qa = window.__grokQA = {
    searches: [], calls: [], sent: [],
    tools: [
      { type: 'web_search' },
      { type: 'function', function: { name: 'transfer_call', description: 'Request the configured human destination.', parameters: { type: 'object', properties: { destination: { type: 'string', enum: ['team-support'] } }, required: ['destination'] } } },
    ],
    emit(event) { qa.socket.onmessage?.({ data: JSON.stringify(event) }); },
    spoken(text) { qa.emit({ type: 'conversation.item.input_audio_transcription.completed', transcript: text }); },
    tool(name, args = {}, callId = crypto.randomUUID()) {
      qa.emit({ type: 'response.function_call_arguments.done', name, call_id: callId, arguments: JSON.stringify(args) });
    },
  };
  const results = new Map();
  window.__agentFixtureCall = ({ input, event }) => {
    if (input.kind === 'start') {
      const user = event.messages.find(message => message.id === input.userMessageId);
      const tool = /call|human|person|support/i.test(user.text) ? 'call_human' : 'search_web';
      const continuation = 'grok-fixture-' + crypto.randomUUID();
      results.set(continuation, tool);
      return { status: 'command', command: {
        tool, args: tool === 'search_web' ? { query: user.text } : {},
        eventId: event.id, revision: event.revision, userMessageId: input.userMessageId,
        operationId: crypto.randomUUID(), requiresConfirmation: tool === 'call_human',
      }, continuation };
    }
    if (input.kind === 'resume') {
      const tool = results.get(input.continuation);
      return { status: 'completed', text: input.result.status === 'cancelled'
        ? 'The call was cancelled. No calling app was opened.'
        : tool === 'search_web'
          ? 'The event guide covers planning permits and site preparation. [Event planning guide](https://example.test/event-guide)'
          : 'Your device was asked to call Team support. The connection is unconfirmed.',
        canvasIds: [], backgroundWork: false };
    }
    throw Error('Unexpected Grok fixture request.');
  };
  window.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url, location.origin);
    const method = init.method ?? 'GET';
    if (url.pathname === '/api/voice/session') return Response.json(method === 'GET'
      ? { available: true, assistantAvailable: true, provider: 'grok' }
      : { provider: 'grok', managed: true, token: 'fixture-ephemeral', expires_at: 1900000000, agentId: 'agent_fixture', url: 'wss://api.x.ai/v1/realtime?agent_id=agent_fixture' });
    if (url.pathname === '/api/voice/handoff') return Response.json({ available: true, name: 'Team support', phone: '+15551234567' });
    if (url.pathname === '/api/studio-agent/search') {
      qa.searches.push(JSON.parse(init.body));
      return Response.json({ text: 'The event guide covers permits and site preparation.', sources: [{ title: 'Event planning guide', url: 'https://example.test/event-guide' }], checkedAt: '2026-10-15T12:00:00.000Z' });
    }
    return baseFetch(input, init);
  };
  window.WebSocket = class {
    readyState = 0;
    constructor(url) {
      if (!url.startsWith('wss://api.x.ai/')) return new NativeSocket(url);
      qa.socket = this;
      queueMicrotask(() => { this.readyState = 1; this.onopen?.(); });
    }
    send(raw) {
      const event = JSON.parse(raw);
      if (event.type !== 'input_audio_buffer.append') qa.sent.push(event);
      if (event.type === 'session.update')
        queueMicrotask(() => qa.emit({ type: 'session.updated', session: { tools: event.session.tools ?? qa.tools } }));
    }
    close() { this.readyState = 3; }
  };
  window.WebSocket.OPEN = 1;
})();
