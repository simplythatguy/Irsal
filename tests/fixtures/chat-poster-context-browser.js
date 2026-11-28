/* Isolated local UI fixture. All generation and provider results are simulated. */
(() => {
  if (
    !['localhost', '127.0.0.1'].includes(location.hostname) ||
    !window.__eventQA
  )
    throw Error('Install the isolated Studio fixture first.');
  const qa = window.__eventQA;
  const eventId = '10000000-0000-4000-8000-000000000011';
  const event = qa.events.get(eventId);
  event.name = 'Fixture · Conversation poster';
  event.messages = [
    {
      id: crypto.randomUUID(),
      role: 'user',
      text: 'Create a community dinner poster titled The Long Table. October 24 at 7 PM, Garden Hall.',
    },
    {
      id: crypto.randomUUID(),
      role: 'assistant',
      text: 'How about a warm terracotta illustration with cream lettering and a calm layout?',
    },
    {
      id: crypto.randomUUID(),
      role: 'user',
      text: 'Yes, use that direction. Keep the full title large and the event details clear.',
    },
    {
      id: crypto.randomUUID(),
      role: 'assistant',
      text: 'I could also add Limited seats available.',
    },
    {
      id: crypto.randomUUID(),
      role: 'user',
      text: 'Do not add Limited seats available. Change the time to 6 PM instead.',
    },
  ];
  qa.groups[0].brandKit = {
    primaryColor: '#FF4500',
    secondaryColors: [],
    sponsorLogos: [],
    logo: {
      url: '/api/assets/20000000-0000-4000-8000-000000000001',
      name: 'Organization logo',
    },
  };
  window.__chatPosterQA = { eventId };
  qa.generationDelay = 3000;
  qa.nextAgent = {
    tool: 'generate_poster',
    args: {
      mode: 'new',
      instruction: 'Go ahead and generate the poster now.',
      sourceCanvasId: null,
      format: null,
    },
  };
  return { eventId, simulated: true };
})();
