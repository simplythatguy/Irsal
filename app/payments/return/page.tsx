'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import './payment-return.css';
export default function PaymentConnectionReturn() {
  const retry = useSearchParams().get('connection') === 'retry';
  return (
    <main className="payment-return">
      <div>
        <h1>Return to Irsal</h1>
        {retry && (
          <p role="alert">
            The Stripe connection was not completed. Return to Payments and
            start the connection again.
          </p>
        )}
        <p>
          Your organization’s Payments tab shows the verified connection status.
          Stripe may still need information before payments or payouts are
          available.
        </p>
        <div className="payment-return-actions">
          <Button render={<Link href="/#studio" />}>Open Irsal</Button>
          <Button variant="outline" onClick={() => window.close()}>
            Close this window
          </Button>
        </div>
      </div>
    </main>
  );
}
