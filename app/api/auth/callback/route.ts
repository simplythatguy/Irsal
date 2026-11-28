import {
  cookieValue,
  resolveUser,
  sessionCookie,
  sessionOptions,
  workos,
} from '@/lib/auth';
import { ApiError } from '@/lib/server';
import { readOAuthState } from '@/lib/oauth-state';
import { loginRedirect, OAUTH_COOKIE, oauthPassword } from '@/lib/oauth';
import { mfaSignInResponse } from '@/lib/account-security';
import { clearAccountStates } from '@/lib/auth-state';

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    workos();
    const state = await readOAuthState(
      cookieValue(request.headers, OAUTH_COOKIE),
      params.get('state') ?? '',
      oauthPassword(),
    );
    if (!state) return loginRedirect(request, 'sign_in_failed');
    if (params.get('error') === 'access_denied')
      return loginRedirect(request, 'access_denied');
    if (!params.get('code')) return loginRedirect(request, 'sign_in_failed');
    const result = await workos().userManagement.authenticateWithCode({
      code: params.get('code')!,
      codeVerifier: state.codeVerifier,
      session: sessionOptions(),
    });
    await resolveUser(result.user);
    if (!result.sealedSession) return loginRedirect(request, 'sign_in_failed');
    const response = loginRedirect(request);
    clearAccountStates(response, request);
    response.headers.append(
      'Set-Cookie',
      sessionCookie(result.sealedSession, request),
    );
    return response;
  } catch (caughtError) {
    let error = caughtError;
    try {
      const mfa = await mfaSignInResponse(error, request, true);
      if (mfa) return mfa;
    } catch (mfaError) {
      error = mfaError;
    }
    const denied = error instanceof ApiError && error.status === 403;
    const response = loginRedirect(
      request,
      denied ? 'access_denied' : 'sign_in_failed',
    );
    response.headers.append('Set-Cookie', sessionCookie('', request));
    return response;
  }
}
