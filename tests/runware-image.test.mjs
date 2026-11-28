import test from 'node:test';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs/browser.js';
import {
  generateRunwareImage,
  RunwareImageError,
} from '../lib/runware-image.ts';
import {
  RUNWARE_SUNBURST_MODEL,
  openAIArtworkSize,
} from '../lib/image-provider.ts';

const config = {
  apiKey: 'private-fixture-key',
  model: RUNWARE_SUNBURST_MODEL,
  size: '928x1152',
};
const jpeg = Buffer.from([255, 216, 255, 224, 0, 16, 74, 70, 73, 70]).toString(
  'base64',
);
const png = (width, height) => {
  const pixels = Buffer.alloc(width * height * 4);
  pixels.set([255, 69, 0, 255], 0);
  return PNG.sync.write({ width, height, data: pixels }).toString('base64');
};
const image = (taskUUID, changes = {}) => ({
  taskType: 'imageInference',
  taskUUID,
  imageUUID: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
  imageBase64Data: jpeg,
  cost: 0.2,
  seed: 7,
  ...changes,
});

test('a small URL response downloads bounded JPEG bytes without forwarding credentials or returning provider URLs', async () => {
  const bytes = Buffer.concat([
    Buffer.from(jpeg, 'base64'),
    Buffer.alloc(200000, 1),
  ]);
  let calls = 0;
  const result = await generateRunwareImage(
    'Edit the border',
    { ...config, model: RUNWARE_SUNBURST_MODEL },
    async (url, init) => {
      calls++;
      if (calls === 1) {
        const [task] = JSON.parse(init.body);
        assert.equal(task.outputType, 'URL');
        return Response.json({
          data: [
            image(task.taskUUID, {
              imageBase64Data: undefined,
              imageURL: 'https://im.runware.ai/owned-result.jpg',
            }),
          ],
        });
      }
      assert.equal(url, 'https://im.runware.ai/owned-result.jpg');
      assert.equal(init.redirect, 'manual');
      assert.equal(new Headers(init.headers).get('authorization'), null);
      return new Response(bytes, { headers: { 'content-type': 'image/jpeg' } });
    },
  );
  assert.equal(calls, 2);
  assert.equal(Buffer.from(result.data, 'base64').length, bytes.length);
  assert.equal(JSON.stringify(result).includes('im.runware.ai'), false);
});

test('image downloads reject foreign origins, credentials, redirects, oversized bodies and non-JPEG data', async () => {
  for (const target of [
    'http://im.runware.ai/image.jpg',
    'https://127.0.0.1/image.jpg',
    'https://im.runware.ai.evil.test/image.jpg',
    'https://name:secret@im.runware.ai/image.jpg',
  ]) {
    let calls = 0;
    await assert.rejects(
      generateRunwareImage('Edit border', config, async (_, init) => {
        assert.equal(++calls, 1);
        const [task] = JSON.parse(init.body);
        return Response.json({
          data: [
            image(task.taskUUID, {
              imageBase64Data: undefined,
              imageURL: target,
            }),
          ],
        });
      }),
      /invalid image data/,
    );
  }
  for (const response of [
    new Response('not JPEG'),
    new Response(null, {
      status: 302,
      headers: { location: 'https://evil.test' },
    }),
    new Response(new Uint8Array(10000001)),
    new Response('small', { headers: { 'content-length': '10000001' } }),
  ]) {
    await assert.rejects(
      generateRunwareImage('Edit border', config, async (url, init) => {
        if (url.startsWith('https://im.runware.ai/')) return response;
        const [task] = JSON.parse(init.body);
        return Response.json({
          data: [
            image(task.taskUUID, {
              imageBase64Data: undefined,
              imageURL: 'https://im.runware.ai/test.jpg',
            }),
          ],
        });
      }),
      /invalid image data/,
    );
  }
});

test('Sunburst modifications retain original references and High quality through Runware', async () => {
  const references = [{ mimeType: 'image/jpeg', data: jpeg }];
  const result = await generateRunwareImage(
    'Change only the border to orange; preserve the lettering.',
    { ...config, model: RUNWARE_SUNBURST_MODEL, references },
    async (url, init) => {
      assert.equal(url, 'https://api.runware.ai/v1');
      const [task] = JSON.parse(init.body);
      assert.equal(task.model, RUNWARE_SUNBURST_MODEL);
      assert.deepEqual(task.settings, { quality: 'high' });
      assert.deepEqual(task.inputs.referenceImages, [
        'data:image/jpeg;base64,' + jpeg,
      ]);
      return Response.json({ data: [image(task.taskUUID)] });
    },
  );
  assert.equal(result.diagnostics.model, RUNWARE_SUNBURST_MODEL);
});

