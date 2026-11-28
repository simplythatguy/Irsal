import test from 'node:test';
import assert from 'node:assert/strict';
import { clipboardImageFile } from '../lib/clipboard-image.ts';

test('clipboard image files can be attached to chat', () => {
  const text = new File(['hello'], 'note.txt', { type: 'text/plain' });
  const image = new File(['pixels'], 'poster.png', { type: 'image/png' });

  assert.equal(clipboardImageFile({ files: [text, image], items: [] }), image);
});

test('clipboard items are used when the clipboard file list is empty', () => {
  const image = new File(['pixels'], '', { type: 'image/webp' });
  const result = clipboardImageFile({
    files: [],
    items: [
      { kind: 'string', type: 'text/plain', getAsFile: () => null },
      { kind: 'file', type: 'image/webp', getAsFile: () => image },
    ],
  });

  assert.equal(result?.name, 'pasted-image.webp');
  assert.equal(result?.type, 'image/webp');
});

test('ordinary clipboard text is not treated as an image', () => {
  assert.equal(
    clipboardImageFile({
      files: [],
      items: [{ kind: 'string', type: 'text/plain', getAsFile: () => null }],
    }),
    undefined,
  );
});
