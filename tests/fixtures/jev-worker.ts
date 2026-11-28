import { choice, evaluateJev, jevChoice } from '../../lib/typesafe';

// Jev's only Studio role is screen navigation; exercise its Workers transport.
const worker = {
  async fetch(request: Request) {
    const result = await evaluateJev(
      { text: await request.text() },
      {
        destination: choice('Which screen does the user ask to open?', {
          share: 'Share',
          none: 'No navigation request.',
        }),
      },
      { TYPESAFE_API_KEY: 'private-worker-fixture-key' },
      { purpose: 'voice-navigation' },
    );
    return Response.json({
      result,
      destination: jevChoice(result, 'destination') ?? 'none',
    });
  },
};
export default worker;