test('Sunburst receives the complete long brief at High quality and returns private bytes with safe diagnostics', async () => {
  const prompt = 'لقاء المجتمع — preserve this exact copy. '.repeat(400);
  const result = await generateRunwareImage(
    prompt,
    config,
    async (url, init) => {
      assert.equal(url, 'https://api.runware.ai/v1');
      assert.equal(
        new Headers(init.headers).get('authorization'),
        'Bearer ' + config.apiKey,
      );
      const tasks = JSON.parse(init.body);
      assert.equal(tasks.length, 1);
      const task = tasks[0];
      assert.equal(task.model, RUNWARE_SUNBURST_MODEL);
      assert.equal(task.positivePrompt, prompt);
      assert.deepEqual([task.width, task.height], [928, 1152]);
      assert.deepEqual(task.settings, { quality: 'high' });
      for (const key of ['steps', 'CFGScale', 'scheduler', 'acceleration'])
        assert.equal(task[key], undefined);
      assert.equal(task.numberResults, 1);
      assert.equal(task.outputType, 'URL');
      assert.equal(task.outputFormat, 'JPG');
      assert.equal(task.deliveryMethod, 'sync');
      assert.equal(task.outputQuality, 95);
      assert.equal(task.includeCost, true);
      assert.equal(task.inputs, undefined);
      assert.ok(!init.body.includes(config.apiKey));
      return Response.json({
        data: [
          image(task.taskUUID, {
            imageURL: 'https://private-provider-output.example/image',
          }),
        ],
      });
    },
  );
  assert.equal(result.mimeType, 'image/jpeg');
  assert.equal(result.data, jpeg);
  assert.equal(result.diagnostics.cost, 0.2);
  assert.equal(result.diagnostics.model, config.model);
  assert.ok(result.diagnostics.elapsedMs >= 0);
  assert.ok(!JSON.stringify(result).includes(config.apiKey));
  assert.ok(!JSON.stringify(result).includes('private-provider-output'));
});

test('every existing 1K, 2K and 4K artwork size passes through without reduction', async () => {
  for (const ratio of ['1:1', '3:2', '2:3', '4:5', '16:9'])
    for (const tier of ['1K', '2K', '4K']) {
      const size = openAIArtworkSize(ratio, tier);
      await generateRunwareImage(
        'Study',
        { ...config, size },
        async (_, init) => {
          const [task] = JSON.parse(init.body);
          assert.equal(task.width + 'x' + task.height, size);
          return Response.json({ data: [image(task.taskUUID)] });
        },
      );
    }
});

test('all 16 reference images are supplied in order without public asset URLs', async () => {
  const references = Array.from({ length: 16 }, (_, i) => ({
    mimeType: ['image/jpeg', 'image/png', 'image/webp'][i % 3],
    data: i % 3 === 1 ? png(128, 128) : btoa('reference-' + i),
  }));
  await generateRunwareImage(
    'Use every reference.',
    { ...config, references },
    async (_, init) => {
      const [task] = JSON.parse(init.body);
      assert.deepEqual(
        task.inputs.referenceImages,
        references.map((ref) => `data:${ref.mimeType};base64,${ref.data}`),
      );
      return Response.json({ data: [image(task.taskUUID)] });
    },
  );
});

test('a small transparent project icon is centered on a valid provider canvas without changing its stored bytes', async () => {
  const original = png(128, 112);
  const references = [{ mimeType: 'image/png', data: original }];
  const result = await generateRunwareImage(
    'Use the supplied icon.',
    { ...config, references },
    async (_, init) => {
      const [task] = JSON.parse(init.body);
      const [uri] = task.inputs.referenceImages;
      assert.ok(uri.startsWith('data:image/png;base64,'));
      const padded = PNG.sync.read(Buffer.from(uri.slice(22), 'base64'));
      assert.equal(padded.width, 128);
      assert.equal(padded.height, 128);
      assert.deepEqual([...padded.data.subarray(0, 4)], [0, 0, 0, 0]);
      assert.deepEqual(
        [...padded.data.subarray(8 * 128 * 4, 8 * 128 * 4 + 4)],
        [255, 69, 0, 255],
      );
      return Response.json({ data: [image(task.taskUUID)] });
    },
  );
  assert.equal(references[0].data, original);
  assert.equal(result.diagnostics.adjustedReferences, 1);
});

