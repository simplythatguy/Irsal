import assert from 'node:assert/strict';
import test from 'node:test';
import { blankCampaign } from '../lib/document.ts';
import { canvasesFor } from '../lib/canvases.ts';
import { StudioAgentSession } from '../lib/studio-agent-client.ts';
import {
  deferred,
  eventId,
  operationId,
  posterEvent,
  studioFixture,
} from './fixtures/studio-generation-harness.mjs';

function chatFixture(text) {
  const f = studioFixture({
    ...blankCampaign('Untitled event', posterEvent().campaignId),
    id: eventId,
    revision: 1,
    composerDraft: text,
  });
  // Native save is a no-op when nothing changed. Retain the harness's deferred
  // persistence and draft adoption, without inventing a revision on each read.
  const save = f.scope.save;
  let persisted;
  f.scope.save = async () => {
    const key = JSON.stringify(f.current());
    if (key !== persisted) {
      await save();
      persisted = JSON.stringify(f.current());
    }
    return f.current();
  };
  Object.defineProperty(f.scope, 'activeCanvas', {
    get: () =>
      canvasesFor(f.current()).find(
        (canvas) => canvas.id === (f.current().activeCanvasId ?? 'main'),
      ),
  });
  f.exchanges = [];
  f.session = new StudioAgentSession(
    f.scope.agentOptions,
    (snapshot) => {
      f.scope.agent.busy = snapshot.busy;
    },
    async (_url, options) => {
      const input = JSON.parse(options.body);
      f.exchanges.push(input);
      if (input.kind === 'resume')
        return Response.json({
          status: 'completed',
          text: input.result.summary,
          canvasIds: [],
          backgroundWork: input.result.status === 'accepted',
        });
      return Response.json({
        status: 'command',
        continuation: 'offline-native-command',
        command: {
          eventId: input.eventId,
          revision: input.revision,
          userMessageId: input.userMessageId,
          operationId,
          tool: 'generate_poster',
          requiresConfirmation: false,
          args: {
            mode: 'new',
            instruction: f.current().messages.at(-1).text,
            sourceCanvasId: null,
            format: null,
          },
        },
      });
    },
  );
  f.scope.agent.send = f.session.send.bind(f.session);
  f.scope.agent.stop = f.session.stop.bind(f.session);
  return f;
}

for (const format of [false, true]) {
  test(`archiving during ${format ? 'format' : 'poster'} source save stops the first native submission`, async () => {
    const f = studioFixture();
    const gate = deferred();
    f.scope.saveGate = gate;
    f.scope.saveStarted = deferred();
    const work = format
      ? f.generateFormat(
          'square',
          'main',
          undefined,
          undefined,
          undefined,
          f.execution(),
        )
      : f.generate('Apply my comments.', false, f.execution());
    await f.scope.saveStarted.promise;
    f.scope.change((event) => ({ ...event, archived: true }));
    gate.resolve();
    await work;
    assert.equal(f.submissions.length, 0);
    assert.equal(f.current().archived, true);
    assert.ok(f.current().attachments.length);
    assert.ok(f.current().imageComments.length);
    assert.equal(f.results.at(-1).status, 'cancelled');
  });
}

test('empty and whitespace-only composer sends do not save, adopt or dispatch a draft', async () => {
  const f = chatFixture(' \n ');
  await f.sendAgentMessage();
  assert.deepEqual(f.exchanges, []);
  assert.deepEqual(f.saved, []);
});
