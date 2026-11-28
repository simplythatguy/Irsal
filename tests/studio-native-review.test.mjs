import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  createStudioShareReview,
  withStudioNativeReview,
  studioNativeReview,
  studioReviewEvidence,
  studioReviewMediaKeys,
  studioReviewMediaUrl,
} from '../lib/studio-native-review.ts';
import { studioToolResultSchema } from '../lib/studio-tools.ts';

// Exercise the actual JSX and event handlers offline. Only this component's
// useState is replaced by a tiny hook host; no DOM, network, or browser is used.
const hookKey = Symbol.for('irsal.test.native-review-hooks');
registerHooks({
  resolve(specifier, context, next) {
    if (
      specifier === 'react' &&
      context.parentURL?.endsWith('/studio-share-confirmation.tsx')
    )
      return {
        url: 'data:text/javascript,export const useState = (...args) => globalThis[Symbol.for("irsal.test.native-review-hooks")](...args);',
        shortCircuit: true,
      };
    let url;
    if (specifier.startsWith('@/'))
      url = new URL('../' + specifier.slice(2), import.meta.url);
    else if (
      specifier.startsWith('.') &&
      !context.parentURL?.includes('/node_modules/')
    )
      url = new URL(specifier, context.parentURL);
    if (url && !/\.[a-z]+$/.test(url.pathname)) {
      for (const suffix of ['.ts', '.tsx'])
        if (existsSync(fileURLToPath(url) + suffix))
          return next(url.href + suffix, context);
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.endsWith('.module.css'))
      return {
        format: 'module',
        source: 'export default new Proxy({}, {get: (_, key) => String(key)});',
        shortCircuit: true,
      };
    if (url.endsWith('.tsx'))
      return {
        format: 'module',
        shortCircuit: true,
        source: ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
          compilerOptions: {
            target: ts.ScriptTarget.ES2022,
            module: ts.ModuleKind.ESNext,
            jsx: ts.JsxEmit.ReactJSX,
          },
          fileName: fileURLToPath(url),
        }).outputText,
      };
    return next(url, context);
  },
});
const { StudioShareConfirmation } =
  await import('../components/studio/studio-share-confirmation.tsx');
const makeReview = () =>
  createStudioShareReview({
    eventId: 'event',
    revision: 2,
    operationId: 'operation',
    action: 'publish',
    recovery: false,
    destinations: [1920, 1350].map((height, destination) => ({
      id: `destination-${destination}`,
      account: {
        id: `account-${destination}`,
        name: `Library account ${destination}`,
        username: `@library${destination}`,
        connectionName: `Workspace ${destination}`,
        platform: 'instagram',
      },
      postType: 'Carousel',
      caption: `Exact caption ${destination}.\nSecond line.`,
      recipient: {
        id: `recipient-${destination}`,
        name: `Channel ${destination}`,
        kind: 'channel',
      },
      timing: {
        at: '2027-01-05T02:00:00.000Z',
        label: 'Scheduled · America/Edmonton',
        timeZone: 'America/Edmonton',
      },
      details: [],
      media: ['two', 'one'].map((canvasId, index) => ({
        id: `${destination}${index}000000-0000-4000-8000-000000000000`,
        name: 'Invitation',
        canvasId,
        kind: 'image',
        contentType: 'image/jpeg',
        bytes: 1000,
        width: 1080,
        height,
        sourceFingerprint:
          canvasId === 'two' ? 'distinct-blue-poster' : 'distinct-red-poster',
      })),
    })),
  });

function descendants(node) {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(descendants);
  return [node, ...descendants(node.props?.children)];
}
function host(review = makeReview()) {
  const states = [],
    confirmations = [];
  let cursor = 0;
  const props = {
    review,
    eventId: review.eventId,
    revision: review.revision,
    onConfirm: (...args) => confirmations.push(args),
    onDecline: () => {},
  };
  function render() {
    cursor = 0;
    globalThis[hookKey] = (initial) => {
      const index = cursor++;
      if (!(index in states))
        states[index] = typeof initial === 'function' ? initial() : initial;
      return [
        states[index],
        (value) => {
          states[index] =
            typeof value === 'function' ? value(states[index]) : value;
        },
      ];
    };
    return StudioShareConfirmation(props);
  }
  const nodes = () => descendants(render());
  const images = () => nodes().filter((n) => n.type === 'img');
  const button = (label = 'Publish') =>
    nodes().find((n) => n.props?.children === label && n.props.onClick);
  function load(image, overrides = {}) {
    image.props.onLoad({
      currentTarget: {
        naturalWidth: image.props.width,
        naturalHeight: image.props.height,
        getAttribute: () => image.props.src,
        ...overrides,
      },
    });
  }
  return { review, props, confirmations, render, nodes, images, button, load };
}

