import { ZodError } from 'zod';

export const state = {
  calls: [],
  denied: false,
  failed: false,
  imageGate: /** @type {Promise<void> | null} */ (null),
  taste: null,
  env: {},
  promptError: null,
  group: undefined,
  promptResults: [],
  promptHook: null,
  freshContext: { facts: [], wording: [], requirements: [] },
  freshContextError: null,
};
export const withAuth = (handler) => handler;
export const readJson = (request) => request.json();
export const runtimeEnv = () => state.env;
export function database() {
  throw new Error('The synchronous route test must not use the job database.');
}
export const POSTER_PROMPT_VERSION = 'test-prompt-v1';
export async function selectFreshPosterContext(input, config) {
  state.calls.push({ stage: 'fresh-context', input, config });
  if (state.freshContextError) throw state.freshContextError;
  return state.freshContext;
}
export async function refinePosterPrompt(input, config) {
  state.calls.push({ stage: 'prompt', input, config });
  if (state.promptError) throw state.promptError;
  if (state.promptHook) await state.promptHook(input, config);
  if (state.promptResults.length) return state.promptResults.shift();
  return {
    direction:
      'A specific refined visual concept with strong expressive type and readable event details.',
    lettering: input.hasSource || input.hasAttachments ? null : [input.brief],
    diagnostic: { version: POSTER_PROMPT_VERSION, model: config.model },
  };
}
export async function preparePosterTaste(input) {
  if (!state.taste) return undefined;
  state.calls.push({ stage: 'taste', input });
  return state.taste;
}
export async function discoverPosterTaste(input) {
  if (!state.taste) return undefined;
  state.calls.push({ stage: 'discovery', input });
  return {
    guidance: 'Library structure: image and type share a clear hierarchy.',
  };
}
export class ApiError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
export const failure = (error) =>
  Response.json(
    {
      error:
        error instanceof ApiError || error instanceof ZodError
          ? error.message
          : 'Irsal couldn’t finish that request. Please try again.',
    },
    {
      status:
        error instanceof ApiError
          ? error.status
          : error instanceof ZodError
            ? 400
            : 500,
    },
  );
export async function requireDesign(id) {
  state.calls.push({ stage: 'ownership', id });
  if (state.denied) throw new ApiError('Design not found.', 404);
}
export async function requireGroup() {
  if (state.denied) throw new ApiError('Project not found.', 404);
  return state.group;
}
export async function requireActiveGroup(id) {
  if (!id)
    throw new ApiError(
      'Choose an active project before creating a design.',
      400,
    );
  return requireGroup(id);
}
export async function readArtwork(url) {
  state.calls.push({ stage: 'read', url });
  return { mimeType: 'image/jpeg', data: url };
}
export async function createArtwork(
  prompt,
  ratio,
  references,
  unused,
  size,
  purpose,
  outputSize,
) {
  state.calls.push({ stage: 'image', prompt, references, purpose, outputSize });
  if (state.imageGate) await state.imageGate;
  if (state.failed)
    throw new ApiError('The Runware account has insufficient credits.', 402);
  return {
    url: '/api/assets/ffffffff-ffff-4fff-afff-ffffffffffff',
    diagnostic: { provider: 'runware' },
  };
}
export async function generateCopyText(schema, instruction, input) {
  state.calls.push({ stage: 'metadata', input });
  throw new Error('Poster generation must not call a text model.');
}
export const devOffline = () => false;
