import { runtimeEnv } from './server';
import { studioLoginPath } from './home-route';
export const OAUTH_COOKIE = 'irsal-oauth';
export function oauthCookie(value: string, request: Request) {
  return `${OAUTH_COOKIE}=${encodeURIComponent(value)}; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=${value ? 600 : 0}${new URL(request.url).protocol === 'https:' ? '; Secure' : ''}`;
}
export function oauthPassword() {
  return runtimeEnv().WORKOS_COOKIE_PASSWORD!;
}
export function loginRedirect(
  request: Request,
  error?: 'access_denied' | 'sign_in_failed',
) {
  return new Response(null, {
    status: 303,
    headers: {
      Location: new URL(studioLoginPath(error), request.url).toString(),
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'Set-Cookie': oauthCookie('', request),
    },
  });
}
