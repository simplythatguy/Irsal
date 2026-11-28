import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { createContext, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReadCache } from '../lib/read-cache.ts';
import { imageDocument } from '../lib/image-design.ts';

// Exercise the real hooks, JSX and event handlers offline. This small hook host
// replaces React's scheduler and fullscreen DOM; it is not browser evidence.
const key = Symbol.for('irsal.test.session-image-hooks');
const contexts = new WeakMap();
const runtime = {
  current: null,
  createContext(value) {
    const context = createContext(value);
    contexts.set(context, value);
    return context;
  },
};
globalThis[key] = runtime;
const modules = [
  '/read-cache.tsx',
  '/poster.tsx',
  '/poster-fullscreen.tsx',
  '/social-preview.tsx',
];
registerHooks({
  resolve(specifier, context, next) {
    const owned = modules.some((suffix) => context.parentURL?.endsWith(suffix));
    if (specifier === 'react' && owned)
      return {
        url:
          'data:text/javascript,' +
          encodeURIComponent(`
          const runtime = globalThis[Symbol.for('irsal.test.session-image-hooks')];
          export const createContext = (...args) => runtime.createContext(...args);
          ${[
            'useState',
            'useEffect',
            'useRef',
            'useId',
            'useContext',
            'useCallback',
            'useSyncExternalStore',
          ]
            .map(
              (name) =>
                `export const ${name} = (...args) => runtime.current.${name}(...args);`,
            )
            .join('\n')}
        `),
        shortCircuit: true,
      };
    if (
      specifier === 'react-dom' &&
      context.parentURL?.endsWith('/poster-fullscreen.tsx')
    )
      return {
        url: 'data:text/javascript,export const createPortal = (children) => children;',
        shortCircuit: true,
      };
    if (
      specifier === 'embla-carousel-react' &&
      context.parentURL?.endsWith('/social-preview.tsx')
    )
      return {
        url: 'data:text/javascript,export default () => [() => {}, null];',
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
        source: 'export default { recovery: "poster-image-recovery" };',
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
const { useSessionImageState } =
  await import('../components/studio/read-cache.tsx');
const { Poster, PosterImageRecovery } =
  await import('../components/studio/poster.tsx');
const { PosterFullscreen } =
  await import('../components/studio/poster-fullscreen.tsx');
const { SharePreview } =
  await import('../components/studio/social-preview.tsx');

const source = (index = 1) =>
  `/api/assets/${index.toString().padStart(8, '0')}-1111-4111-a111-111111111111`;
const response = () => new Response(new Blob(['image'], { type: 'image/png' }));
const equalDeps = (a, b) =>
  a &&
  b &&
  a.length === b.length &&
  a.every((value, index) => Object.is(value, b[index]));
function host({ cache = new ReadCache(), recovery = false } = {}) {
  const slots = [];
  let cursor = 0;
  let effects = [];
  return {
    cache,
    recovery,
    useContext(context) {
      return contexts.get(context) === null ? this.cache : this.recovery;
    },
    useRef(value) {
      return (slots[cursor++] ??= { current: value });
    },
    useState(initial) {
      const index = cursor++;
      const state = (slots[index] ??= {
        value: typeof initial === 'function' ? initial() : initial,
      });
      return [
        state.value,
        (next) => {
          state.value = typeof next === 'function' ? next(state.value) : next;
        },
      ];
    },
    useId() {
      return (slots[cursor++] ??= 'poster-test');
    },
    useCallback(callback, deps) {
      const index = cursor++;
      if (!equalDeps(slots[index]?.deps, deps))
        slots[index] = { callback, deps };
      return slots[index].callback;
    },
    useEffect(effect, deps) {
      const index = cursor++;
      if (equalDeps(slots[index]?.deps, deps)) return;
      effects.push(() => {
        slots[index]?.cleanup?.();
        slots[index] = { deps, cleanup: effect() };
      });
    },
    useSyncExternalStore(_subscribe, snapshot) {
      return snapshot();
    },
    render(component, props) {
      cursor = 0;
      runtime.current = this;
      return component(props);
    },
    flush() {
      const pending = effects;
      effects = [];
      pending.forEach((effect) => effect());
    },
    dispose() {
      slots.forEach((slot) => slot?.cleanup?.());
      effects = [];
    },
  };
}
function descendants(node) {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(descendants);
  return [
    node,
    ...descendants(node.props?.render),
    ...descendants(node.props?.children),
  ];
}
const retryButton = (tree) =>
  descendants(tree).find(
    (node) => node.props?.['aria-label'] === 'Retry poster image',
  );
test.beforeEach((t) => {
  t.mock.method(globalThis, 'fetch', () => {
    throw new Error('Unexpected offline test request');
  });
});

test('Canvas failure binds an accessible GET-only Retry, clears the error while pending, and preserves SVG geometry', async (t) => {
  const cache = new ReadCache();
  let calls = 0;
  let finish;
  t.mock.method(globalThis, 'fetch', (url, options) => {
    assert.equal(url, source());
    assert.equal(options.method, 'GET');
    return ++calls === 1
      ? Promise.resolve(new Response('Unavailable', { status: 503 }))
      : new Promise((resolve) => {
          finish = resolve;
        });
  });
  const h = host({ cache, recovery: true });
  const props = {
    document: imageDocument(source(), 'portrait'),
    format: 'portrait',
  };
  const initial = h.render(Poster, props);
  h.flush();
  const initialHtml = renderToStaticMarkup(initial);
  assert.match(initialHtml, /aria-busy="true"/);
  assert.match(initialHtml, /#eae7e3/);
  assert.doesNotMatch(initialHtml, /Retry|loading-spinner|role="alert"/);
  await cache.images.prefetch(source());
  const failed = h.render(Poster, props);
  const html = renderToStaticMarkup(failed);
  assert.match(html, /role="alert">Poster unavailable/);
  assert.match(html, /aria-label="Retry poster image"/);
  assert.doesNotMatch(html, /aria-busy="true"|\/api\/assets\//);
  const viewBox = descendants(failed).find((node) => node.type === 'svg').props
    .viewBox;
  retryButton(failed).props.onClick();
  const retrying = h.render(Poster, props);
  assert.equal(retryButton(retrying).props.disabled, true);
  const retryHtml = renderToStaticMarkup(retrying);
  assert.match(retryHtml, /Retrying poster image/);
  assert.doesNotMatch(retryHtml, /Poster unavailable|role="alert"/);
  await Promise.resolve();
  finish(response());
  await cache.images.prefetch(source());
  const ready = h.render(Poster, props);
  assert.equal(
    descendants(ready).find((node) => node.type === 'svg').props.viewBox,
    viewBox,
  );
  assert.match(renderToStaticMarkup(ready), /blob:/);
  assert.doesNotMatch(
    renderToStaticMarkup(ready),
    /Poster unavailable|Retry poster image|aria-busy="true"/,
  );
  assert.equal(props.document.layers[0].src, source());
  assert.equal(calls, 2);
  h.dispose();
  cache.clear();
});

test('thumbnail failure has no nested Retry button or private URL, and uncached private reads fail closed without a session', async (t) => {
  t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('Denied', { status: 401 }),
  );
  const cache = new ReadCache();
  await cache.images.prefetch(source());
  const props = {
    document: imageDocument(source(), 'portrait'),
    format: 'portrait',
  };
  const h = host({ cache });
  const tree = h.render(Poster, props);
  const html = renderToStaticMarkup(
    createElement('button', { type: 'button' }, tree),
  );
  assert.equal((html.match(/<button/g) ?? []).length, 1);
  assert.match(html, /Poster unavailable/);
  assert.doesNotMatch(html, /\/api\/assets\//);
  const unscoped = host({ cache: null });
  assert.equal(unscoped.render(useSessionImageState, source()).status, 'error');
  assert.equal(unscoped.render(useSessionImageState, source()).url, undefined);
  assert.equal(
    unscoped.render(useSessionImageState, 'data:image/png;base64,aGVsbG8=').url,
    'data:image/png;base64,aGVsbG8=',
  );
  cache.clear();
});

test('the real image hook rejects previous-source, previous-account and released Retry handlers', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    return new Response('Denied', { status: 401 });
  });
  const cache = new ReadCache();
  const h = host({ cache });
  let state = h.render(useSessionImageState, source(1));
  h.flush();
  await cache.images.prefetch(source(1));
  state = h.render(useSessionImageState, source(1));
  const oldRetry = state.retry;
  const releaseOtherConsumer = cache.images.retain(source(1));
  h.render(useSessionImageState, source(2));
  h.flush();
  await cache.images.prefetch(source(2));
  const expected = calls;
  await oldRetry();
  assert.equal(
    calls,
    expected,
    'a retained old image must not keep an old hook handler live',
  );
  const sourceRetry = h.render(useSessionImageState, source(2)).retry;
  const nextAccount = new ReadCache();
  h.cache = nextAccount;
  cache.clear();
  h.render(useSessionImageState, source(2));
  h.flush();
  await nextAccount.images.prefetch(source(2));
  const accountCalls = calls;
  await sourceRetry();
  assert.equal(calls, accountCalls);
  const currentRetry = h.render(useSessionImageState, source(2)).retry;
  h.dispose();
  await currentRetry();
  assert.equal(calls, accountCalls);
  releaseOtherConsumer();
  nextAccount.clear();
});

test('the actual Share preview retries its own failed GET and coalesces repeated and shared retries', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, source());
    assert.equal(options.method, 'GET');
    return ++calls === 1
      ? new Response('Unavailable', { status: 503 })
      : response();
  });
  const cache = new ReadCache();
  const media = [
    {
      id: source().split('/').at(-1),
      kind: 'image',
      width: 1080,
      height: 1350,
    },
  ];
  const share = host({ cache });
  const tree = share.render(SharePreview, { media });
  const preview = descendants(tree).find(
    (node) => node.type?.name === 'PreviewImage',
  );
  assert.ok(preview, 'test the component actually used by Share');
  const h = host({ cache });
  h.render(preview.type, preview.props);
  h.flush();
  await cache.images.prefetch(source());
  const failed = h.render(preview.type, preview.props);
  assert.equal(failed.props['aria-busy'], undefined);
  assert.match(renderToStaticMarkup(failed), /Preview unavailable/);
  assert.doesNotMatch(renderToStaticMarkup(failed), /\/api\/assets\//);
  const retry = descendants(failed).find(
    (node) => node.props['aria-label'] === 'Retry preview image',
  );
  assert.ok(retry, 'Share must recover without a different mounted consumer');
  retry.props.onClick();
  retry.props.onClick();
  const pending = cache.images.retry(source());
  const retrying = h.render(preview.type, preview.props);
  assert.equal(retrying.props['aria-busy'], true);
  assert.equal(
    descendants(retrying).find(
      (node) => node.props['aria-label'] === 'Retry preview image',
    ).props.disabled,
    true,
  );
  assert.match(renderToStaticMarkup(retrying), /Retrying preview image/);
  assert.doesNotMatch(renderToStaticMarkup(retrying), /Preview unavailable/);
  await pending;
  const ready = h.render(preview.type, preview.props);
  const image = descendants(ready).find((node) => node.type === 'img');
  assert.equal(image.props.style.visibility, 'visible');
  assert.equal(ready.props['aria-busy'], undefined);
  assert.equal(calls, 2);
  h.dispose();
  cache.clear();
});

