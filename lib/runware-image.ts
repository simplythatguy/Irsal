import { z } from 'zod';
import { PNG } from 'pngjs/browser.js';
import { RUNWARE_SUNBURST_MODEL } from './image-provider.ts';

export class RunwareImageError extends Error {
  status: number;
  diagnostic: Record<string, unknown>;
  constructor(
    message: string,
    status: number,
    diagnostic: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'RunwareImageError';
    this.status = status;
    this.diagnostic = diagnostic;
  }
}

type RunwareImageConfig = {
  apiKey?: string;
  model: string;
  size: string;
  references?: { data: string; mimeType: string }[];
  timeoutMs?: number;
};

const REFERENCE_MIN = 128;
const REFERENCE_MAX = 2048;

/** Preserve the source image in storage; add transparent canvas only for the
 * provider request. Runware rejects a logo whose short side is under 128px. */
function preparePngReference(reference: { data: string; mimeType: string }) {
  if (reference.mimeType !== 'image/png') return reference;
  const bytes = Buffer.from(reference.data, 'base64');
  if (
    bytes.length < 24 ||
    ![137, 80, 78, 71, 13, 10, 26, 10].every(
      (byte, index) => bytes[index] === byte,
    ) ||
    bytes.toString('ascii', 12, 16) !== 'IHDR'
  )
    throw new RunwareImageError(
      'A reference PNG is invalid. Upload it again.',
      400,
    );
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  if (!width || !height || width > REFERENCE_MAX || height > REFERENCE_MAX)
    throw new RunwareImageError(
      'A reference image is too large for Runware. Upload one no wider or taller than 2048 pixels.',
      400,
    );
  if (width >= REFERENCE_MIN && height >= REFERENCE_MIN) return reference;
  try {
    const decoded = PNG.sync.read(bytes);
    if (decoded.width !== width || decoded.height !== height)
      throw new Error('Invalid PNG dimensions');
    const paddedWidth = Math.max(width, REFERENCE_MIN);
    const paddedHeight = Math.max(height, REFERENCE_MIN);
    const pixels = new Uint8Array(paddedWidth * paddedHeight * 4);
    const left = Math.floor((paddedWidth - width) / 2);
    const top = Math.floor((paddedHeight - height) / 2);
    for (let y = 0; y < height; y++)
      pixels.set(
        decoded.data.subarray(y * width * 4, (y + 1) * width * 4),
        ((y + top) * paddedWidth + left) * 4,
      );
    return {
      mimeType: 'image/png',
      data: Buffer.from(
        PNG.sync.write({
          width: paddedWidth,
          height: paddedHeight,
          data: pixels,
        }),
      ).toString('base64'),
    };
  } catch {
    throw new RunwareImageError(
      'A reference PNG is invalid. Upload it again.',
      400,
    );
  }
}

const imageSchema = z.object({
  taskType: z.literal('imageInference'),
  taskUUID: z.uuid(),
  imageUUID: z.uuid(),
  imageBase64Data: z.string().min(8).max(14000000).optional(),
  imageURL: z.string().max(2048).optional(),
  seed: z.number().int().nonnegative().optional(),
  cost: z.number().nonnegative().optional(),
  NSFWContent: z.boolean().optional(),
});

function errorStatus(status: number, codes: string[]) {
  if (codes.includes('invalidApiKey')) return 401;
  if (
    codes.some((code) =>
      /^(insufficientCredits|insufficientBalance|notEnoughCredits)$/.test(code),
    )
  )
    return 402;
  if (
    codes.some((code) =>
      /^(rateLimitExceeded|providerRateLimitExceeded|concurrentRequestLimitExceeded)$/.test(
        code,
      ),
    )
  )
    return 429;
  if (codes.includes('timeoutProvider')) return 504;
  if (status >= 400) return status;
  return 502;
}

function errorMessage(status: number, codes: string[] = []) {
  if (
    codes.some((code) =>
      ['invalidReferenceImageWidth', 'invalidReferenceImageHeight'].includes(
        code,
      ),
    )
  )
    return 'A reference image must be 128 to 2048 pixels on each side. Replace it or leave it out.';
  if (status === 401) return 'Runware rejected the API key.';
  if (status === 402) return 'The Runware account has insufficient credits.';
  if (status === 403)
    return 'This Runware key cannot access the requested image model.';
  if (status === 429 && codes.includes('concurrentRequestLimitExceeded'))
    return 'Runware is busy with other image requests. Wait for them to finish, then send again.';
  if (status === 429)
    return 'The Runware image request limit was reached. Try again shortly.';
  if (status === 504) return 'Runware image generation timed out.';
  return 'Runware could not complete this image request.';
}

