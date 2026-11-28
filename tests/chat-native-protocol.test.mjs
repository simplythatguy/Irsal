import test from 'node:test';
import assert from 'node:assert/strict';
import { blankCampaign } from '../lib/document.ts';
import { runStudioAgent } from '../lib/studio-agent.ts';
import { STUDIO_CLIENT_TOOLS, studioToolSchemas } from '../lib/studio-tools.ts';
import {
  parseStudioTool,
  studioResponseTools,
} from '../lib/studio-tools-server.ts';

const eventId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const organizationId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const event = () => ({
  ...blankCampaign('Book club', organizationId),
  id: eventId,
  revision: 2,
  messages: [{ id: 'user-turn', role: 'user', text: 'Archive this event' }],
});
const env = {
  OPENAI_API_KEY: 'fixture',
  WORKOS_COOKIE_PASSWORD:
    'a-test-only-secret-that-is-longer-than-32-characters',
};
const input = {
  kind: 'start',
  eventId,
  revision: 2,
  userMessageId: 'user-turn',
  capabilities: STUDIO_CLIENT_TOOLS,
};
const call = (name, args) =>
  Response.json({
    status: 'completed',
    output: [
      {
        type: 'function_call',
        id: 'fc-one',
        call_id: 'call-one',
        name,
        arguments: JSON.stringify(args),
      },
    ],
  });
function assertStrict(schema) {
  if (!schema || typeof schema !== 'object') return;
  if (
    schema.type === 'object' ||
    (Array.isArray(schema.type) && schema.type.includes('object'))
  ) {
    assert.equal(schema.additionalProperties, false);
    assert.deepEqual(
      [...schema.required].sort((a, b) => a.localeCompare(b)),
      Object.keys(schema.properties).sort((a, b) => a.localeCompare(b)),
    );
  }
  for (const value of Object.values(schema))
    if (Array.isArray(value)) value.forEach(assertStrict);
    else if (value && typeof value === 'object') assertStrict(value);
}

test('all catalog schemas are real strict Responses tools, with nullable omissions restored and explicit no-team retained', async () => {
  const tools = studioResponseTools(STUDIO_CLIENT_TOOLS);
  for (const tool of tools) {
    assert.equal(tool.strict, true);
    assertStrict(tool.parameters);
  }
  const schema = tools.find(
    (tool) => tool.name === 'manage_workspace',
  ).parameters;
  const args = Object.fromEntries(
    Object.keys(schema.properties).map((key) => [key, null]),
  );
  args.action = 'assign_event';
  args.assignment = { organizationId, teamId: null };
  assert.deepEqual(
    parseStudioTool('manage_workspace', JSON.stringify(args)).args,
    { action: 'assign_event', assignment: { organizationId, teamId: null } },
  );
  const response = await runStudioAgent(input, {
    ownerId: 'owner',
    event: event(),
    env,
    request: async (_url, init) => {
      const request = JSON.parse(init.body);
      assert.equal(request.parallel_tool_calls, false);
      request.tools.forEach((tool) => assertStrict(tool.parameters));
      assert.ok(request.tools.some((tool) => tool.name === 'read_library'));
      return call('manage_workspace', args);
    },
  });
  assert.equal(response.status, 'command');
  assert.equal(response.command.args.assignment.teamId, null);
  assert.equal(response.command.requiresConfirmation, false);
  const soundSchema = tools.find(
    (tool) => tool.name === 'manage_library',
  ).parameters;
  const audio = Object.fromEntries(
    Object.keys(
      soundSchema.properties.audio.anyOf?.find((s) => s.properties)
        ?.properties ?? soundSchema.properties.audio.properties,
    ).map((key) => [key, null]),
  );
  Object.assign(audio, {
    accountId: 'tiktok-owned',
    soundId: '123',
    favorite: false,
  });
  const parsed = parseStudioTool(
    'manage_library',
    JSON.stringify({
      action: 'favorite_audio',
      targetId: null,
      place: null,
      audio,
    }),
  );
  assert.deepEqual(parsed.args, {
    action: 'favorite_audio',
    audio: { accountId: 'tiktok-owned', soundId: '123', favorite: false },
  });
  assert.equal(
    studioToolSchemas.act_monitoring.safeParse({
      action: 'pin_comment',
      targetId: 'opaque',
      text: null,
    }).success,
    false,
  );
  assert.equal(
    studioToolSchemas.settings_choice.safeParse({
      section: 'event',
      key: 'email',
      value: 'bad',
    }).success,
    false,
  );
  assert.equal(
    studioToolSchemas.manage_workspace.safeParse({
      action: 'event_branding',
      branding: { mode: 'set', logoUrl: 'https://example.test/image' },
    }).success,
    false,
  );
});

test('confirmation flags are limited to destructive actions; native grants and security fields cannot enter family arguments', async () => {
  for (const [tool, args, confirmation] of [
    ['update_event', { name: 'New title' }, false],
    [
      'manage_workspace',
      { action: 'create_organization', name: 'Library' },
      false,
    ],
    ['manage_workspace', { action: 'archive_event' }, true],
    [
      'manage_workspace',
      { action: 'restore_event', targetId: organizationId },
      false,
    ],
    [
      'manage_library',
      {
        action: 'favorite_audio',
        audio: { accountId: 'owned', soundId: '123', favorite: true },
      },
      false,
    ],
    [
      'manage_library',
      { action: 'delete_place', targetId: organizationId },
      true,
    ],
    [
      'manage_posters',
      {
        action: 'download',
        canvasIds: ['main'],
        name: null,
        groupId: null,
        downloadFormat: 'svg',
      },
      false,
    ],
  ]) {
    const reply = await runStudioAgent(input, {
      ownerId: 'owner',
      event: event(),
      env,
      request: async () => call(tool, args),
    });
    assert.equal(
      reply.command.requiresConfirmation,
      confirmation,
      JSON.stringify([tool, args]),
    );
  }
  for (const action of [
    'reply_comment',
    'unlike_comment',
    'hide_comment',
    'delete_comment',
  ])
    assert.equal(
      studioToolSchemas.act_monitoring.safeParse({
        action,
        targetId: 'opaque',
        text: null,
        token: 'forged',
      }).success,
      false,
    );
  assert.equal(
    studioToolSchemas.manage_library.safeParse({
      action: 'set_audio',
      audio: { accountId: 'x', mode: 'sound', soundId: '1', trimStart: 10 },
    }).success,
    false,
  );
});

