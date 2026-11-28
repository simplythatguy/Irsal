/* Local model/provider simulation. Install the standard Event and agent fixtures first. */
window.__newIdeaFixtureReady = (async () => {
  if (!['localhost', '127.0.0.1'].includes(location.hostname) || !window.__eventQA || !window.__agentQA)
    throw Error('Install the local Event and agent fixtures first.');
  const id = '10000000-0000-4000-8000-000000000010';
  const previous = window.__eventQA.events.get(id);
  if (window.__newIdeaFixtureBlank) {
    const { blankCampaign } = await import('/lib/document.ts');
    window.__eventQA.events.set(id, { ...blankCampaign(previous.name, previous.campaignId), id, revision: previous.revision, updatedAt: previous.updatedAt, event: previous.event, teamId: previous.teamId });
  }
  window.__eventQA.generationDelay = 150;
  const qa = window.__newIdeaQA = { inputs: [], commands: [], nativeResults: [], generationBodies: [], modelBridge: !!window.__newIdeaNativeBridge };
  const fallback = async ({ input, event }) => input.kind === 'resume'
    ? { status: 'completed', text: 'The new idea was accepted for generation.', canvasIds: [], backgroundWork: true }
    : { status: 'command', continuation: 'fixture-new-idea', command: { tool: 'generate_poster', args: { mode: 'new_idea', instruction: event.messages.findLast(message => message.role === 'user').text, sourceCanvasId: null, format: null }, eventId: event.id, revision: event.revision, userMessageId: input.userMessageId, operationId: crypto.randomUUID(), requiresConfirmation: false } };
  window.__agentFixtureCall = async value => {
    qa.inputs.push(structuredClone(value.input));
    if (value.input.kind === 'resume') qa.nativeResults.push(structuredClone(value.input.result));
    const result = await (window.__newIdeaNativeBridge ?? fallback)(value);
    if (result.status === 'command') qa.commands.push(structuredClone(result.command));
    return result;
  };
  const baseFetch = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.origin);
    if (url.pathname === '/api/generate' && (init.method ?? 'GET') === 'POST') qa.generationBodies.push(JSON.parse(init.body));
    return baseFetch(input, init);
  };
})();
