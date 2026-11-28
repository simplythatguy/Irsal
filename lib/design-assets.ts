import type { GeminiImage } from './gemini';
import { ApiError, runtimeEnv } from './server';
import { assertAssetOwner, requireReadyAssets } from './owned-assets';
import { putOwnedAsset } from './asset-storage';
import { requestUser } from './request-user';
import { generateRunwareImage, RunwareImageError } from './runware-image';
import {
  imageProvider,
  openAIArtworkSize,
  type ArtworkPurpose,
} from './image-provider';

function base64(bytes: Uint8Array) {
  let result = '';
  for (let i = 0; i < bytes.length; i += 8192)
    result += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(result);
}

export async function readArtwork(
  url: string,
  origin: string,
): Promise<GeminiImage> {
  let bytes: ArrayBuffer, mimeType: string;
  if (/^\/api\/assets\/[a-f0-9-]+$/.test(url)) {
    await requireReadyAssets([url.split('/').pop()!]);
    const asset = await runtimeEnv().FILES.get(url.split('/').pop()!);
    if (!asset)
      throw new ApiError(
        'One of your images is no longer available. Upload it again.',
        404,
      );
    assertAssetOwner(asset);
    if (asset.size > 10000000)
      throw new ApiError('This image is too large for design review.', 413);
    bytes = await asset.arrayBuffer();
    mimeType = asset.httpMetadata?.contentType ?? '';
  } else if (/^\/assets\/[a-zA-Z0-9_.-]+$/.test(url)) {
    const response = await fetch(new URL(url, origin));
    if (!response.ok)
      throw new ApiError('A studio image could not be loaded.', 502);
    bytes = await response.arrayBuffer();
    mimeType = response.headers.get('content-type')?.split(';')[0] ?? '';
  } else if (/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(url)) {
    return { mimeType: 'image/png', data: url.split(',')[1] };
  } else throw new ApiError('Use an uploaded image in the design.', 400);
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(mimeType))
    throw new ApiError('Use a PNG, JPEG or WebP image.', 400);
  if (bytes.byteLength > 10000000)
    throw new ApiError('This image is too large for design review.', 413);
  return { mimeType, data: base64(new Uint8Array(bytes)) };
}

export async function createArtwork(
  prompt: string,
  aspectRatio: string,
  images: GeminiImage[] = [],
  cacheKey?: string,
  imageSize: '1K' | '2K' | '4K' = '2K',
  purpose: ArtworkPurpose = 'asset',
  outputSize?: string,
) {
  const env = runtimeEnv();
  const selected = imageProvider(env, purpose);
  let id = crypto.randomUUID();
  if (cacheKey) {
    const digest = new Uint8Array(
      await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(
          JSON.stringify([
            requestUser().id,
            cacheKey,
            selected.provider,
            selected.model,
            aspectRatio,
            imageSize,
            outputSize,
          ]),
        ),
      ),
    );
    const hex = Array.from(digest.subarray(0, 16), (b) =>
      b.toString(16).padStart(2, '0'),
    ).join('');
    id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
    if (await env.FILES.head(id))
      return {
        url: `/api/assets/${id}`,
        image: await readArtwork(`/api/assets/${id}`, ''),
      };
  }
  let artwork: GeminiImage;
  let diagnostic: Record<string, unknown> | undefined;
  try {
    const generated = await generateRunwareImage(prompt, {
      apiKey: env.RUNWARE_API_KEY,
      model: selected.model,
      size: outputSize ?? openAIArtworkSize(aspectRatio, imageSize),
      references: images,
    });
    artwork = generated;
    diagnostic = generated.diagnostics;
  } catch (error) {
    if (error instanceof RunwareImageError)
      throw Object.assign(new ApiError(error.message, error.status), {
        diagnostic: error.diagnostic,
      });
    throw error;
  }
  const bytes = Uint8Array.from(atob(artwork.data), (c) => c.charCodeAt(0));
  await putOwnedAsset(id, bytes, {
    httpMetadata: { contentType: artwork.mimeType },
    customMetadata: {
      ownerId: requestUser().id,
      source: 'irsal-art-direction',
      provider: selected.provider,
      model: selected.model,
    },
  });
  return { url: `/api/assets/${id}`, image: artwork, diagnostic };
}

export function previewPixels(dataUrl: string): GeminiImage {
  return { mimeType: 'image/jpeg', data: dataUrl.split(',')[1] };
}