test('invalid configuration and unsupported requests fail before any paid call', async () => {
  let calls = 0;
  const request = async () => {
    calls++;
    throw Error('must not run');
  };
  for (const change of [
    { apiKey: '' },
    { model: 'runware:400@2' },
    { model: 'arbitrary:model' },
    { size: '929x1152' },
    { size: '16x16' },
    { size: '4000x4000' },
    { size: 'invalid' },
    { references: Array(17).fill({ mimeType: 'image/jpeg', data: jpeg }) },
    { references: [{ mimeType: 'text/html', data: jpeg }] },
    { references: [{ mimeType: 'image/jpeg', data: '<secret>' }] },
    { references: [{ mimeType: 'image/png', data: png(2049, 128) }] },
  ])
    await assert.rejects(
      generateRunwareImage('Art', { ...config, ...change }, request),
      RunwareImageError,
    );
  await assert.rejects(
    generateRunwareImage('a'.repeat(32001), config, request),
    /32000/,
  );
  await assert.rejects(generateRunwareImage('   ', config, request), /32000/);
  assert.equal(calls, 0);
});

test('provider reference dimension errors identify the image constraint without exposing its response', async () => {
  await assert.rejects(
    generateRunwareImage('Study', config, async () =>
      Response.json(
        {
          errors: [
            { code: 'invalidReferenceImageHeight', message: config.apiKey },
          ],
        },
        { status: 400 },
      ),
    ),
    (error) =>
      error instanceof RunwareImageError &&
      error.message.includes('128 to 2048 pixels') &&
      !error.message.includes(config.apiKey),
  );
});

test('HTTP and HTTP-200 provider failures stay sanitized and preserve the task ID', async () => {
  for (const [httpStatus, code, expected] of [
    [401, 'invalidApiKey', 401],
    [402, 'anything', 402],
    [400, 'insufficientCredits', 402],
    [200, 'invalidApiKey', 401],
    [200, 'providerRateLimitExceeded', 429],
    [400, 'concurrentRequestLimitExceeded', 429],
    [200, 'timeoutProvider', 504],
  ])
    await assert.rejects(
      generateRunwareImage('Study', config, async () =>
        Response.json(
          {
            errors: [
              { code, message: config.apiKey, parameter: config.apiKey },
            ],
          },
          { status: httpStatus },
        ),
      ),
      (error) =>
        error instanceof RunwareImageError &&
        error.status === expected &&
        !!error.diagnostic.taskUUID &&
        !JSON.stringify(error).includes(config.apiKey) &&
        !error.message.includes(config.apiKey),
    );
});

test('an HTTP 400 concurrent-capacity rejection maps to sanitized 429 after one submission and no archive read or retry', async () => {
  const requests = [];
  const providerMessage =
    'Insufficient available balance. Some of your credits are currently reserved for requests in progress. Please wait for those requests to complete before submitting another request.';
  await assert.rejects(
    generateRunwareImage('Study', config, async (url, init) => {
      const [task] = JSON.parse(init.body);
      requests.push({ url, method: init.method, task });
      assert.equal(task.taskType, 'imageInference');
      return Response.json(
        {
          data: [],
          errors: [
            {
              code: 'concurrentRequestLimitExceeded',
              message: providerMessage,
              taskType: 'imageInference',
              taskUUID: task.taskUUID,
            },
          ],
        },
        { status: 400 },
      );
    }),
    (error) => {
      assert.ok(error instanceof RunwareImageError);
      assert.equal(error.status, 429);
      assert.equal(
        error.message,
        'Runware is busy with other image requests. Wait for them to finish, then send again.',
      );
      assert.equal(error.diagnostic.httpStatus, 400);
      assert.equal(error.diagnostic.taskUUID, requests[0].task.taskUUID);
      assert.equal(error.diagnostic.recoveryAttempted, undefined);
      assert.equal(error.diagnostic.recoverySucceeded, undefined);
      assert.equal(error.diagnostic.imageUUID, undefined);
      assert.ok(!JSON.stringify(error).includes(providerMessage));
      assert.ok(!error.message.includes(providerMessage));
      return true;
    },
  );
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://api.runware.ai/v1');
  assert.equal(requests[0].method, 'POST');
  assert.equal(requests[0].task.taskType, 'imageInference');
  assert.equal(requests[0].task.numberResults, 1);
});

