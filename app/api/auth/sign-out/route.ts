import { authenticateRequest, sessionCookie, workos } from '@/lib/auth';
import { checkOrigin, failure } from '@/lib/server';
import { clearAccountStates } from '@/lib/auth-state';

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const auth = await authenticateRequest(request.headers);
    if (auth)
      await workos().userManagement.revokeSession({
        sessionId: auth.sessionId,
      });
    const response = Response.json(
      { signedOut: true },
      {
        headers: {
          'Set-Cookie': sessionCookie('', request),
          'Cache-Control': 'no-store',
        },
      },
    );
    clearAccountStates(response, request);
    return response;
  } catch (error) {
    const response = failure(error);
    response.headers.set('Set-Cookie', sessionCookie('', request));
    response.headers.set('Cache-Control', 'no-store');
    clearAccountStates(response, request);
    return response;
  }
}