function fullscreenFixture(t, { native = false, recovery = true } = {}) {
  const hubs = new Map();
  const listen = (target) => {
    const rows = [];
    hubs.set(target, rows);
    target.addEventListener = (name, handler, capture = false) =>
      rows.push({ name, handler, capture });
    target.removeEventListener = (name, handler, capture = false) => {
      const index = rows.findIndex(
        (row) =>
          row.name === name &&
          row.handler === handler &&
          row.capture === capture,
      );
      if (index !== -1) rows.splice(index, 1);
    };
    return target;
  };
  const body = { matches: () => false };
  const shell = { inert: false };
  const document = listen({
    body,
    activeElement: body,
    fullscreenElement: null,
    querySelector: () => shell,
  });
  const root = listen({
    isConnected: true,
    contains: (element) => element === root || controls.includes(element),
    querySelectorAll: () => controls.filter((control) => !control.disabled),
  });
  const dispatch = (name, target, extra = {}) => {
    const event = {
      target,
      prevented: false,
      stopped: false,
      preventDefault() {
        this.prevented = true;
      },
      stopPropagation() {
        this.stopped = true;
      },
      ...extra,
    };
    const invoke = (owner, capture) => {
      for (const row of hubs.get(owner) ?? [])
        if (row.name === name && row.capture === capture) row.handler(event);
    };
    invoke(document, true);
    if (!event.stopped && root.contains(target)) invoke(root, false);
    if (!event.stopped) invoke(document, false);
    return event;
  };
  const control = () => ({
    disabled: false,
    isConnected: true,
    focusCalls: 0,
    matches(selector) {
      return selector === ':disabled' && this.disabled;
    },
    focus() {
      if (this.disabled || !this.isConnected) return;
      this.focusCalls++;
      document.activeElement = this;
      dispatch('focusin', this);
    },
  });
  const retry = control(),
    close = control(),
    opener = control(),
    outside = control();
  let controls = recovery ? [retry, close] : [close];
  let nextId = 0,
    closed = 0,
    exits = 0;
  const frames = new Map(),
    timers = new Map(),
    observers = [];
  const nativeClearTimeout = globalThis.clearTimeout;
  const h = host();
  t.after(() => h.dispose());
  const globals = {
    document,
    innerWidth: 1280,
    innerHeight: 800,
    window: listen({
      setTimeout(callback) {
        const id = ++nextId;
        timers.set(id, callback);
        return id;
      },
    }),
    clearTimeout: (id) => {
      if (!timers.delete(id)) nativeClearTimeout(id);
    },
    matchMedia: () => ({ matches: true }),
    requestAnimationFrame(callback) {
      const id = ++nextId;
      frames.set(id, callback);
      return id;
    },
    cancelAnimationFrame: (id) => frames.delete(id),
    MutationObserver: class {
      constructor(callback) {
        this.callback = callback;
        this.active = false;
        observers.push(this);
      }
      observe(target, options) {
        this.active = true;
        this.target = target;
        this.options = options;
      }
      disconnect() {
        this.active = false;
      }
    },
  };
  for (const [name, value] of Object.entries(globals)) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, {
      configurable: true,
      writable: true,
      value,
    });
    t.after(() =>
      descriptor
        ? Object.defineProperty(globalThis, name, descriptor)
        : delete globalThis[name],
    );
  }
  document.exitFullscreen = async () => {
    exits++;
    document.fullscreenElement = null;
    dispatch('fullscreenchange', document);
  };
  if (native) document.fullscreenElement = root;
  const f = {
    h,
    document,
    shell,
    root,
    retry,
    close,
    opener,
    outside,
    observers,
    get closed() {
      return closed;
    },
    get exits() {
      return exits;
    },
    key(key, shiftKey = false) {
      return dispatch('keydown', document.activeElement, { key, shiftKey });
    },
    settle() {
      for (let i = 0; i < 6; i++) {
        const queued = [...frames.values()];
        frames.clear();
        queued.forEach((callback) => callback());
      }
      const queued = [...timers.values()];
      timers.clear();
      queued.forEach((callback) => callback());
    },
    mutate() {
      for (const observer of observers)
        if (observer.active) observer.callback([]);
    },
    commitPoster(tree) {
      const button = retryButton(tree);
      retry.disabled = !!button?.props.disabled;
      retry.isConnected = !!button;
      controls = button ? [retry, close] : [close];
      // Disabling/removing the focused node may move focus to BODY without focusin.
      if (document.activeElement === retry && (!button || retry.disabled))
        document.activeElement = body;
      f.mutate();
    },
    assertClean() {
      assert.equal(shell.inert, false);
      assert.ok([...hubs.values()].every((rows) => rows.length === 0));
      assert.ok(observers.every((observer) => !observer.active));
      assert.equal(frames.size, 0);
      assert.equal(timers.size, 0);
    },
  };
  const tree = h.render(PosterFullscreen, {
    poster: {
      canvas: {
        document: imageDocument(source(), 'portrait'),
        format: 'portrait',
      },
      source: {
        isConnected: true,
        getBoundingClientRect: () => ({
          left: 10,
          top: 20,
          width: 400,
          height: 500,
        }),
      },
      frame: { left: 10, top: 20, width: 400, height: 500 },
      trigger: opener,
    },
    container: { current: root },
    reduceMotion: true,
    onClose() {
      closed++;
      h.dispose();
      root.isConnected = false;
    },
  });
  descendants(tree).find(
    (node) => node.props?.['aria-label'] === 'Minimize poster',
  ).props.ref.current = close;
  assert.equal(
    descendants(tree).find((node) => node.type === PosterImageRecovery).props
      .value,
    true,
  );
  h.flush();
  assert.equal(document.activeElement, close);
  assert.equal(shell.inert, true);
  return f;
}

