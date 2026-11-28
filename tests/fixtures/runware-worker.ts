import {
  generateRunwareImage,
  RunwareImageError,
} from '../../lib/runware-image';
import { RUNWARE_SUNBURST_MODEL } from '../../lib/image-provider';
import { PNG } from 'pngjs/browser.js';

const pixels = new Uint8Array(128 * 112 * 4);
pixels.set([255, 69, 0, 255], 0);
const smallLogo = Buffer.from(
  PNG.sync.write({ width: 128, height: 112, data: pixels }),
).toString('base64');

const worker = {
  async fetch(request: Request) {
    const path = new URL(request.url).pathname;
    const editing = path === '/edit';
    const smallReference = path === '/small-logo';
    try {
      return Response.json(
        await generateRunwareImage('A complete community poster', {
          apiKey: 'private-fixture-key',
          model: RUNWARE_SUNBURST_MODEL,
          size: '1824x2288',
          ...(smallReference
            ? { references: [{ mimeType: 'image/png', data: smallLogo }] }
            : editing
              ? {
                  references: [
                    { mimeType: 'image/jpeg', data: '/9j/4AAQSkZJRg==' },
                  ],
                }
              : {}),
        }),
      );
    } catch (error) {
      return Response.json(
        { error: error instanceof Error ? error.message : 'Worker failed' },
        { status: error instanceof RunwareImageError ? error.status : 500 },
      );
    }
  },
};
export default worker;
