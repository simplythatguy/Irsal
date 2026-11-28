import { withAuth } from '@/lib/auth';
import { failure } from '@/lib/server';
import { ownedEvent, readEventPlan, readEventRegistration } from '@/lib/event-operations-store';
import { readEventTicketing } from '@/lib/event-ticketing-store';
import { eventPaymentAvailability } from '@/lib/event-payment-store';
import { eventReadiness } from '@/lib/event-readiness';
import { emailConfigurationDiagnostic } from '@/lib/email-provider';

type Context = { params: Promise<{ id: string }> };
export const GET = withAuth(async (_request: Request, context: Context) => {
  try {
    const { id } = await context.params;
    const campaign = await ownedEvent(id);
    const [registration, ticketing, plan, payments] = await Promise.all([
      readEventRegistration(id), readEventTicketing(id), readEventPlan(id), eventPaymentAvailability(id),
    ]);
    return Response.json(eventReadiness({ campaign, registration, ticketing, plan, payments, emailConfigured: emailConfigurationDiagnostic().configured }), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return failure(error);
  }
});
