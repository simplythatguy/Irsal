import { z } from 'zod';
import { adaptPoster, conceptBackground, renderPoster, seedNumber } from './poster.ts';

const LETTERING =
  /The complete selected wording to print is this JSON list:\n(.*)\n/;
const REFERENCE = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/;

const taskSchema = z.object({
  taskType: z.literal('imageInference'),
  taskUUID: z.string().min(1),
  positivePrompt: z.string(),
  width: z.number().int().min(64).max(3840),
  height: z.number().int().min(64).max(3840),
  inputs: z
    .object({ referenceImages: z.array(z.string()).optional() })
    .optional(),
});

function runwareError(status: number, code: string, message: string) {
  return Response.json({ errors: [{ code, message }] }, { status });
}

function lettering(prompt: string) {
  const match = LETTERING.exec(prompt);
  if (!match) return undefined;
  try {
    const lines = z.array(z.string()).safeParse(JSON.parse(match[1]));
    return lines.success ? lines.data : undefined;
  } catch {
    return undefined;
  }
}

function image(task: z.infer<typeof taskSchema>) {
  const { width, height, taskUUID: seed } = task;
  const lines = lettering(task.positivePrompt);
  if (lines)
    return renderPoster({ lines, width, height, seed, background: conceptBackground(task.positivePrompt) });
  const reference = REFERENCE.exec(task.inputs?.referenceImages?.[0] ?? '');
  if (reference && reference[1] !== 'webp')
    return adaptPoster({
      source: Buffer.from(reference[2], 'base64'),
      width,
      height,
      seed,
      recolor: !task.positivePrompt
        .trimStart()
        .startsWith('Adapt the FIRST reference'),
    });
  return renderPoster({ lines: [], width, height, seed });
}

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}

/** Answers a Runware imageInference request with a local stand-in poster. */
export async function handleRunware(
  request: Request,
  options: { delayMs?: number } = {},
): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return runwareError(400, 'invalidJsonFormat', 'The body must be JSON.');
  }
  const tasks = z.array(taskSchema).min(1).safeParse(body);
  if (!tasks.success)
    return runwareError(
      400,
      'invalidTask',
      'Only imageInference tasks with a prompt, width and height are supported locally.',
    );
  await wait(options.delayMs ?? 2500, request.signal);
  try {
    return Response.json({
      data: tasks.data.map((task) => ({
        taskType: 'imageInference',
        taskUUID: task.taskUUID,
        imageUUID: crypto.randomUUID(),
        imageBase64Data: Buffer.from(image(task)).toString('base64'),
        seed: seedNumber(task.taskUUID),
        cost: 0,
      })),
    });
  } catch (error) {
    console.error('Local poster rendering failed', error);
    return runwareError(
      400,
      'invalidReferenceImage',
      'The local preview could not read the reference image.',
    );
  }
}
