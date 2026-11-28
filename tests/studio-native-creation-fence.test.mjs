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
const { reviewNative } = await import('../lib/studio-workspace-native.ts');
const eventId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const taskId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const command = (tool, args, userMessageId = 'turn') => ({
  tool,
  args,
  userMessageId,
  eventId,
  operationId: crypto.randomUUID(),
  revision: 1,
  requiresConfirmation: false,
});
const task = (targetId) =>
  command('manage_event_operations', {
    operation: {
      action: 'upsert_task',
      ...(targetId ? { targetId } : {}),
      fields: { title: 'Prepare the entrance' },
    },
  });
const organization = () =>
  command('manage_workspace', { action: 'create_organization', name: 'Books' });
function fixture() {
  const event = { ...blankCampaign(), id: eventId, revision: 1 };
  return {
    cache: new ReadCache(2),
    getCampaign: () => event,
    assertActive: () => {},
    change: () => assert.fail('No campaign mutation'),
    save: () => assert.fail('No campaign save'),
    refreshWorkspace: () => {},
  };
}
const options = { confirmed: false, signal: new AbortController().signal };
test('an ambiguous creation fences the authorizing turn across task and organization families', async () => {
  for (const order of [
    [task, organization],
    [organization, task],
  ]) {
    const context = fixture();
    let submissions = 0;
    const first = await reviewNative(
      order[0](),
      options,
      context,
      async () => ({
        summary: 'Create exact record',
        apply: async () => {
          submissions++;
          throw new Error('Acknowledgement lost after commit');
        },
      }),
    );
    assert.equal(first.status, 'failed');
    const second = await reviewNative(
      order[1](),
      options,
      context,
      async () => {
        submissions++;
        return {
          summary: 'Unexpected second creation',
          apply: async () => ({ status: 'completed', summary: 'Unexpected' }),
        };
      },
    );
    assert.equal(second.status, 'unavailable');
    assert.match(second.summary, /no further creations/);
    assert.equal(submissions, 1);
    const later = { ...order[1](), userMessageId: 'new-explicit-turn' };
    assert.equal(
      (
        await reviewNative(later, options, context, async () => ({
          summary: 'New authorized record',
          apply: async () => ({
            status: 'completed',
            summary: 'Saved new record',
          }),
        }))
      ).status,
      'completed',
    );
  }
});
test('existing task updates and confirmed successful creations remain usable after an attempted creation', async () => {
  const context = fixture();
  await reviewNative(organization(), options, context, async () => ({
    summary: 'Create exact organization',
    apply: async () => {
      throw new Error('Lost acknowledgement');
    },
  }));
  assert.equal(
    (
      await reviewNative(task(taskId), options, context, async () => ({
        summary: 'Update existing exact task',
        apply: async () => ({
          status: 'completed',
          summary: 'Updated existing task',
        }),
      }))
    ).status,
    'completed',
  );
  const successContext = fixture();
  assert.equal(
    (
      await reviewNative(task(), options, successContext, async () => ({
        summary: 'Create exact task',
        apply: async () => ({ status: 'completed', summary: 'Created task' }),
      }))
    ).status,
    'completed',
  );
  assert.equal(
    (
      await reviewNative(organization(), options, successContext, async () => ({
        summary: 'Create exact organization',
        apply: async () => ({
          status: 'completed',
          summary: 'Created organization',
        }),
      }))
    ).status,
    'completed',
  );
});
