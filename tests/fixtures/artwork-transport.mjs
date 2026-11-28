export const transport = {
  generated: [],
  reviewed: [],
  reviews: [],
  candidates: [],
};
export function resetArtworkTransport(reviews, candidates = []) {
  transport.generated.length = 0;
  transport.reviewed.length = 0;
  transport.reviews = reviews;
  transport.candidates = candidates;
}
export async function createArtwork(
  prompt,
  ratio,
  references,
  cacheKey,
  size,
  purpose,
) {
  const image = transport.candidates[transport.generated.length] ?? {
    mimeType: 'image/png',
    data: `candidate-${transport.generated.length}`,
  };
  transport.generated.push({
    prompt,
    ratio,
    references,
    cacheKey,
    size,
    purpose,
    image,
  });
  return {
    image,
    url: `/api/assets/${transport.generated.length}`,
    diagnostic: { purpose },
  };
}
export async function generateReviewStructured(
  schema,
  instruction,
  input,
  images,
) {
  transport.reviewed.push({ instruction, input, images });
  const result = transport.reviews[transport.reviewed.length - 1];
  if (result instanceof Error) throw result;
  return schema.parse(result);
}
