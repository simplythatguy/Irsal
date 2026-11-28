import { formatMoney } from '@/lib/event-money';
import type { OrderPrice } from '@/lib/event-discounts';

export function OrderPriceSummary({
  price,
  totalLabel = 'Order total',
}: {
  price: OrderPrice;
  totalLabel?: string;
}) {
  return (
    <div
      className="public-order-lines public-order-price"
      aria-label="Order pricing"
    >
      <div>
        <span>Subtotal</span>
        <strong>{formatMoney(price.subtotal, price.currency)}</strong>
      </div>
      {price.discount > 0 && (
        <div>
          <span>
            {price.label || 'Discount'}
            {price.code ? ' · ' + price.code : ''}
          </span>
          <strong>−{formatMoney(price.discount, price.currency)}</strong>
        </div>
      )}
      <div>
        <span>{totalLabel}</span>
        <strong>{formatMoney(price.total, price.currency)}</strong>
      </div>
    </div>
  );
}
