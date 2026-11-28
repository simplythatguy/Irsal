import {
  emailConfiguration,
  readProviderEmail,
  sendProviderEmail,
  verifyEmailSender,
} from '../../lib/email-provider';
import { exchangeStripeCode, stripeAccount } from '../../lib/stripe-connect';
import {
  StripePaymentError,
  stripePaymentRequest,
} from '../../lib/stripe-payments';
import { ApiError } from '../../lib/server';

async function operation(path: string) {
  switch (path) {
    case '/email-sender':
      return { verified: await verifyEmailSender(emailConfiguration()) };
    case '/email-send':
      return sendProviderEmail(
        emailConfiguration(),
        {
          from: 'events@example.test',
          to: ['guest@example.test'],
          subject: 'Your reservation',
          text: 'Keep this confirmation.',
        },
        'irsal:email:worker-fixture',
      );
    case '/email-read':
      return {
        receipt: await readProviderEmail(
          emailConfiguration(),
          'a0000000-0000-4000-8000-000000000004',
        ),
      };
    case '/stripe-account':
      return stripeAccount('acct_organizer');
    case '/stripe-connect':
      return { accountId: await exchangeStripeCode('ac_worker_fixture') };
    case '/stripe-checkout':
      return stripePaymentRequest(
        '/checkout/sessions',
        'acct_organizer',
        'test',
        'mode=payment&client_reference_id=fixture',
        'irsal:checkout:worker-fixture',
      );
    case '/stripe-read':
      return stripePaymentRequest(
        '/checkout/sessions/cs_test_fixture',
        'acct_organizer',
        'test',
      );
    case '/stripe-refund':
      return stripePaymentRequest(
        '/refunds',
        'acct_organizer',
        'test',
        'payment_intent=pi_fixture&amount=100',
        'irsal:refund:worker-fixture',
      );
    default:
      throw new ApiError('Unknown fixture operation.', 404);
  }
}

const worker = {
  async fetch(request: Request) {
    try {
      return Response.json(await operation(new URL(request.url).pathname));
    } catch (error) {
      return Response.json(
        {
          error: error instanceof Error ? error.message : 'Failed',
          definitive:
            error instanceof StripePaymentError ? error.definitive : null,
        },
        { status: error instanceof ApiError ? error.status : 500 },
      );
    }
  },
};

export default worker;
