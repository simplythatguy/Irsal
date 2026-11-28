export {
  createArtwork,
  generateReviewStructured,
  transport,
  resetArtworkTransport,
} from './artwork-transport.mjs';
export const routeTransport = {
  original: { mimeType: 'image/png', data: 'original' },
  kind: 'background-color',
  calls: [],
};
export async function readArtwork() {
  return routeTransport.original;
}
export async function generateCopyStructured(schema, instruction, input) {
  routeTransport.calls.push({ stage: 'copy', input });
  return schema.parse({ event: input.event, changes: [], additions: [] });
}
export async function generateDesignStructured(schema, instruction, input) {
  routeTransport.calls.push({ stage: 'design', input });
  return schema.parse({
    changes: [],
    artworkChange: {
      id: 'test-art',
      prompt: 'Recolor the plain backdrop to burgundy.',
      aspectRatio: '4:5',
      kind: routeTransport.kind,
    },
    message: 'Backdrop updated.',
  });
}
export async function generateReconstructionStructured() {
  throw Error('Unexpected reconstruction');
}
export async function generateDirectionStructured() {
  throw Error('Image edits must not request new poster concepts');
}
export const database = () => {
  throw Error('No database access is allowed in this test');
};
export const runtimeEnv = () => {
  throw Error('No runtime environment access is allowed in this test');
};
export const readJson = (request) => request.json();
// These tests isolate artwork orchestration. Authentication and ownership are
// exercised separately by the auth and API suites.
export const withAuth = (handler) => handler;
export const requestUser = () => ({ id: 'artwork-fixture' });
export const requireDesign = async () => {};
export const requireGroup = async () => {};
export class ApiError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
export const failure = (error) =>
  Response.json({ error: error.message }, { status: error.status ?? 400 });
export const devOffline = () => false;
