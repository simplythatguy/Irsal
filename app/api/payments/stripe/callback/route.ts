import { withAuth } from '@/lib/auth';
import {
  finishOrganizerConnect,
  stripeConnectCookie,
} from '@/lib/organizer-payment-store';
export const GET = withAuth(async (request: Request) => {
  try {
    return new Response(null, {
      status: 303,
      headers: {
        Location: await finishOrganizerConnect(request),
        'Set-Cookie': stripeConnectCookie('', request),
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    // Do not leave an OAuth code/state in the address bar or expose a raw API
    // error as the human-facing return page. A new attempt is always explicit.
    return new Response(null, {
      status: 303,
      headers: {
        Location: '/payments/return?connection=retry',
        'Cache-Control': 'no-store',
      },
    });
  }
});