async function boundedTaskDetails(response: Response) {
  if (
    !response.ok ||
    !response.body ||
    Number(response.headers.get('content-length')) > 8_000_000
  )
    throw Error('Unavailable task details');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const parts: string[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 8_000_000) throw Error('Task details too large');
      parts.push(decoder.decode(value, { stream: true }));
    }
    parts.push(decoder.decode());
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  return z
    .object({
      data: z
        .array(
          z.object({
            taskType: z.literal('getTaskDetails'),
            taskUUID: z.uuid(),
            response: z.unknown(),
          }),
        )
        .max(20),
    })
    .parse(JSON.parse(parts.join('')));
}

/** Returns private image bytes. Provider URLs and raw error bodies never leave this adapter. */
export async function generateRunwareImage(
  prompt: string,
  config: RunwareImageConfig,
  request: typeof fetch = fetch,
) {
  const key = config.apiKey?.trim();
  if (!key || key === 'your_key_here')
    throw new RunwareImageError(
      'Runware image generation is not configured.',
      503,
    );
  if (config.model !== RUNWARE_SUNBURST_MODEL)
    throw new RunwareImageError(
      'The configured Runware image model must be Sunburst.',
      400,
    );
  const match = /^(\d+)x(\d+)$/.exec(config.size);
  const [width, height] = match ? [Number(match[1]), Number(match[2])] : [0, 0];
  const pixels = width * height;
  if (
    !width ||
    !height ||
    width % 16 ||
    height % 16 ||
    Math.max(width, height) > 3840 ||
    pixels < 655360 ||
    pixels > 8294400 ||
    width / height < 1 / 3 ||
    width / height > 3
  )
    throw new RunwareImageError(
      'Invalid image output dimensions. Artwork cannot be reduced silently.',
      400,
    );
  if (prompt.trim().length < 2 || prompt.length > 32000)
    throw new RunwareImageError(
      'The image brief must contain 2 to 32000 characters.',
      400,
    );
  const references = config.references ?? [];
  if (references.length > 16)
    throw new RunwareImageError(
      'Use at most 16 reference images with Runware.',
      400,
    );
  if (
    references.some(
      (reference) =>
        !['image/jpeg', 'image/png', 'image/webp'].includes(
          reference.mimeType,
        ) ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(reference.data) ||
        reference.data.length > 14000000,
    )
  )
    throw new RunwareImageError(
      'A Runware reference image is invalid or too large.',
      400,
    );

  const preparedReferences = references.map(preparePngReference);
  const adjustedReferences = preparedReferences.filter(
    (reference, index) => reference !== references[index],
  ).length;

  const taskUUID = crypto.randomUUID();
  const started = performance.now();
  const signal = AbortSignal.timeout(config.timeoutMs ?? 180000);
  const diagnostic = () => ({
    provider: 'runware',
    model: config.model,
    taskUUID,
    elapsedMs: Math.round(performance.now() - started),
    size: config.size,
    quality: 'high',
    adjustedReferences,
  });
  let response: Response | undefined;
  let result: unknown;
  let recoveryAttempted = false;
  let recoverySucceeded = false;
  let originalHttpStatus: number | undefined;
  try {
    response = await request('https://api.runware.ai/v1', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'content-type': 'application/json',
      },
      signal,
      body: JSON.stringify([
        {
          taskType: 'imageInference',
          taskUUID,
          model: config.model,
          positivePrompt: prompt,
          width,
          height,
          numberResults: 1,
          outputType: 'URL',
          outputFormat: 'JPG',
          outputQuality: 95,
          deliveryMethod: 'sync',
          includeCost: true,
          settings: { quality: 'high' },
          ...(preparedReferences.length
            ? {
                inputs: {
                  referenceImages: preparedReferences.map(
                    (reference) =>
                      `data:${reference.mimeType};base64,${reference.data}`,
                  ),
                },
              }
            : {}),
        },
      ]),
    });
    result = await response.json();
  } catch (error) {
    const timeout =
      error instanceof Error &&
      ['TimeoutError', 'AbortError'].includes(error.name);
    originalHttpStatus = response?.status;
    // Read the original task once after a lost/truncated response. Never
    // resubmit imageInference, extend the deadline, or recover rejected input.
    if (
      !timeout &&
      !signal.aborted &&
      (!response || response.ok || response.status >= 500)
    ) {
      recoveryAttempted = true;
      try {
        const archivedResponse = await request('https://api.runware.ai/v1', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${key}`,
            'content-type': 'application/json',
          },
          signal,
          body: JSON.stringify([{ taskType: 'getTaskDetails', taskUUID }]),
        });
        const archived = await boundedTaskDetails(archivedResponse);
        const matching = archived.data.filter(
          (task) => task.taskUUID === taskUUID,
        );
        if (matching.length === 1 && matching[0].response) {
          response = archivedResponse;
          result = matching[0].response;
          recoverySucceeded = true;
        }
      } catch {
        // Preserve the original failure; archive bodies can contain private
        // prompts and references and must never enter errors or diagnostics.
      }
    }
    if (!recoverySucceeded)
      throw new RunwareImageError(
        timeout
          ? errorMessage(504)
          : 'Could not reach Runware image generation.',
        timeout ? 504 : 502,
        { ...diagnostic(), recoveryAttempted, originalHttpStatus },
      );
  }
  if (!response)
    throw new RunwareImageError(
      'Could not reach Runware image generation.',
      502,
      diagnostic(),
    );
  const envelope = z
    .object({
      data: z.array(z.unknown()).optional(),
      errors: z.array(z.object({ code: z.string().optional() })).optional(),
      error: z.unknown().optional(),
    })
    .safeParse(result);
  const details = {
    ...diagnostic(),
    httpStatus: response.status,
    ...(recoveryAttempted
      ? { recoveryAttempted, recoverySucceeded, originalHttpStatus }
      : {}),
  };
  if (
    !response.ok ||
    (envelope.success && (envelope.data.errors?.length || envelope.data.error))
  ) {
    const codes = envelope.success
      ? (envelope.data.errors ?? []).flatMap((error) =>
          error.code ? [error.code] : [],
        )
      : [];
    const status = errorStatus(response.status, codes);
    throw new RunwareImageError(errorMessage(status, codes), status, details);
  }
  const images = envelope.success
    ? (envelope.data.data ?? []).map((item) => imageSchema.safeParse(item))
    : [];
  const matching = images.filter(
    (image) => image.success && image.data.taskUUID === taskUUID,
  );
  const image =
    matching.length === 1 && matching[0].success ? matching[0].data : undefined;
  if (
    !image ||
    image.NSFWContent ||
    (!image.imageURL && !image.imageBase64Data)
  )
    throw new RunwareImageError(
      'Runware did not return a usable image.',
      502,
      details,
    );
  const imageDetails = {
    ...details,
    imageUUID: image.imageUUID,
    seed: image.seed,
    cost: image.cost,
  };
  let downloadAttempts = 0;
  let bytes: string;
  try {
    if (image.imageBase64Data) {
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(image.imageBase64Data))
        throw Error('Invalid encoding');
      bytes = atob(image.imageBase64Data);
    } else {
      const url = new URL(image.imageURL!);
      if (
        url.protocol !== 'https:' ||
        url.hostname !== 'im.runware.ai' ||
        url.username ||
        url.password ||
        url.port
      )
        throw Error('Unsupported image origin');
      // Keep the API envelope small; large inline image responses can be truncated.
      // The provider URL stays server-only and is copied into owned private storage.
      // Workers rejects redirect: 'error' before sending the request. Manual
      // mode lets the status check below reject redirects without following them.
      let download: Response | undefined;
      // Retrying a GET of an already-generated image cannot create another
      // billable generation. Keep the original deadline and never follow a
      // redirect or retry a validation failure.
      for (let attempt = 0; attempt < 2; attempt++) {
        downloadAttempts++;
        try {
          download = await request(url.href, { signal, redirect: 'manual' });
          if (attempt === 0 && download.status >= 500 && !signal.aborted) {
            await download.body?.cancel();
            continue;
          }
          break;
        } catch (error) {
          if (attempt === 1 || signal.aborted) throw error;
        }
      }
      if (
        !download?.ok ||
        !download.body ||
        Number(download.headers.get('content-length')) > 10000000
      )
        throw Error('Image download failed');
      const reader = download.body.getReader();
      const chunks: string[] = [];
      let length = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          length += value.length;
          if (length > 10000000) throw Error('Image too large');
          for (let offset = 0; offset < value.length; offset += 8192)
            chunks.push(
              String.fromCharCode(...value.subarray(offset, offset + 8192)),
            );
        }
      } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
      }
      bytes = chunks.join('');
    }
  } catch {
    throw new RunwareImageError('Runware returned invalid image data.', 502, {
      ...imageDetails,
      elapsedMs: diagnostic().elapsedMs,
      downloadAttempts,
    });
  }
  if (
    bytes.length > 10000000 ||
    bytes.charCodeAt(0) !== 255 ||
    bytes.charCodeAt(1) !== 216 ||
    bytes.charCodeAt(2) !== 255
  )
    throw new RunwareImageError('Runware returned invalid image data.', 502, {
      ...imageDetails,
      elapsedMs: diagnostic().elapsedMs,
      downloadAttempts,
    });
  return {
    mimeType: 'image/jpeg',
    data: image.imageBase64Data ?? btoa(bytes),
    diagnostics: {
      ...imageDetails,
      elapsedMs: Math.round(performance.now() - started),
      downloadAttempts,
    },
  };
}
