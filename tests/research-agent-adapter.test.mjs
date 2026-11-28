import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';

registerHooks({
  resolve(specifier, context, next) {
    if (
      specifier.startsWith('.') &&
      !context.parentURL?.includes('/node_modules/') &&
      !extname(specifier)
    )
      return next(specifier + '.ts', context);
    return next(specifier, context);
  },
});
const { blankCampaign } = await import('../lib/document.ts');
const { ReadCache } = await import('../lib/read-cache.ts');
const {
  studioToolSchemas,
  studioCommandNeedsConfirmation,
  studioCommandLabel,
  STUDIO_CHILD_READ_TOOLS,
} = await import('../lib/studio-tools.ts');
const { parseStudioTool, studioResponseTools } =
  await import('../lib/studio-tools-server.ts');
const eventId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const userMessageId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const contact = {
  available: true,
  name: 'Fixture coordinator',
  phone: '+12025550123',
};
const searchResult = {
  text: 'The public venue page lists accessible event spaces.',
  sources: [{ title: 'Venue guide', url: 'https://example.org/venue' }],
  checkedAt: '2026-10-15T12:00:00.000Z',
};
const command = (tool, args = {}) => ({
  operationId: crypto.randomUUID(),
  eventId,
  revision: 2,
  userMessageId,
  requiresConfirmation: false,
  tool,
  args,
});
function fixture(t, respond = () => Response.json(searchResult)) {
  let event = {
    ...blankCampaign(),
    id: eventId,
    revision: 2,
    name: 'Private event name',
    messages: [
      { id: userMessageId, role: 'user', text: 'Private conversation' },
    ],
  };
  let active = true;
  const calls = [],
    opened = [];
  const controller = new AbortController();
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url, init });
    assert.ok(url.startsWith('/api/'), 'No external request in this test');
    if (url.startsWith('/api/designs/')) return Response.json(event);
    return respond(url, init);
  };
  t.after(() => {
    globalThis.fetch = original;
  });
  const context = {
    cache: new ReadCache(),
    getCampaign: () => event,
    assertActive: () => {
      if (!active) throw Error('Selected event changed');
    },
    change: () => assert.fail('No event mutation'),
    save: () => assert.fail('No event save'),
    refreshWorkspace: () => assert.fail('No workspace refresh'),
    openPhone: (uri) => opened.push(uri),
  };
  return {
    context,
    calls,
    opened,
    controller,
    options: { confirmed: false, signal: controller.signal },
    changeRevision: () => {
      event = { ...event, revision: event.revision + 1 };
    },
    deactivate: () => {
      active = false;
    },
  };
}
async function execute(...args) {
  const { executeResearchCommand } =
    await import('../lib/research-agent-adapter.ts');
  return executeResearchCommand(...args);
}

test('research tools accept only bounded public queries and a configured call target', () => {
  assert.ok(studioToolSchemas.search_web, 'Search must be a typed native tool');
  assert.deepEqual(
    parseStudioTool('search_web', '{"query":"  venue access  "}'),
    {
      tool: 'search_web',
      args: { query: 'venue access' },
    },
  );
  for (const args of [
    { query: '' },
    { query: 'x'.repeat(1001) },
    { query: 'venue', event: {} },
  ])
    assert.throws(() => parseStudioTool('search_web', JSON.stringify(args)));
  for (const args of [
    { phone: contact.phone },
    { url: 'tel:' + contact.phone },
    { person: contact.name },
  ])
    assert.throws(() => parseStudioTool('call_human', JSON.stringify(args)));
  assert.equal(studioCommandNeedsConfirmation(command('call_human')), true);
  assert.equal(
    studioCommandNeedsConfirmation(command('search_web', { query: 'venue' })),
    false,
  );
  assert.equal(studioCommandLabel(command('call_human')), 'Call a person');
  assert.ok(!STUDIO_CHILD_READ_TOOLS.includes('search_web'));
  assert.ok(!STUDIO_CHILD_READ_TOOLS.includes('call_human'));
  assert.deepEqual(
    studioResponseTools(['search_web', 'call_human']).map((tool) => tool.name),
    ['read_event', 'search_web', 'call_human'],
  );
});

test('search sends the exact public query and native scope only, exposes sources and deduplicates its operation', async (t) => {
  const f = fixture(t);
  const action = command('search_web', {
    query: '  accessible event venues  ',
  });
  const result = await execute(action, f.options, f.context);
  assert.equal(result.status, 'completed');
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].url, '/api/studio-agent/search');
  assert.equal(f.calls[0].init.method, 'POST');
  assert.equal(f.calls[0].init.signal, f.controller.signal);
  assert.deepEqual(JSON.parse(f.calls[0].init.body), {
    eventId,
    revision: 2,
    userMessageId,
    query: 'accessible event venues',
  });
  assert.deepEqual(result.data, searchResult);
  assert.match(
    result.summary,
    /\[Venue guide\]\(https:\/\/example.org\/venue\)/,
  );
  assert.deepEqual(await execute(action, f.options, f.context), result);
  assert.equal(
    f.calls.length,
    1,
    'Replaying an operation must not search again',
  );
  assert.equal(f.opened.length, 0);
});

test('search rejects unsafe source links and forged model arguments before exposing data', async (t) => {
  const f = fixture(t, () =>
    Response.json({
      ...searchResult,
      sources: [{ title: 'Unsafe', url: 'javascript:alert(1)' }],
    }),
  );
  const result = await execute(
    command('search_web', { query: 'venues' }),
    f.options,
    f.context,
  );
  assert.equal(result.status, 'failed');
  assert.equal(result.data, undefined);
  const forged = await execute(
    command('call_human', { phone: contact.phone }),
    f.options,
    f.context,
  );
  assert.equal(forged.status, 'failed');
  assert.equal(f.calls.length, 1);
  assert.deepEqual(f.opened, []);
});