test('unrelated tasks, duplicate results and unusable images never become artwork', async () => {
  for (const make of [
    () => ({ data: [image('bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb')] }),
    (id) => ({ data: [image(id), image(id)] }),
    (id) => ({
      data: [image(id, { imageBase64Data: btoa('<html>error</html>') })],
    }),
    (id) => ({ data: [image(id, { imageBase64Data: '%%%invalid' })] }),
    (id) => ({ data: [image(id, { NSFWContent: true })] }),
    (id) => ({
      data: [
        { taskType: 'imageInference', taskUUID: id, status: 'processing' },
      ],
    }),
  ])
    await assert.rejects(
      generateRunwareImage('Study', config, async (_, init) => {
        const [task] = JSON.parse(init.body);
        return Response.json(make(task.taskUUID));
      }),
      RunwareImageError,
    );
});

test('timeouts and malformed responses never replay an ambiguous billable task', async () => {
  for (const mode of ['timeout', 'network', 'json']) {
    let calls = 0;
    await assert.rejects(
      generateRunwareImage('Study', config, async (_, init) => {
        calls++;
        const [task] = JSON.parse(init.body);
        assert.equal(
          task.taskType,
          calls === 1 ? 'imageInference' : 'getTaskDetails',
        );
        if (mode === 'json')
          return new Response(config.apiKey, { status: 502 });
        const error = new Error(config.apiKey);
        if (mode === 'timeout') error.name = 'TimeoutError';
        throw error;
      }),
      (error) =>
        error instanceof RunwareImageError &&
        !error.message.includes(config.apiKey),
    );
    assert.equal(calls, mode === 'timeout' ? 1 : 2);
  }
});

test('a lost generation response recovers only its original task without another generation', async () => {
  const tasks = [];
  let originalSignal;
  const result = await generateRunwareImage(
    'Study',
    config,
    async (_, init) => {
      const [task] = JSON.parse(init.body);
      tasks.push(task);
      if (tasks.length === 1) {
        originalSignal = init.signal;
        throw new TypeError('Network interrupted');
      }
      assert.equal(init.signal, originalSignal);
      assert.equal(task.taskType, 'getTaskDetails');
      assert.equal(task.taskUUID, tasks[0].taskUUID);
      return Response.json({
        data: [
          {
            taskType: 'getTaskDetails',
            taskUUID: task.taskUUID,
            request: [{ positivePrompt: 'private archive material' }],
            response: { data: [image(task.taskUUID)] },
          },
        ],
      });
    },
  );
  assert.equal(
    tasks.filter((task) => task.taskType === 'imageInference').length,
    1,
  );
  assert.equal(result.diagnostics.recoverySucceeded, true);
  assert.equal(result.diagnostics.cost, 0.2);
  assert.equal(result.data, jpeg);
  assert.equal(
    JSON.stringify(result).includes('private archive material'),
    false,
  );
});

test('task recovery rejects mismatched IDs and oversized private archives', async () => {
  for (const mode of ['outer-id', 'inner-id', 'oversize']) {
    let calls = 0;
    await assert.rejects(
      generateRunwareImage('Study', config, async (_, init) => {
        const [task] = JSON.parse(init.body);
        if (++calls === 1) return new Response('Truncated', { status: 502 });
        if (mode === 'oversize')
          return new Response('small', {
            headers: { 'content-length': '8000001' },
          });
        const other = 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
        return Response.json({
          data: [
            {
              taskType: 'getTaskDetails',
              taskUUID: mode === 'outer-id' ? other : task.taskUUID,
              response: { data: [image(other)] },
            },
          ],
        });
      }),
      (error) => error instanceof RunwareImageError && error.status === 502,
    );
    assert.equal(calls, 2);
  }
});
