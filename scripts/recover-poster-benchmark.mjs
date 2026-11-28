import { readFile, writeFile, access } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { parseArgs, parseEnv } from 'node:util';

// Read-only provider reconciliation, never a new imageInference task.
// Preserve the original failure and distinguish recovered delivery from success.
const { values } = parseArgs({ options: { run: { type: 'string' } } });
if (!values.run)
  throw Error(
    'Use --run BENCHMARK_DIRECTORY. No image generation is submitted.',
  );
const root = resolve(values.run),
  plan = JSON.parse(await readFile(join(root, 'plan.json'), 'utf8'));
const env = parseEnv(await readFile('.env.local', 'utf8'));
if (!env.RUNWARE_STAGING_API_KEY) throw Error('Missing staging Runware key.');
for (const job of plan.jobs) {
  const folder = join(root, job.id),
    file = join(folder, 'result.json');
  const failed = await readFile(file, 'utf8').then(JSON.parse, () => null);
  if (failed?.status !== 'failed' || !failed.diagnostic?.taskUUID) continue;
  const taskUUID = failed.diagnostic.taskUUID;
  const response = await fetch('https://api.runware.ai/v1', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + env.RUNWARE_STAGING_API_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify([{ taskType: 'getTaskDetails', taskUUID }]),
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok)
    throw Error('Task inspection failed: HTTP ' + response.status);
  const envelope = await response.json();
  const detail = envelope.data?.find(
    (item) => item.taskType === 'getTaskDetails' && item.taskUUID === taskUUID,
  );
  const image = detail?.response?.data?.find(
    (item) =>
      item.taskType === 'imageInference' &&
      item.taskUUID === taskUUID &&
      item.imageURL,
  );
  if (!image) {
    console.log(job.id + ': no completed image in the provider archive');
    continue;
  }
  const url = new URL(image.imageURL);
  if (
    url.protocol !== 'https:' ||
    url.hostname !== 'im.runware.ai' ||
    url.username ||
    url.password
  )
    throw Error('Unexpected archived image origin.');
  const result = await fetch(url, {
    redirect: 'manual',
    signal: AbortSignal.timeout(60000),
  });
  if (!result.ok)
    throw Error('Archived image download failed: HTTP ' + result.status);
  const reader = result.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 10000000)
        throw Error('Archived image exceeds the size limit.');
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  const bytes = Buffer.concat(chunks);
  if (bytes[0] !== 255 || bytes[1] !== 216 || bytes[2] !== 255)
    throw Error('Archived image is not JPEG.');
  if (
    await access(join(folder, 'poster.jpg')).then(
      () => true,
      () => false,
    )
  )
    throw Error(
      'A poster already exists for this failed record. Inspect it before recovery.',
    );
  await writeFile(
    join(folder, 'original-failure.json'),
    JSON.stringify(failed, null, 2),
  );
  await writeFile(join(folder, 'poster.jpg'), bytes);
  await writeFile(
    file,
    JSON.stringify(
      {
        status: 'complete',
        recovered: true,
        originalDeliveryFailed: true,
        diagnostic: {
          ...failed.diagnostic,
          imageUUID: image.imageUUID,
          seed: image.seed,
          cost: image.cost,
        },
        completedAt: new Date().toISOString(),
        recoveryMethod: 'getTaskDetails; no regeneration',
      },
      null,
      2,
    ),
  );
  console.log(job.id + ': recovered original image without regeneration');
}