test('fullscreen Tab and Shift+Tab retain keyboard ownership when Retry is disabled or focus is on BODY', (t) => {
  const f = fullscreenFixture(t);
  for (const [shift, target] of [
    [false, f.retry],
    [false, f.close],
    [true, f.retry],
    [true, f.close],
  ]) {
    const event = f.key('Tab', shift);
    assert.equal(event.prevented, true);
    assert.equal(event.stopped, true);
    assert.equal(f.document.activeElement, target);
  }
  for (const shift of [false, true]) {
    f.document.activeElement = f.document.body;
    assert.equal(f.key('Tab', shift).prevented, true);
    assert.equal(f.document.activeElement, shift ? f.close : f.retry);
  }
  f.retry.disabled = true;
  f.document.activeElement = f.document.body;
  f.mutate();
  assert.equal(f.document.activeElement, f.close);
  f.key('Tab');
  f.key('Tab', true);
  assert.equal(f.document.activeElement, f.close);
  f.outside.focus();
  assert.equal(f.document.activeElement, f.close);
  assert.equal(
    f.key('x').prevented,
    false,
    'ordinary keys are not global shortcuts',
  );
  f.h.dispose();
  f.assertClean();
  f.outside.focus();
  assert.equal(f.document.activeElement, f.outside);
  assert.equal(f.key('Escape').prevented, false);
});