test('native review is deeply immutable, browser-only, ordered, and absent from strict model tool results', () => {
  const review = makeReview(),
    result = withStudioNativeReview(
      { status: 'needs_confirmation', summary: 'Review in Chat.' },
      review,
    );
  assert.equal(studioNativeReview(result), review);
  assert.throws(() => {
    review.destinations[0].media[0].id = 'replaced';
  }, TypeError);
  assert.throws(() => {
    review.destinations[0].caption = 'Replaced';
  }, TypeError);
  const serial = { status: 'needs_confirmation', summary: 'Review in Chat.' };
  assert.deepEqual(JSON.parse(JSON.stringify(result)), serial);
  assert.deepEqual(studioToolResultSchema.parse(result), serial);
  const keys = studioReviewMediaKeys(review);
  assert.equal(new Set(keys).size, 4);
  assert.equal(studioReviewEvidence(review, []), undefined);
  assert.equal(studioReviewEvidence(review, keys.slice(1)), undefined);
  assert.equal(studioReviewEvidence(review, [...keys].reverse()), undefined);
  assert.equal(studioReviewEvidence(review, [...keys, keys[0]]), undefined);
  assert.ok(studioReviewEvidence(review, keys));
});

test('rendered confirmation contains prepared media in order, exact captions, human-readable destination identities and absolute timing', () => {
  const h = host(),
    tree = h.render(),
    html = renderToStaticMarkup(tree);
  const media = h.review.destinations.flatMap((row) => row.media),
    images = h.images();
  assert.equal(images.length, 4);
  assert.deepEqual(
    images.map((n) => n.props.src),
    media.map(studioReviewMediaUrl),
  );
  assert.deepEqual(
    images.map((n) => n.props.height),
    [1920, 1920, 1350, 1350],
  );
  for (const row of h.review.destinations) {
    assert.ok(html.includes(row.caption));
    assert.ok(html.includes(row.account.name));
    assert.ok(html.includes(row.account.username));
    assert.ok(html.includes(row.account.connectionName));
    assert.ok(html.includes(row.recipient.name));
    assert.ok(!html.includes(row.account.id));
    assert.ok(!html.includes(row.recipient.id));
    assert.ok(html.includes(row.timing.at));
    for (const m of row.media)
      assert.ok(html.includes(studioReviewMediaUrl(m)));
  }
  assert.match(html, /America\/Edmonton/);
  assert.match(html, /Prepared images in publishing order/);
  assert.match(html, /Loading prepared images/);
  assert.equal(h.button().props.disabled, true);
  h.button().props.onClick();
  assert.deepEqual(h.confirmations, []);
});

test('real review handlers require every prepared frame to load and bind confirmation to their order', () => {
  const h = host(),
    images = h.images();
  for (const image of images.slice(0, -1)) h.load(image);
  assert.equal(h.button().props.disabled, true);
  h.load(images.at(-1));
  assert.equal(h.button().props.disabled, false);
  h.button().props.onClick();
  assert.deepEqual(h.confirmations, [
    [
      h.review.operationId,
      {
        reviewId: h.review.id,
        mediaKeys: studioReviewMediaKeys(h.review),
      },
    ],
  ]);
});

test('failed, incorrectly sized, and wrong-source previews cannot confirm; retry resets readiness and stale Event remains blocked', () => {
  for (const failure of ['error', 'dimensions', 'source']) {
    const h = host(),
      images = h.images();
    images.forEach((n) => h.load(n));
    if (failure === 'error') images[1].props.onError();
    if (failure === 'dimensions') h.load(images[1], { naturalHeight: 1 });
    if (failure === 'source')
      h.load(images[1], {
        getAttribute: () => '/api/assets/a-different-frame',
      });
    assert.equal(h.button().props.disabled, true, failure);
    h.button().props.onClick();
    assert.deepEqual(h.confirmations, []);
    assert.match(
      renderToStaticMarkup(h.render()),
      /Every prepared image must load/,
    );
    h.button('Retry images').props.onClick();
    assert.equal(h.button().props.disabled, true);
    h.images().forEach((n) => h.load(n));
    assert.equal(h.button().props.disabled, false);
    h.props.revision++;
    assert.equal(h.button().props.disabled, true);
    h.button().props.onClick();
    assert.deepEqual(h.confirmations, []);
    assert.match(renderToStaticMarkup(h.render()), /The Event changed/);
  }
});
