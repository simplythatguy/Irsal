import test from 'node:test';
import assert from 'node:assert/strict';
import { ReadCache } from '../lib/read-cache.ts';
import {
  button,
  deferred,
  hookHost,
  loadModule,
  nodes,
  textOf,
  ui,
} from './fixtures/read-state-harness.mjs';

function fixture() {
  const cache = new ReadCache(1),
    writes = [];
  let response = async (payload) => ({
    requestId: payload.requestId,
    status: 'unconfirmed',
    error: 'Delivery is unconfirmed.',
  });
  const comment = {
    id: 'comment-a',
    actions: {
      token: 'signed-original',
      reply: true,
      like: true,
      hide: false,
      remove: false,
    },
  };
  function mount({
    deliveryId = 'delivery-a',
    selected = comment,
    session = cache,
  } = {}) {
    const host = hookHost();
    const { CommentActions } = loadModule(
      'components/studio/social-post-comments.tsx',
      {
        ...ui,
        react: host.hooks,
        'next/image': { default: 'Image' },
        '@/lib/social-operation-client': {
          socialWrite: (url, payload, method, checking) => {
            writes.push({
              url,
              payload: structuredClone(payload),
              method,
              checking,
            });
            return response(payload);
          },
        },
        '@/lib/client': {
          api() {
            throw Error('Real transport forbidden');
          },
        },
        '@/lib/social-contract': { commentsUnavailable: () => null },
        './social-video': { SocialVideo: 'SocialVideo' },
        './read-placeholder': { ReadPlaceholder: 'ReadPlaceholder' },
        './read-cache': { useReadCache: () => session },
      },
      ['CommentActions'],
    );
    host.render(() =>
      CommentActions({ comment: selected, deliveryId, onReload() {} }),
    );
    return host;
  }
  return {
    cache,
    writes,
    comment,
    mount,
    respond: (next) => {
      response = next;
    },
  };
}
const textarea = (host) =>
  nodes(host.output).find((node) => node.type === 'textarea');
async function writeReply(host, text = 'Thanks for joining us.') {
  button(host.output, 'Reply').props.onClick();
  await host.flush();
  textarea(host).props.onChange({ target: { value: text } });
  await host.flush();
}
async function sendReply(host) {
  await button(host.output, 'Send reply').props.onClick();
  await host.flush();
}

test('an uncertain comment reply restores its exact attempt and checks only after an explicit click', async () => {
  const f = fixture(),
    first = f.mount();
  await writeReply(first);
  await sendReply(first);
  assert.match(textOf(first.output), /Check action/);
  first.unmount();
  f.cache.remember('one', 1);
  f.cache.remember('two', 2);
  const reopened = f.mount({
    selected: {
      ...f.comment,
      actions: { ...f.comment.actions, token: 'signed-new-read' },
    },
  });
  await reopened.flush();
  assert.equal(f.writes.length, 1, 'remount must never automatically resend');
  assert.match(textOf(reopened.output), /Check action/);
  assert.match(textOf(reopened.output), /This action has not been confirmed/);
  assert.equal(textarea(reopened).props.value, 'Thanks for joining us.');
  assert.equal(textarea(reopened).props.disabled, true);
  f.respond(async (payload) => ({
    requestId: payload.requestId,
    status: 'accepted',
    error: null,
  }));
  await button(reopened.output, 'Check action').props.onClick();
  await reopened.flush();
  assert.equal(f.writes.length, 2);
  assert.deepEqual(f.writes[1].payload, f.writes[0].payload);
  assert.equal(f.writes[1].checking, true);
  reopened.unmount();
  const completed = f.mount();
  assert.doesNotMatch(textOf(completed.output), /Check action/);
  assert.equal(textarea(completed), undefined);
  completed.unmount();
});

test('unsent comment drafts survive dismissal without leaking into another delivery, comment or session', async () => {
  const f = fixture(),
    first = f.mount();
  await writeReply(first, 'A retained draft');
  first.unmount();
  const reopened = f.mount();
  assert.equal(textarea(reopened).props.value, 'A retained draft');
  reopened.unmount();
  for (const scope of [
    { deliveryId: 'delivery-b' },
    { selected: { ...f.comment, id: 'comment-b' } },
    { session: new ReadCache() },
  ]) {
    const other = f.mount(scope);
    assert.equal(textarea(other), undefined);
    assert.doesNotMatch(textOf(other.output), /Check action/);
    other.unmount();
  }
  assert.equal(f.writes.length, 0);
});

test('a network failure retains the exact comment attempt after remount', async () => {
  const f = fixture(),
    first = f.mount();
  f.respond(async () => {
    throw Error('Connection lost');
  });
  await writeReply(first);
  await sendReply(first);
  first.unmount();
  const reopened = f.mount();
  assert.match(textOf(reopened.output), /Check action/);
  f.respond(async (payload) => ({
    requestId: payload.requestId,
    status: 'unconfirmed',
    error: 'Still checking',
  }));
  await button(reopened.output, 'Check action').props.onClick();
  await reopened.flush();
  assert.deepEqual(f.writes[1].payload, f.writes[0].payload);
  assert.equal(f.writes[1].checking, true);
  reopened.unmount();
});

