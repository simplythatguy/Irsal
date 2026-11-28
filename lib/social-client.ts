import { exportPng, exportSvg } from './export';
import { loadBrowserImage } from './browser-image';
import { dimensions, type DesignCanvas } from './document';
import { canonicalJson } from './social-state';
import type { SocialMedia } from './social-contract';
import { fitSocialImage } from './social-media-format';

export async function canvasFingerprint(canvas: DesignCanvas) {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(
      canonicalJson({ document: canvas.document, format: canvas.format }),
    ),
  );
  return Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}
export async function socialPosterBlob(
  canvas: DesignCanvas,
  frame: { width: number; height: number },
) {
  const svg = await exportSvg(canvas.document, canvas.format);
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const image = await loadBrowserImage(url),
      size = dimensions(canvas.document, canvas.format);
    const surface = document.createElement('canvas');
    surface.width = frame.width;
    surface.height = frame.height;
    const context = surface.getContext('2d');
    if (!context) throw Error('This browser could not prepare the poster.');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, surface.width, surface.height);
    const fit = fitSocialImage(size, frame);
    context.drawImage(image, fit.x, fit.y, fit.width, fit.height);
    let blob: Blob | null = null;
    for (const quality of [0.92, 0.85, 0.78, 0.7, 0.62]) {
      blob = await new Promise<Blob | null>((resolve) =>
        surface.toBlob(resolve, 'image/jpeg', quality),
      );
      if (blob && blob.size < 950_000) break;
    }
    if (!blob) throw Error('The poster could not be prepared. Try again.');
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}
export function uploadSocialMedia(
  blob: Blob,
  name: string,
  options: {
    canvasId?: string;
    sourceFingerprint?: string;
    presentation?: 'feed' | 'story';
    onProgress?: (percent: number) => void;
    signal?: AbortSignal;
  } = {},
): Promise<SocialMedia> {
  const q = new URLSearchParams({ name });
  if (options.canvasId) q.set('canvasId', options.canvasId);
  if (options.sourceFingerprint)
    q.set('sourceFingerprint', options.sourceFingerprint);
  if (options.presentation) q.set('presentation', options.presentation);
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/social/media?' + q);
    xhr.setRequestHeader('Content-Type', blob.type);
    xhr.timeout = 180000;
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable)
        options.onProgress?.(Math.round((e.loaded / e.total) * 100));
    };
    const abort = () => xhr.abort();
    const cleanup = () => options.signal?.removeEventListener('abort', abort);
    xhr.onload = () => {
      cleanup();
      try {
        const body = JSON.parse(xhr.responseText);
        if (xhr.status < 200 || xhr.status >= 300)
          reject(Error(body.error || 'The upload could not be saved.'));
        else {
          options.onProgress?.(100);
          resolve(body.media);
        }
      } catch {
        reject(Error('The upload returned an unreadable response. Try again.'));
      }
    };
    xhr.onerror = () => {
      cleanup();
      reject(
        Error(
          'The connection was interrupted. Your draft is saved; retry the upload.',
        ),
      );
    };
    xhr.ontimeout = () => {
      cleanup();
      reject(
        Error('The upload timed out. Check your connection and try again.'),
      );
    };
    xhr.onabort = () => {
      cleanup();
      reject(new DOMException('Upload cancelled', 'AbortError'));
    };
    if (options.signal?.aborted) {
      reject(new DOMException('Upload cancelled', 'AbortError'));
      return;
    }
    options.signal?.addEventListener('abort', abort, { once: true });
    xhr.send(blob);
  });
}
export async function copyPoster(canvas: DesignCanvas) {
  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined')
    throw Error(
      'Image copying is unavailable in this browser. Download the image instead.',
    );
  // Start clipboard.write inside the click gesture; Safari accepts the deferred PNG Blob.
  await navigator.clipboard.write([
    new ClipboardItem({
      'image/png': exportPng(canvas.document, canvas.format),
    }),
  ]);
}
export async function copyCaption(text: string) {
  if (!text.trim()) throw Error('Add a caption first.');
  if (!navigator.clipboard?.writeText)
    throw Error(
      'Clipboard access is unavailable. Select and copy the caption text.',
    );
  await navigator.clipboard.writeText(text);
}
