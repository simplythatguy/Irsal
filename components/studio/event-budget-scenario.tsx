'use client';
import { useState } from 'react';
import { Input } from '@/components/ui/input';
import {
  budgetBreakEven,
  budgetScenarioSchema,
  parseTwoDecimalInput,
} from '@/lib/event-plan-enhancements';
import { useReadCache } from './read-cache';
import styles from './event-plan-tools.module.css';

type Assumptions = {
  price: string;
  percent: string;
  fixed: string;
  capacity: string;
};
export function EventBudgetScenario({
  eventId,
  currency,
  plannedCosts,
}: {
  eventId: string;
  currency: string;
  plannedCosts: number;
}) {
  const cache = useReadCache();
  const key = 'event-budget-scenario:' + eventId + ':' + currency;
  const [values, setValues] = useState<Assumptions>(
    () =>
      cache.peekState<Assumptions>(key) ?? {
        price: '',
        percent: '0',
        fixed: '0',
        capacity: '',
      },
  );
  function change(field: keyof Assumptions, value: string) {
    const next = { ...values, [field]: value };
    setValues(next);
    cache.rememberState(key, next);
  }
  const parsed = budgetScenarioSchema.safeParse({
    ticketPrice: parseTwoDecimalInput(values.price),
    feeBasisPoints: parseTwoDecimalInput(values.percent),
    fixedFee: parseTwoDecimalInput(values.fixed),
    capacity: /^\d+$/.test(values.capacity) ? Number(values.capacity) : null,
    plannedCosts,
  });
  const result = parsed.success ? budgetBreakEven(parsed.data) : null;
  const money = (cents: number) =>
    new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(
      cents / 100,
    );
  return (
    <details className={styles.details}>
      <summary>Break-even scenario</summary>
      <div className={styles.form}>
        <p className={styles.hint}>
          Planning assumptions only. Ticket prices stay unchanged. Every place
          sells at this price, one ticket per transaction, with fees per
          ticket. Taxes, refunds, other income and additional costs are
          excluded.
        </p>
        <div className={styles.fields}>
          <label className={styles.field} htmlFor="scenario-price">
            Assumed ticket price · {currency}
            <Input
              id="scenario-price"
              inputMode="decimal"
              placeholder="25.00"
              value={values.price}
              onChange={(event) => change('price', event.target.value)}
            />
          </label>
          <label className={styles.field} htmlFor="scenario-capacity">
            Assumed paid capacity
            <Input
              id="scenario-capacity"
              inputMode="numeric"
              placeholder="100"
              value={values.capacity}
              onChange={(event) => change('capacity', event.target.value)}
            />
          </label>
          <label className={styles.field} htmlFor="scenario-fee-percent">
            Assumed fee · %
            <Input
              id="scenario-fee-percent"
              inputMode="decimal"
              value={values.percent}
              onChange={(event) => change('percent', event.target.value)}
            />
          </label>
          <label className={styles.field} htmlFor="scenario-fee-fixed">
            Assumed fixed fee per ticket · {currency}
            <Input
              id="scenario-fee-fixed"
              inputMode="decimal"
              value={values.fixed}
              onChange={(event) => change('fixed', event.target.value)}
            />
          </label>
        </div>
        {!result ? (
          <p className={styles.hint}>
            Enter a valid price, fee from 0 to 100%, fixed fee and paid capacity
            to calculate.
          </p>
        ) : (
          <div aria-live="polite">
            <dl className={styles.results}>
              <div>
                <dt>Planned costs to cover</dt>
                <dd>{money(plannedCosts)}</dd>
              </div>
              <div>
                <dt>Assumed fees per ticket</dt>
                <dd>{money(result.feePerTicket)}</dd>
              </div>
              <div>
                <dt>Net per ticket</dt>
                <dd>{money(result.netPerTicket)}</dd>
              </div>
              {result.kind === 'ready' && (
                <div>
                  <dt>Tickets to break even</dt>
                  <dd>{result.breakEvenTickets.toLocaleString()}</dd>
                </div>
              )}
              {result.kind === 'ready' && (
                <div>
                  <dt>
                    Scenario balance at {result.capacity.toLocaleString()} paid
                    tickets
                  </dt>
                  <dd>{money(result.capacityBalance)}</dd>
                </div>
              )}
            </dl>
            <p className={styles.hint}>
              {result.kind === 'no-margin'
                ? 'This price does not cover the assumed fees. There is no positive amount per ticket to cover costs.'
                : result.withinCapacity
                  ? 'Break-even fits within the assumed paid capacity.'
                  : `Break-even needs ${(result.breakEvenTickets - result.capacity).toLocaleString()} more paid tickets than the assumed capacity.`}
            </p>
          </div>
        )}
      </div>
    </details>
  );
}
