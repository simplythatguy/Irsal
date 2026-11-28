import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { Miniflare } from 'miniflare';
import { PNG } from 'pngjs/browser.js';

test('Sunburst generation and edits handle downloads and transparent logo padding in Workers without following redirects', async () => {
  const bundled = await build({
    configFile: false,
    envDir: false,
    logLevel: 'silent',
    build: {
      write: false,
      minify: false,
      lib: {
        entry: fileURLToPath(
          new URL('./fixtures/runware-worker.ts', import.meta.url),
        ),
        formats: ['es'],
      },
    },
  });
  const output = (Array.isArray(bundled) ? bundled : [bundled])
    .flatMap((result) => result.output)
    .find((file) => file.type === 'chunk');
  assert.ok(output);
  const bytes = Buffer.concat([
    Buffer.from([255, 216, 255, 224, 0, 16, 74, 70, 73, 70]),
    Buffer.alloc(200000, 1),
  ]);
  const calls = [];
  let redirect = false;
  let temporaryFailure = false;
  let lostSubmissionResponse = false;
  let archivedTask;
  const worker = new Miniflare({
    modules: true,
    script: output.code,
    compatibilityDate: '2026-05-15',
    compatibilityFlags: ['nodejs_compat'],
    outboundService: async (request) => {
      calls.push(request.url);
      if (request.url === 'https://api.runware.ai/v1') {
        const [task] = await request.json();
        if (task.taskType === 'getTaskDetails') {
          assert.equal(task.taskUUID, archivedTask.taskUUID);
          return Response.json({
            data: [
              {
                taskType: 'getTaskDetails',
                taskUUID: task.taskUUID,
                response: {
                  data: [
                    {
                      taskType: 'imageInference',
                      taskUUID: task.taskUUID,
                      imageUUID: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
                      imageURL: 'https://im.runware.ai/result.jpg',
                    },
                  ],
                },
              },
            ],
          });
        }
        assert.match(task.model, /^openai:gpt-image@2\.5-sunburst$/);
        assert.equal(task.outputType, 'URL');
        if (
          task.inputs?.referenceImages?.[0]?.startsWith(
            'data:image/png;base64,',
          )
        ) {
          const encoded = task.inputs.referenceImages[0].split(',')[1];
          const logo = PNG.sync.read(Buffer.from(encoded, 'base64'));
          assert.deepEqual([logo.width, logo.height], [128, 128]);
          assert.deepEqual(
            [...logo.data.subarray(8 * 128 * 4, 8 * 128 * 4 + 4)],
            [255, 69, 0, 255],
          );
        }
        if (lostSubmissionResponse) {
          lostSubmissionResponse = false;
          archivedTask = task;
          return new Response('Interrupted upstream response', { status: 502 });
        }
        return Response.json({
          data: [
            {
              taskType: 'imageInference',
              taskUUID: task.taskUUID,
              imageUUID: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
              imageURL: 'https://im.runware.ai/result.jpg',
            },
          ],
        });
      }
      assert.equal(request.url, 'https://im.runware.ai/result.jpg');
      assert.equal(request.headers.get('authorization'), null);
      if (temporaryFailure) {
        temporaryFailure = false;
        return new Response('Temporary CDN failure', { status: 503 });
      }
      return redirect
        ? new Response(null, {
            status: 302,
            headers: { location: 'https://foreign.test/private' },
          })
        : new Response(bytes, { headers: { 'content-type': 'image/jpeg' } });
    },
  });
  try {
    for (const path of ['/new', '/edit', '/small-logo']) {
      calls.length = 0;
      const response = await worker.dispatchFetch('http://worker.test' + path);
      const result = await response.json();
      assert.equal(response.status, 200, JSON.stringify(result));
      assert.equal(result.mimeType, 'image/jpeg');
      assert.equal(
        result.diagnostics.adjustedReferences,
        path === '/small-logo' ? 1 : 0,
      );
      assert.deepEqual(Buffer.from(result.data, 'base64'), bytes);
      assert.equal(calls.length, 2);
      assert.equal(JSON.stringify(result).includes('im.runware.ai'), false);
    }
    calls.length = 0;
    temporaryFailure = true;
    const recovered = await worker.dispatchFetch('http://worker.test/new');
    assert.equal(recovered.status, 200);
    const recoveredImage = await recovered.json();
    assert.equal(recoveredImage.diagnostics.downloadAttempts, 2);
    assert.deepEqual(calls, [
      'https://api.runware.ai/v1',
      'https://im.runware.ai/result.jpg',
      'https://im.runware.ai/result.jpg',
    ]);
    calls.length = 0;
    lostSubmissionResponse = true;
    const reconciled = await worker.dispatchFetch('http://worker.test/new');
    const reconciledImage = await reconciled.json();
    assert.equal(reconciled.status, 200, JSON.stringify(reconciledImage));
    assert.equal(reconciledImage.diagnostics.recoverySucceeded, true);
    assert.deepEqual(calls, [
      'https://api.runware.ai/v1',
      'https://api.runware.ai/v1',
      'https://im.runware.ai/result.jpg',
    ]);
    calls.length = 0;
    redirect = true;
    const response = await worker.dispatchFetch('http://worker.test/new');
    assert.equal(response.status, 502);
    assert.deepEqual(calls, [
      'https://api.runware.ai/v1',
      'https://im.runware.ai/result.jpg',
    ]);
  } finally {
    await worker.dispose();
  }
});
