import { workos } from '@/lib/auth';
import { checkOrigin } from '@/lib/server';
import { sealOAuthState } from '@/lib/oauth-state';
import { loginRedirect, oauthCookie, oauthPassword } from '@/lib/oauth';

export async function GET(request: Request) {
  try {
    checkOrigin(request);
    const result = await workos().userManagement.getAuthorizationUrlWithPKCE({
      provider: 'GoogleOAuth',
      redirectUri: new URL('/api/auth/callback', request.url).toString(),
    });
    const state = await sealOAuthState(
      {
        state: result.state,
        codeVerifier: result.codeVerifier,
        expiresAt: Date.now() + 600000,
      },
      oauthPassword(),
    );
    return new Response(null, {
      status: 302,
      headers: {
        Location: result.url,
        'Set-Cookie': oauthCookie(state, request),
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
      },
    });
  } catch {
    return loginRedirect(request, 'sign_in_failed');
  }
}
