import { ApiError, runtimeEnv } from './server';
import { PostproxyError, safeProviderMessage } from './social-postproxy';
import { object } from './social-state';

/** Extends the existing provider-error contract so durable consumers retain
 * their fail-closed behaviour for historical and new providers alike. */
export class ZernioError extends PostproxyError {
  code: string;
  retryAfter: number | null;
  constructor(
    message: string,
    status: number,
    code = '',
    retryAfter: number | null = null,
  ) {
    super(message, status);
    this.name = 'ZernioError';
    this.code = code;
    this.retryAfter = retryAfter;
    this.retryable =
      status === 0 ||
      status === 429 ||
      status >= 500 ||
      (status === 409 && code === 'idempotency_conflict');
  }
}

/** Server-only transport. No automatic write retry or redirect with a service key. */
export async function zernio(path: string, init: RequestInit = {}) {
  const key = runtimeEnv().ZERNIO_API_KEY?.trim();
  if (!key) throw new ApiError('Social connections need setup.', 503);
  if (
    !/^[a-z][a-z0-9-]*(?:[/?].*)?$/.test(path) ||
    /[\\#\r\n]/.test(path) ||
    path
      .split('?')[0]
      .split('/')
      .some((part) => ['.', '..'].includes(decodeURIComponent(part)))
  ) {
    throw new ApiError('Invalid social request.');
  }
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${key}`);
  headers.set('Content-Type', 'application/json');
  let response: Response;
  try {
    response = await fetch(`https://zernio.com/api/v1/${path}`, {
      ...init,
      headers,
      redirect: 'manual',
      signal: init.signal ?? AbortSignal.timeout(30_000),
    });
  } catch {
    throw new ZernioError(
      'The service did not confirm this request. Check its status before trying again.',
      0,
    );
  }
  // Workers supports manual/follow only. Never follow a service-key redirect;
  // an unexpected redirect leaves a write unconfirmed rather than retryable.
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel();
    throw new ZernioError(
      'The service returned an unexpected redirect. Delivery is unconfirmed.',
      0,
    );
  }
  const raw: unknown =
    response.status === 204 ? {} : await response.json().catch(() => null);
  const body = object(raw);
  if (!response.ok) {
    const code = typeof body.code === 'string' ? body.code : '';
    const retry = response.headers.get('retry-after');
    const seconds = retry
      ? /^\d+$/.test(retry)
        ? Number(retry)
        : Math.ceil((Date.parse(retry) - Date.now()) / 1000)
      : NaN;
    const detail = safeProviderMessage(
      typeof body.error === 'string'
        ? body.error.replaceAll(key, '[redacted]')
        : '',
    );
    throw new ZernioError(
      response.status === 401
        ? 'The social service credentials need attention.'
        : detail || 'The social service could not complete this request.',
      response.status,
      code,
      Number.isFinite(seconds) ? Math.max(1, Math.min(seconds, 86400)) : null,
    );
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw new ZernioError(
      'The service returned an unreadable response. Delivery is unconfirmed.',
      0,
    );
  return body;
}

export const zernioGroup = (id: string) => `zernio:${id}`;
export function zernioProfile(group: string) {
  if (!/^zernio:[a-f0-9]{24}$/.test(group))
    throw new ApiError('Invalid social profile.');
  return group.slice(7);
}
