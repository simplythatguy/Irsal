export class ApiError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function checkOrigin(request: Request) {
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin)
    throw new ApiError('This request must come from your Irsal studio.', 403);
  const site = request.headers.get('sec-fetch-site');
  // A sibling subdomain is not a trusted studio origin either.
  if (site === 'cross-site' || site === 'same-site')
    throw new ApiError('Cross-site request blocked.', 403);
}

/** Enforce the actual byte limit, including chunked or mislabelled requests. */
export async function readRequestBytes(
  request: Request,
  maximum: number,
  message = 'This request is too large.',
) {
  if (Number(request.headers.get('content-length')) > maximum)
    throw new ApiError(message, 413);
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maximum) {
        void reader.cancel().catch(() => {});
        throw new ApiError(message, 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export async function readRequestJson(request: Request) {
  checkOrigin(request);
  if (
    request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !==
    'application/json'
  )
    throw new ApiError('Send this request as JSON.', 415);
  const bytes = await readRequestBytes(request, 750000);
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  } catch {
    throw new ApiError('The request could not be read.');
  }
}

export function contentSecurityPolicy(nonce: string, development = false) {
  return [
    "default-src 'self'",
    // Trust descendant SDK scripts only through a nonce-authorized script.
    // This is Google's strict-CSP path, without broad script host allowlists.
    // Maps 3D compiles WebAssembly; JavaScript eval remains disabled in production.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'wasm-unsafe-eval'${development ? " 'unsafe-eval'" : ''}`,
    "script-src-attr 'none'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https:",
    `connect-src 'self' data: blob: https://api.openai.com https://*.googleapis.com https://*.gstatic.com https://maps.google.com https://www.google.com${development ? ' ws: wss:' : ''}`,
    "media-src 'self' blob: https:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    ...(development ? [] : ['upgrade-insecure-requests']),
  ].join('; ');
}

export function secureResponse(
  request: Request,
  response: Response,
  policy: string,
) {
  // Redirects and upstream responses may have immutable headers.
  const headers = new Headers(response.headers);
  headers.set('Content-Security-Policy', policy);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set(
    'Permissions-Policy',
    `camera=${headers.get('content-type')?.includes('text/html') ? '(self)' : '()'}, microphone=${headers.get('content-type')?.includes('text/html') ? '(self)' : '()'}, geolocation=(), payment=(), usb=()`,
  );
  headers.delete('X-Powered-By');
  headers.delete('Server-Timing');
  const url = new URL(request.url);
  if (url.protocol === 'https:')
    headers.set('Strict-Transport-Security', 'max-age=31536000');
  if (url.pathname.startsWith('/api/')) {
    headers.set('Cache-Control', 'private, no-store');
    headers.set('X-Robots-Tag', 'noindex, nofollow');
  } else if (headers.get('content-type')?.includes('text/html')) {
    // A nonce must never be reused from a shared HTML cache.
    headers.set('Cache-Control', 'private, no-store');
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
