import { ApiError } from './design-assets-provider-transport.mjs';

export * from './design-assets-provider-transport.mjs';

export const catalog = { prepared: undefined, calls: [] };
export const requireDesign = async () => {};
export const requireGroup = async () => undefined;
export const failure = (error) =>
  Response.json(
    { error: error.message },
    { status: error instanceof ApiError ? error.status : 500 },
  );
export async function discoverPosterTaste(input) {
  catalog.calls.push({ stage: 'discover', input });
  return catalog.prepared
    ? { guidance: 'Use confident type and image integration as a quality bar.' }
    : undefined;
}
export async function preparePosterTaste(input) {
  catalog.calls.push({ stage: 'prepare', input });
  return catalog.prepared;
}