test('a terminal failure releases the attempt while retaining the editable reply', async () => {
  const f = fixture(),
    first = f.mount();
  f.respond(async (payload) => ({
    requestId: payload.requestId,
    status: 'failed',
    error: 'Explicit rejection',
  }));
  await writeReply(first);
  await sendReply(first);
  first.unmount();
  const reopened = f.mount();
  assert.doesNotMatch(textOf(reopened.output), /Check action/);
  assert.equal(textarea(reopened).props.value, 'Thanks for joining us.');
  assert.equal(textarea(reopened).props.disabled, false);
  assert.match(textOf(reopened.output), /Explicit rejection/);
  reopened.unmount();
});

test('an accepted response after dismissal clears its retained attempt', async () => {
  const f = fixture(),
    pending = deferred(),
    first = f.mount();
  f.respond(() => pending.promise);
  await writeReply(first);
  button(first.output, 'Send reply').props.onClick();
  first.unmount();
  pending.resolve({
    requestId: f.writes[0].payload.requestId,
    status: 'accepted',
    error: null,
  });
  await first.flush();
  const reopened = f.mount();
  assert.doesNotMatch(textOf(reopened.output), /Check action/);
  assert.equal(textarea(reopened), undefined);
  reopened.unmount();
});

test('a late response for an old attempt cannot clear a newer retained reply', async () => {
  const f = fixture(),
    original = deferred(),
    first = f.mount();
  f.respond(() => original.promise);
  await writeReply(first, 'Original reply');
  button(first.output, 'Send reply').props.onClick();
  first.unmount();
  const reopened = f.mount();
  f.respond(async (payload) => ({
    requestId: payload.requestId,
    status: 'accepted',
    error: null,
  }));
  await button(reopened.output, 'Check action').props.onClick();
  await reopened.flush();
  await writeReply(reopened, 'A newer reply');
  f.respond(async (payload) => ({
    requestId: payload.requestId,
    status: 'unconfirmed',
    error: 'Still checking',
  }));
  await sendReply(reopened);
  const newer = f.writes.at(-1).payload;
  assert.notEqual(newer.requestId, f.writes[0].payload.requestId);
  original.resolve({
    requestId: f.writes[0].payload.requestId,
    status: 'accepted',
    error: null,
  });
  await first.flush();
  reopened.unmount();
  const restored = f.mount();
  assert.equal(textarea(restored).props.value, 'A newer reply');
  assert.match(textOf(restored.output), /Check action/);
  await button(restored.output, 'Check action').props.onClick();
  await restored.flush();
  assert.deepEqual(f.writes.at(-1).payload, newer);
  assert.equal(f.writes.at(-1).checking, true);
  restored.unmount();
});

test('an uncertain moderation attempt remains checkable when current capabilities disappear', async () => {
  const f = fixture(),
    first = f.mount();
  await button(first.output, 'Like').props.onClick();
  await first.flush();
  first.unmount();
  const reopened = f.mount({ selected: { ...f.comment, actions: undefined } });
  assert.match(textOf(reopened.output), /Check action/);
  await button(reopened.output, 'Check action').props.onClick();
  await reopened.flush();
  assert.deepEqual(f.writes[1].payload, f.writes[0].payload);
  assert.equal(f.writes[1].checking, true);
  reopened.unmount();
});

test('a mounted reopened comment reflects late settlement of its original request', async () => {
  const f = fixture(),
    original = deferred(),
    first = f.mount();
  f.respond(() => original.promise);
  await writeReply(first, 'Original reply');
  button(first.output, 'Send reply').props.onClick();
  first.unmount();
  const reopened = f.mount();
  assert.match(textOf(reopened.output), /Check action/);
  original.resolve({
    requestId: f.writes[0].payload.requestId,
    status: 'accepted',
    error: null,
  });
  await first.flush();
  await reopened.flush();
  assert.doesNotMatch(
    textOf(reopened.output),
    /Check action|not been confirmed/,
  );
  assert.equal(textarea(reopened), undefined);
  assert.equal(f.writes.length, 1);
  f.respond(async (payload) => ({
    requestId: payload.requestId,
    status: 'unconfirmed',
    error: 'Still checking',
  }));
  await writeReply(reopened, 'A new reply after acceptance');
  await sendReply(reopened);
  assert.notEqual(f.writes[1].payload.requestId, f.writes[0].payload.requestId);
  assert.equal(f.writes[1].payload.message, 'A new reply after acceptance');
  assert.equal(f.writes[1].checking, false);
  reopened.unmount();
});

test('a verified safe-to-edit rejection retains its feedback and editable text', async () => {
  const f = fixture(),
    first = f.mount();
  f.respond(async () => {
    throw Object.assign(Error('Write a valid reply.'), { safeToEdit: true });
  });
  await writeReply(first);
  await sendReply(first);
  first.unmount();
  const reopened = f.mount();
  assert.doesNotMatch(textOf(reopened.output), /Check action/);
  assert.match(textOf(reopened.output), /Write a valid reply/);
  assert.equal(textarea(reopened).props.disabled, false);
  reopened.unmount();
});

test('an unexpected rejection retains the pending identity with a truthful fallback', async () => {
  const f = fixture(),
    first = f.mount();
  f.respond(async () => {
    throw 'Unexpected rejection';
  });
  await writeReply(first);
  await sendReply(first);
  first.unmount();
  const reopened = f.mount();
  assert.match(textOf(reopened.output), /The action could not be confirmed/);
  f.respond(async (payload) => ({
    requestId: payload.requestId,
    status: 'unconfirmed',
    error: null,
  }));
  await button(reopened.output, 'Check action').props.onClick();
  await reopened.flush();
  assert.deepEqual(f.writes[1].payload, f.writes[0].payload);
  assert.equal(f.writes[1].checking, true);
  reopened.unmount();
});
