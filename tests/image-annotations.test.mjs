import test from 'node:test';
import assert from 'node:assert/strict';
import { blankCampaign } from '../lib/document.ts';
import { imageDocument } from '../lib/image-design.ts';
import { canvasImageKey } from '../lib/image-comments.ts';
import { studioEventView } from '../lib/studio-tools-server.ts';
import { runStudioAgent } from '../lib/studio-agent.ts';

test('Chat reads point and region targets from the exact current poster only', () => {
  const document = imageDocument('/api/assets/private-current', 'portrait');
  const canvas = {
    id: 'poster-one',
    name: 'Poster',
    format: 'portrait',
    document,
  };
  const comment = {
    id: 'point-one',
    canvasId: canvas.id,
    sourceKey: canvasImageKey(canvas),
    point: { x: 0.25, y: 0.4 },
    text: 'Move this heading',
  };
  const event = {
    ...blankCampaign(),
    document,
    canvases: [canvas],
    activeCanvasId: canvas.id,
    imageComments: [
      comment,
      {
        ...comment,
        id: 'region-two',
        points: [
          { x: 0.1, y: 0.2 },
          { x: 0.6, y: 0.2 },
          { x: 0.6, y: 0.7 },
          { x: 0.1, y: 0.7 },
          { x: 0.1, y: 0.2 },
        ],
      },
      { ...comment, id: 'stale-image', sourceKey: 'previous-image' },
      { ...comment, id: 'missing-poster', canvasId: 'deleted-poster' },
    ],
  };
  const { comments } = studioEventView(event, 'comments');
  assert.deepEqual(comments, [
    {
      id: 'point-one',
      canvasId: canvas.id,
      number: 1,
      text: comment.text,
      target: 'point',
      normalizedLocation: { x: 0.25, y: 0.4 },
      imageMatchesCurrent: true,
    },
    {
      id: 'region-two',
      canvasId: canvas.id,
      number: 2,
      text: comment.text,
      target: 'region',
      normalizedLocation: {
        x: 0.1,
        y: 0.2,
        width: 0.5,
        height: 0.49999999999999994,
      },
      imageMatchesCurrent: true,
    },
  ]);
  const overview = studioEventView(event, 'overview');
  assert.equal(overview.queuedCommentCount, 2);
  assert.deepEqual(overview.queuedCommentCanvasIds, [canvas.id]);
  assert.doesNotMatch(
    JSON.stringify(studioEventView(event, 'all')),
    /private-current|previous-image|stale-image|deleted-poster/,
  );
});

test('Chat can read every queued selection on the last of twelve posters', () => {
  const canvases = Array.from({ length: 12 }, (_, index) => ({
    id: 'poster-' + index, name: 'Poster ' + index, format: 'portrait',
    document: imageDocument('/api/assets/private-' + index, 'portrait'),
  }));
  const event = {
    ...blankCampaign(), canvases, activeCanvasId: canvases[11].id, document: canvases[11].document,
    imageComments: canvases.flatMap((canvas) => Array.from({ length: 6 }, (_, index) => ({
      id: canvas.id + '-comment-' + index, canvasId: canvas.id,
      sourceKey: canvasImageKey(canvas), point: { x: 0.25, y: 0.4 }, text: 'Change ' + index,
    }))),
  };
  const { comments } = studioEventView(event, 'comments');
  assert.equal(comments.length, 72);
  assert.deepEqual(comments.filter((comment) => comment.canvasId === 'poster-11').map((comment) => comment.id), [
    'poster-11-comment-0', 'poster-11-comment-1', 'poster-11-comment-2',
    'poster-11-comment-3', 'poster-11-comment-4', 'poster-11-comment-5',
  ]);
});

test('the saved selection reaches the next Chat turn after read_event comments', async () => {
  const eventId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const messageId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const document = imageDocument('/api/assets/private-current', 'portrait');
  const canvas = {
    id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    name: 'Poster',
    format: 'portrait',
    document,
  };
  const event = {
    ...blankCampaign(),
    id: eventId,
    revision: 2,
    document,
    campaignId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
    canvases: [canvas],
    activeCanvasId: canvas.id,
    messages: [
      {
        id: messageId,
        role: 'user',
        text: 'Move the selected heading higher on my poster.',
      },
    ],
    imageComments: [
      {
        id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        canvasId: canvas.id,
        sourceKey: canvasImageKey(canvas),
        point: { x: 0.375, y: 0.5 },
        points: [
          { x: 0.125, y: 0.25 },
          { x: 0.625, y: 0.25 },
          { x: 0.625, y: 0.75 },
          { x: 0.125, y: 0.75 },
        ],
        text: 'Move this heading higher',
      },
    ],
  };
  let requests = 0;
  const reply = await runStudioAgent(
    {
      kind: 'start',
      eventId,
      revision: 2,
      userMessageId: messageId,
      activeCanvasId: canvas.id,
      capabilities: [],
    },
    {
      ownerId: 'fixture-owner',
      event,
      env: {
        OPENAI_API_KEY: 'fixture-key',
        WORKOS_COOKIE_PASSWORD:
          'fixture-cookie-secret-that-is-longer-than-32-characters',
      },
      request: async (_url, init) => {
        const body = JSON.parse(init.body);
        requests++;
        if (requests === 1) {
          assert.match(
            body.instructions,
            /read_event comments before deciding what to change/,
          );
          assert.match(
            body.instructions,
            /selection alone never authorizes generation/,
          );
          const overview = JSON.parse(
            body.input
              .find((item) => item.role === 'developer')
              .content.split('instructions: ')[1],
          );
          assert.equal(overview.queuedCommentCount, 1);
          assert.deepEqual(overview.queuedCommentCanvasIds, [canvas.id]);
          return Response.json({
            status: 'completed',
            output: [
              {
                type: 'function_call',
                name: 'read_event',
                arguments: JSON.stringify({ section: 'comments' }),
                call_id: 'read-selections',
                id: 'fc-read-selections',
              },
            ],
          });
        }
        const output = body.input.find(
          (item) => item.type === 'function_call_output',
        );
        const saved = JSON.parse(output.output).comments[0];
        assert.equal(saved.target, 'region');
        assert.deepEqual(saved.normalizedLocation, {
          x: 0.125,
          y: 0.25,
          width: 0.5,
          height: 0.5,
        });
        assert.equal(saved.imageMatchesCurrent, true);
        assert.equal(saved.canvasId, canvas.id);
        assert.doesNotMatch(init.body, /private-current/);
        return Response.json({
          status: 'completed',
          output: [
            {
              type: 'message',
              role: 'assistant',
              content: [
                {
                  type: 'output_text',
                  text: 'I can use your selected poster region.',
                },
              ],
            },
          ],
        });
      },
    },
  );
  assert.equal(reply.status, 'completed');
  assert.equal(requests, 2);
});
