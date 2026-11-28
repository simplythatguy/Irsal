import test from 'node:test';
import assert from 'node:assert/strict';
import {
  imageFileDrag,
  imageAttachmentBatchError,
  imageAttachmentType,
} from '../lib/image-attachments.ts';
import { blankCampaign } from '../lib/document.ts';
import { campaignSchema } from '../lib/validation.ts';
import { designTranscript } from '../lib/workspace.ts';

test('only image file drags activate a drop target, never text, links, or mixed documents', () => {
  const transfer = (...types) => ({
    types: ['Files'],
    items: types.map((type) => ({ kind: 'file', type })),
  });
  assert.equal(imageFileDrag(transfer('image/png', 'image/jpeg')), true);
  assert.equal(imageFileDrag(transfer('image/png', 'application/pdf')), false);
  assert.equal(imageFileDrag(transfer('image/svg+xml')), false);
  assert.equal(imageFileDrag({ types: ['text/uri-list'], items: [] }), false);
  assert.equal(
    imageFileDrag(transfer('')),
    true,
    'protected drag data is checked when released',
  );
});

test('a batch cannot exceed image limits or accept renamed documents', () => {
  const image = new File(
    [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])],
    'PHOTO.PNG',
    { type: 'image/png' },
  );
  assert.equal(imageAttachmentBatchError([image], 7), undefined);
  assert.match(imageAttachmentBatchError([image, image], 7), /8 images/);
  assert.match(
    imageAttachmentBatchError(
      [new File(['document'], 'brief.pdf', { type: 'application/pdf' })],
      0,
    ),
    /Only PNG/,
  );
  assert.match(
    imageAttachmentBatchError(
      [new File([], 'empty.png', { type: 'image/png' })],
      0,
    ),
    /10 MB/,
  );
  assert.equal(
    imageAttachmentType(new TextEncoder().encode('not a PNG')),
    null,
  );
  assert.equal(imageAttachmentType(new Uint8Array([137, 80, 78])), null);
  assert.equal(
    imageAttachmentType(new Uint8Array([255, 216, 255, 224])),
    'image/jpeg',
  );
  assert.equal(
    imageAttachmentType(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])),
    'image/png',
  );
});

test('sent image references survive draft clearing, transcript appends, and save validation', () => {
  const attachment = {
    url: '/api/assets/11111111-1111-4111-a111-111111111111',
    name: 'Reference.png',
  };
  const messages = designTranscript([], {
    id: 'sent',
    role: 'user',
    text: 'Use this image',
    attachments: [attachment],
  });
  const saved = campaignSchema.parse({
    ...blankCampaign(),
    attachments: [],
    messages: designTranscript(messages, {
      id: 'reply',
      role: 'assistant',
      text: 'Ready.',
    }),
  });
  assert.deepEqual(saved.messages[0].attachments, [attachment]);
  assert.equal(saved.attachments.length, 0);
  assert.throws(() =>
    campaignSchema.parse({
      ...saved,
      messages: [
        {
          ...messages[0],
          attachments: [
            { url: 'https://elsewhere.example/image.png', name: 'Unsafe' },
          ],
        },
      ],
    }),
  );
});