test('fullscreen owns BODY Escape after the actual poster Retry pending-to-ready transition and returns opener focus', async (t) => {
  const cache = new ReadCache();
  let resolve,
    calls = 0;
  t.mock.method(globalThis, 'fetch', (url, options) => {
    assert.equal(url, source());
    assert.equal(options.method, 'GET');
    return ++calls === 1
      ? Promise.resolve(new Response('Unavailable', { status: 503 }))
      : new Promise((done, reject) => {
          resolve = done;
          options.signal.addEventListener(
            'abort',
            () => reject(Error('Aborted')),
            {
              once: true,
            },
          );
        });
  });
  const posterHost = host({ cache, recovery: true });
  t.after(() => {
    posterHost.dispose();
    cache.clear();
  });
  const props = {
    document: imageDocument(source(), 'portrait'),
    format: 'portrait',
  };
  posterHost.render(Poster, props);
  posterHost.flush();
  await cache.images.prefetch(source());
  const failed = posterHost.render(Poster, props);
  const f = fullscreenFixture(t);
  f.commitPoster(failed);
  f.retry.focus();
  retryButton(failed).props.onClick();
  const pending = posterHost.render(Poster, props);
  assert.equal(retryButton(pending).props.disabled, true);
  f.commitPoster(pending);
  assert.equal(f.document.activeElement, f.close);
  await Promise.resolve();
  resolve(response());
  await cache.images.prefetch(source());
  const ready = posterHost.render(Poster, props);
  assert.equal(retryButton(ready), undefined);
  assert.match(renderToStaticMarkup(ready), /blob:/);
  // Simulate removal before the observer delivery and dispatch on the reported BODY path.
  f.document.activeElement = f.retry;
  f.commitPoster(ready);
  assert.equal(f.document.activeElement, f.close);
  f.document.activeElement = f.document.body;
  const event = f.key('Escape');
  assert.equal(event.prevented, true);
  assert.equal(event.stopped, true);
  f.settle();
  assert.equal(f.closed, 1);
  assert.equal(
    f.exits,
    0,
    'the API fallback never exits a foreign fullscreen element',
  );
  assert.equal(f.document.activeElement, f.opener);
  assert.equal(calls, 2);
  f.assertClean();
  for (const observer of f.observers) observer.callback([]);
  assert.equal(
    f.document.activeElement,
    f.opener,
    'late focus recovery cannot steal return focus',
  );
  posterHost.dispose();
  cache.clear();
});

for (const native of [false, true]) {
  test(`preloaded fullscreen Escape closes normally in ${native ? 'native API' : 'fallback'} mode`, (t) => {
    const f = fullscreenFixture(t, { native, recovery: false });
    f.key('Escape');
    f.settle();
    assert.equal(f.closed, 1);
    assert.equal(f.exits, native ? 1 : 0);
    assert.equal(f.document.activeElement, f.opener);
    f.assertClean();
  });
}

test('fullscreen unmount cancels pending exit work and releases keyboard, inertness and focus recovery', (t) => {
  const f = fullscreenFixture(t);
  f.key('Escape');
  f.h.dispose();
  f.root.isConnected = false;
  f.outside.focus();
  for (const observer of f.observers) observer.callback([]);
  f.settle();
  assert.equal(f.closed, 0);
  assert.equal(f.opener.focusCalls, 0);
  assert.equal(f.document.activeElement, f.outside);
  f.assertClean();
});
