import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement, Suspense } from 'react';
import { renderToString } from 'react-dom/server';
import { preloadableScreen } from '../lib/preloadable-screen.ts';

test('a completed hover import renders on first entry without the Suspense fallback', async () => {
  let calls = 0;
  const screen = preloadableScreen(async () => {
    calls++;
    return { default: ({ title }) => createElement('h1', null, title) };
  });
  const hover = screen();
  assert.equal(screen(), hover);
  await hover;
  const html = renderToString(
    createElement(
      Suspense,
      {
        fallback: createElement('div', null, 'Loading screen'),
      },
      createElement(screen.Screen, { title: 'Prepared page' }),
    ),
  );
  assert.match(html, /Prepared page/);
  assert.doesNotMatch(html, /Loading screen/);
  assert.equal(calls, 1);
});

test('failed speculative imports can be retried before entering the screen', async () => {
  let calls = 0;
  const screen = preloadableScreen(async () => {
    if (++calls === 1) throw Error('Offline');
    return { default: () => createElement('h1', null, 'Reconnected') };
  });
  await assert.rejects(screen(), /Offline/);
  await screen();
  assert.match(renderToString(createElement(screen.Screen)), /Reconnected/);
  assert.equal(calls, 2);
});