test('only a confirmed signed current-event archive can finish after archive, without another Responses request', async () => {
  const reply = await runStudioAgent(input, {
    ownerId: 'owner',
    event: event(),
    env,
    request: async () => call('manage_workspace', { action: 'archive_event' }),
  });
  const saved = { ...event(), revision: 3, archived: true };
  const resume = {
    kind: 'resume',
    eventId,
    revision: 3,
    continuation: reply.continuation,
    operationId: reply.command.operationId,
    confirmed: true,
    result: { status: 'completed', summary: 'Archived.' },
  };
  const noModel = () => {
    throw Error(
      'No provider continuation is allowed after current-event archive',
    );
  };
  const output = await runStudioAgent(resume, {
    ownerId: 'owner',
    event: saved,
    env,
    request: noModel,
  });
  assert.equal(output.status, 'completed');
  assert.match(output.text, /Archived Book club/);
  await assert.rejects(
    runStudioAgent(
      { ...resume, confirmed: false },
      { ownerId: 'owner', event: saved, env, request: noModel },
    ),
    /confirmation/,
  );
  await assert.rejects(
    runStudioAgent(resume, {
      ownerId: 'foreign',
      event: saved,
      env,
      request: noModel,
    }),
    /belongs/,
  );
  const unrelated = await runStudioAgent(input, {
    ownerId: 'owner',
    event: event(),
    env,
    request: async () => call('update_event', { name: 'Renamed' }),
  });
  await assert.rejects(
    runStudioAgent(
      {
        ...resume,
        continuation: unrelated.continuation,
        operationId: unrelated.command.operationId,
      },
      { ownerId: 'owner', event: saved, env, request: noModel },
    ),
    /only finish/,
  );
});

test('archived starts allow only reads and current-event restoration; other targets and all other tools fail closed', async () => {
  const archived = { ...event(), archived: true };
  const restore = await runStudioAgent(input, {
    ownerId: 'owner',
    event: archived,
    env,
    request: async (_url, init) => {
      const body = JSON.parse(init.body);
      assert.deepEqual(
        body.tools.map((tool) => tool.name),
        ['read_event', 'manage_workspace'],
      );
      assert.equal(
        body.tools[1].parameters.properties.action.const,
        'restore_event',
      );
      assert.deepEqual(Object.keys(body.tools[1].parameters.properties), [
        'action',
        'targetId',
      ]);
      return call('manage_workspace', {
        action: 'restore_event',
        targetId: eventId,
      });
    },
  });
  const resume = {
    kind: 'resume',
    eventId,
    revision: 3,
    continuation: restore.continuation,
    operationId: restore.command.operationId,
    result: { status: 'completed', summary: 'Restored.' },
  };
  const noModel = () => {
    throw Error('Native restoration should finish without another model call');
  };
  const done = await runStudioAgent(resume, {
    ownerId: 'owner',
    event: { ...archived, archived: false, revision: 3 },
    env,
    request: noModel,
  });
  assert.equal(done.text, 'Restored Book club.');
  await assert.rejects(
    runStudioAgent(
      { ...resume, revision: 2 },
      { ownerId: 'owner', event: archived, env, request: noModel },
    ),
    /not been saved/,
  );
  await assert.rejects(
    runStudioAgent(resume, {
      ownerId: 'foreign',
      event: { ...archived, archived: false, revision: 3 },
      env,
      request: noModel,
    }),
    /belongs/,
  );
  for (const [tool, args] of [
    [
      'generate_poster',
      {
        mode: 'new',
        instruction: 'generate',
        sourceCanvasId: null,
        format: null,
      },
    ],
    [
      'submit_share',
      {
        draftId: eventId,
        action: 'publish',
        scheduledAt: null,
        timeZone: null,
      },
    ],
    ['settings_choice', { section: 'appearance', key: 'theme', value: 'dark' }],
    ['read_library', { section: 'places' }],
  ])
    await assert.rejects(
      runStudioAgent(input, {
        ownerId: 'owner',
        event: archived,
        env,
        request: async () => call(tool, args),
      }),
      /unavailable/,
    );
  for (const args of [
    { action: 'restore_event', targetId: organizationId },
    { action: 'rename_organization', targetId: organizationId, name: 'Bad' },
    { action: 'restore_event', name: 'Injected edit' },
  ]) {
    let requests = 0;
    const output = await runStudioAgent(input, {
      ownerId: 'owner',
      event: archived,
      env,
      request: async () =>
        ++requests === 1
          ? call('manage_workspace', args)
          : Response.json({
              status: 'completed',
              output: [
                {
                  type: 'message',
                  content: [
                    {
                      type: 'output_text',
                      text: 'Restore the current event first.',
                    },
                  ],
                },
              ],
            }),
    });
    assert.equal(output.status, 'completed');
    assert.equal(requests, 2);
  }
});
