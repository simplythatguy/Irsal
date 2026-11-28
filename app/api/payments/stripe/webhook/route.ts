import { failure } from '@/lib/server';
import { readRequestBytes } from '@/lib/http-security';
import { verifyStripeWebhook } from '@/lib/stripe-payments';
import { processPaymentWebhook } from '@/lib/event-payment-store';

export async function POST(request: Request) {
  try {
    const bytes = await readRequestBytes(request, 262144);
    const event = await verifyStripeWebhook(
      bytes,
      request.headers.get('Stripe-Signature'),
    );
    await processPaymentWebhook(event);
    return Response.json(
      { received: true },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return failure(error);
  }
}
