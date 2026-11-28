import { authenticateRequest, sessionCookie } from '@/lib/auth';
import { ApiError, failure } from '@/lib/server';
import { AUTH_STATES, mfaStateSchema, readAuthState } from '@/lib/auth-state';

export async function GET(request: Request) {
  try {
    if (await readAuthState(request, AUTH_STATES.signIn, mfaStateSchema))
      return Response.json(
        { user: null, mfaRequired: true },
        { headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' } },
      );
    const auth = await authenticateRequest(request.headers);
    const headers = new Headers({
      'Cache-Control': 'private, no-store',
      Vary: 'Cookie',
    });
    if (auth?.sealedSession)
      headers.set('Set-Cookie', sessionCookie(auth.sealedSession, request));
    if (!auth) headers.set('Set-Cookie', sessionCookie('', request));
    return Response.json({ user: auth?.user ?? null }, { headers });
  } catch (error) {
    const response = failure(error);
    response.headers.set('Cache-Control', 'no-store');
    if (error instanceof ApiError && [401, 403].includes(error.status))
      response.headers.set('Set-Cookie', sessionCookie('', request));
    return response;
  }
}
