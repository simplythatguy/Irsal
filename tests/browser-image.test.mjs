import test from 'node:test';
import assert from 'node:assert/strict';
import { loadBrowserImage } from '../lib/browser-image.ts';

test('a loaded image remains usable when Chromium decode never settles', async () => {
  const previous = globalThis.Image;
  globalThis.Image = class {
    complete = false;
    naturalWidth = 0;
    naturalHeight = 0;
    decode() {
      return new Promise(() => {});
    }
    set src(_value) {
      queueMicrotask(() => {
        this.complete = true;
        this.naturalWidth = 1856;
        this.naturalHeight = 2304;
        this.onload?.();
      });
    }
  };
  try {
    const image = await loadBrowserImage('/saved-art.png', 100);
    assert.equal(image.naturalWidth, 1856);
    assert.equal(image.naturalHeight, 2304);
  } finally {
    globalThis.Image = previous;
  }
});