test('a timed-out event-inspiration lookup preserves the final failure and cannot replay the search', async (t) => {
  const message =
    'The web search timed out before a verified result arrived. Try a narrower event question.';
  const f = fixture(t, () =>
    Response.json({ error: message }, { status: 504 }),
  );
  const action = command('search_web', {
    query:
      'Latest tech events in San Francisco to help me generate event-planning ideas',
  });
  const result = await execute(action, f.options, f.context);
  assert.deepEqual(result, { status: 'failed', summary: message });
  assert.deepEqual(await execute(action, f.options, f.context), result);
  assert.equal(f.calls.length, 1);
  assert.deepEqual(f.opened, []);
});

test('valid large research stays within the native result budget without cutting source links', async (t) => {
  const large = {
    ...searchResult,
    text: '"'.repeat(6000),
    sources: Array.from({ length: 6 }, (_, index) => ({
      title: '"'.repeat(120),
      url: 'https://example.org/' + '\u0100'.repeat(470) + index,
    })),
  };
  const f = fixture(t, () => Response.json(large));
  const result = await execute(
    command('search_web', { query: 'venues' }),
    f.options,
    f.context,
  );
  assert.equal(result.status, 'completed');
  assert.deepEqual(result.data.sources, large.sources);
  assert.ok(JSON.stringify(result).length <= 16000);
  assert.ok(result.summary.length <= 4000);
});

test('search rejects a response after abort, revision change or session change', async (t) => {
  for (const change of ['abort', 'revision', 'session']) {
    await t.test(change, async (t) => {
      const f = fixture(t, () => {
        if (change === 'abort') f.controller.abort();
        if (change === 'revision') f.changeRevision();
        if (change === 'session') f.deactivate();
        return Response.json(searchResult);
      });
      const result = await execute(
        command('search_web', { query: 'venues' }),
        f.options,
        f.context,
      );
      assert.equal(result.status, change === 'abort' ? 'cancelled' : 'failed');
      assert.equal(result.data, undefined);
      assert.deepEqual(f.opened, []);
    });
  }
});

test('call requires exact contact review and opens the calling app once after confirmation', async (t) => {
  const f = fixture(t, () => Response.json(contact));
  const action = command('call_human');
  const review = await execute(action, f.options, f.context);
  assert.equal(review.status, 'needs_confirmation');
  assert.match(review.summary, /Fixture coordinator/);
  assert.ok(review.summary.includes(contact.phone));
  assert.match(review.summary, /device.*calling app/i);
  assert.deepEqual(f.opened, []);
  assert.equal(f.calls[0].url, '/api/voice/handoff?eventId=' + eventId);
  const confirmed = { ...f.options, confirmed: true };
  const result = await execute(action, confirmed, f.context);
  assert.equal(result.status, 'completed');
  assert.match(result.summary, /calling app.*requested/i);
  assert.doesNotMatch(result.summary, /connected|transfer.*completed/i);
  assert.deepEqual(f.opened, ['tel:' + contact.phone]);
  assert.deepEqual(await execute(action, confirmed, f.context), result);
  assert.equal(f.opened.length, 1);
});

test('call cannot skip review and rejects a changed configured target', async (t) => {
  let current = contact;
  const f = fixture(t, () => Response.json(current));
  const bypass = await execute(
    command('call_human'),
    { ...f.options, confirmed: true },
    f.context,
  );
  assert.equal(bypass.status, 'failed');
  assert.equal(f.calls.length, 0);
  const action = command('call_human');
  assert.equal(
    (await execute(action, f.options, f.context)).status,
    'needs_confirmation',
  );
  current = { ...contact, phone: '+12025550124' };
  const changed = await execute(
    action,
    { ...f.options, confirmed: true },
    f.context,
  );
  assert.equal(changed.status, 'failed');
  assert.match(changed.summary, /changed|review/i);
  assert.deepEqual(f.opened, []);
});

test('simultaneous confirmations cannot request a second call', async (t) => {
  const f = fixture(t, () => Response.json(contact));
  const action = command('call_human');
  await execute(action, f.options, f.context);
  await Promise.all([
    execute(action, { ...f.options, confirmed: true }, f.context),
    execute(action, { ...f.options, confirmed: true }, f.context),
  ]);
  assert.deepEqual(f.opened, ['tel:' + contact.phone]);
});

test('aborting during the configured target recheck does not open the calling app', async (t) => {
  let reads = 0;
  const f = fixture(t, () => {
    if (++reads === 2) f.controller.abort();
    return Response.json(contact);
  });
  const action = command('call_human');
  await execute(action, f.options, f.context);
  const result = await execute(
    action,
    { ...f.options, confirmed: true },
    f.context,
  );
  assert.equal(result.status, 'cancelled');
  assert.deepEqual(f.opened, []);
});

test('missing configured contact is unavailable and never invents a number', async (t) => {
  const f = fixture(t, () =>
    Response.json({
      available: false,
      reason: 'No coordinator is configured.',
    }),
  );
  const result = await execute(command('call_human'), f.options, f.context);
  assert.equal(result.status, 'unavailable');
  assert.match(result.summary, /No coordinator is configured/);
  assert.deepEqual(f.opened, []);
});
