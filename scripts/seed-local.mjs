// `npm run dev:seed`: adds one sample organization and one event with a
// poster through the running offline server's own APIs.
import { blankCampaign } from '../lib/document.ts';
import { imageDocument, imageOutputSize } from '../lib/image-design.ts';
import { renderPoster } from '../lib/dev-offline/poster.ts';

const SAMPLE = {
  organization: 'Riverside Community Club',
  event: {
    title: 'Winter Night Market',
    organizer: 'Riverside Community Club',
    date: 'Saturday, December 12, 2026',
    time: '5 PM',
    venue: 'Riverside Hall',
    description:
      'Local makers, warm food and live music on one winter evening. Free entry.',
    website: '',
  },
  // A pinned spot, so the event page draws its map (the drawn one while offline).
  location: {
    address: { label: 'Riverside Hall', lat: 53.5326, lng: -113.4876 },
    lat: 53.53275,
    lng: -113.48712,
  },
};

async function api(origin, cookie, path, body) {
  const response = await fetch(`${origin}${path}`, {
    method: 'POST',
    headers: {
      cookie,
      origin,
      ...(body instanceof FormData
        ? {}
        : { 'content-type': 'application/json' }),
    },
    body: body instanceof FormData ? body : JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok)
    throw new Error(
      `Seeding failed at ${path}: ${result.error ?? response.status}`,
    );
  return result;
}

export async function seedLocal(origin) {
  const signIn = await fetch(`${origin}/api/auth/local`, {
    redirect: 'manual',
  });
  const cookie = signIn.headers.get('set-cookie')?.split(';')[0];
  if (signIn.status !== 303 || !cookie)
    throw new Error(
      'Local sign-in is unavailable. Start Irsal with npm run dev:offline.',
    );

  const group = await api(origin, cookie, '/api/campaign-groups', {
    name: SAMPLE.organization,
  });
  const [width, height] = imageOutputSize(1080, 1350).split('x').map(Number);
  const { event } = SAMPLE;
  const poster = renderPoster({
    lines: [event.title, event.date, event.venue],
    width,
    height,
    seed: event.title,
  });
  const upload = new FormData();
  upload.set('file', new File([poster], 'poster.jpg', { type: 'image/jpeg' }));
  const asset = await api(origin, cookie, '/api/assets', upload);

  const canvasId = crypto.randomUUID();
  const document = imageDocument(asset.url, 'portrait');
  const brief = `A poster for ${event.title} on ${event.date} at ${event.time} at ${event.venue}.`;
  await api(origin, cookie, '/api/campaigns', {
    ...blankCampaign(event.title, group.id),
    brief,
    event,
    eventLocation: SAMPLE.location,
    document,
    canvases: [{ id: canvasId, name: 'Poster', format: 'portrait', document }],
    activeCanvasId: canvasId,
    canvasFormat: 'portrait',
    messages: [
      { id: crypto.randomUUID(), role: 'user', text: brief },
      {
        id: crypto.randomUUID(),
        role: 'assistant',
        text: 'Here is a first poster for the market.',
        canvasIds: [canvasId],
      },
    ],
  });
  return true;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const origin =
    process.argv[2] ?? `http://localhost:${process.env.PORT || 3100}`;
  await seedLocal(origin);
  console.log(`Added ${SAMPLE.organization} and ${SAMPLE.event.title}.`);
}
