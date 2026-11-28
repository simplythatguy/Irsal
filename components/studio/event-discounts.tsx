'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { api } from '@/lib/client';
import { useCachedRead } from '@/hooks/use-cached-read';
import {
  discountOfferSchema,
  discountSettingsSchema,
  type DiscountOffer,
  type EventDiscountRecord,
} from '@/lib/event-discounts';
import {
  currencyScale,
  formatMoney,
  parseMoney,
  type TicketCurrency,
} from '@/lib/event-money';
import type { TicketingRecord, TicketType } from '@/lib/event-ticketing';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { useReadCache } from './read-cache';
import { EventConfirmation } from './event-confirmation';
import { EventEmpty, EventReadState, EventSection } from './event-product-ui';
import styles from './event-discounts.module.css';
import { DateField } from './date-field';

export function EventDiscounts({
  eventId,
  readOnly = false,
}: {
  eventId: string;
  readOnly?: boolean;
}) {
  return (
    <DiscountSettings key={eventId} eventId={eventId} readOnly={readOnly} />
  );
}
function DiscountSettings({
  eventId,
  readOnly,
}: {
  eventId: string;
  readOnly: boolean;
}) {
  const url = '/api/events/' + eventId + '/discounts',
    cache = useReadCache();
  const read = useCachedRead<EventDiscountRecord>(url);
  const tickets = useCachedRead<TicketingRecord>(
    '/api/events/' + eventId + '/ticketing',
  );
  const draftKey = 'event-discounts-draft:' + eventId,
    operationKey = 'event-discounts-operation:' + eventId;
  const [draft, setDraft] = useState<EventDiscountRecord | null>(
    () => cache.peekState<EventDiscountRecord>(draftKey) ?? null,
  );
  const [editing, setEditing] = useState<DiscountOffer | null>(null),
    [review, setReview] = useState<EventDiscountRecord | null>(null);
  const [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [operation, setOperation] =
    useState<Promise<EventDiscountRecord> | null>(
      () => cache.peekState(operationKey) ?? null,
    );
  const lock = useRef(false);
  const saved = read.data,
    current = draft ?? saved;
  const dirty =
    (!!draft && JSON.stringify(draft.settings) !== JSON.stringify(saved?.settings)) ||
    (!!current && !!tickets.data && current.settings.currency !== tickets.data.settings.currency);
  useEffect(() => {
    if (!operation) return;
    let active = true;
    void operation
      .then(() => {
        if (active) {
          setDraft(null);
          setNotice('Discount settings saved.');
        }
      })
      .catch((cause: unknown) => {
        if (active)
          setError(
            cause instanceof Error
              ? cause.message
              : 'Discount settings could not be saved.',
          );
      })
      .finally(() => {
        if (active) setOperation(null);
      });
    return () => {
      active = false;
    };
  }, [operation]);
  const busy = !!operation;
  function change(offers: DiscountOffer[]) {
    if (!current || busy || readOnly || cache.peekState(operationKey)) return;
    const next = { ...current, settings: { ...current.settings, offers } };
    setDraft(next);
    cache.rememberState(draftKey, next);
    setNotice('');
  }
  function save(value: EventDiscountRecord) {
    if (readOnly || lock.current || cache.peekState(operationKey)) return;
    lock.current = true;
    setError('');
    const promise = api<EventDiscountRecord>(url, {
      method: 'PUT',
      body: JSON.stringify({
        revision: value.revision,
        settings: value.settings,
        confirmed: true,
      }),
    })
      .then((result) => {
        if (cache.peekState(operationKey) === promise) {
          cache.remember(url, result);
          cache.rememberState(draftKey, null);
        }
        return result;
      })
      .finally(() => {
        if (cache.peekState(operationKey) === promise)
          cache.rememberState(operationKey, null);
        lock.current = false;
      });
    void promise.catch(() => {});
    void cache.rememberState(operationKey, promise);
    setOperation(promise);
  }
  function newOffer() {
    setEditing({
      id: crypto.randomUUID(),
      name: '',
      enabled: true,
      kind: 'code',
      code: '',
      reduction: { kind: 'percent', basisPoints: 1000 },
      ticketIds: [],
      opensAt: null,
      closesAt: null,
      maxUses: null,
    });
  }
  return (
    <EventSection
      action={
        <Button
          variant="outline"
          size="sm"
          disabled={
            readOnly ||
            busy ||
            !current ||
            !tickets.data ||
            current.settings.offers.length >= 50
          }
          onClick={newOffer}
        >
          <Plus size={15} />
          Add discount
        </Button>
      }
    >
      <EventReadState
        busy={read.busy || tickets.busy}
        error={read.error || tickets.error}
        hasData={!!current && !!tickets.data}
        retry={() => {
          void read.load(true);
          void tickets.load(true);
        }}
      />
      {current && (
        <>
          {!current.settings.offers.length && (
            <EventEmpty title="No discounts" />
          )}
          <div className={styles.list}>
            {current.settings.offers.map((offer) => {
              const uses = saved?.uses[offer.id];
              return (
                <div className={styles.row} key={offer.id}>
                  <div>
                    <strong>{offer.name}</strong>
                    <span>
                      {offer.kind === 'code'
                        ? 'Code ' + offer.code
                        : offer.minimumQuantity + '+ tickets'}{' '}
                      ·{' '}
                      {offer.reduction.kind === 'percent'
                        ? offer.reduction.basisPoints / 100 + '% off'
                        : formatMoney(
                            offer.reduction.amount,
                            current.settings.currency,
                          ) + ' off'}{' '}
                      · {offer.enabled ? 'Enabled' : 'Disabled'}
                    </span>
                    <span>
                      {uses?.consumed ?? 0} used · {uses?.reserved ?? 0}{' '}
                      reserved
                      {offer.maxUses ? ' · ' + offer.maxUses + ' maximum' : ''}
                      {offer.ticketIds.length
                        ? ' · Selected tickets'
                        : ' · All tickets'}
                    </span>
                    {(offer.opensAt || offer.closesAt) && (
                      <span>
                        {offer.opensAt
                          ? 'From ' + new Date(offer.opensAt).toLocaleString()
                          : 'No start limit'}
                        {offer.closesAt
                          ? ' until ' +
                            new Date(offer.closesAt).toLocaleString()
                          : ''}
                      </span>
                    )}
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={readOnly || busy}
                    onClick={() => setEditing(offer)}
                  >
                    Edit
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={'Remove ' + offer.name}
                    disabled={readOnly || busy}
                    onClick={() =>
                      change(
                        current.settings.offers.filter(
                          (o) => o.id !== offer.id,
                        ),
                      )
                    }
                  >
                    <Trash2 size={16} />
                  </Button>
                </div>
              );
            })}
          </div>
          <p className="event-field-hint">
            The best eligible offer applies once per order. Offers do not stack.
            Paid checkouts reserve a use until payment or verified expiry.
            Refunds and cancellations keep the use consumed.
          </p>
          {tickets.data &&
            tickets.data.settings.currency !== current.settings.currency && (
              <p role="alert" className="event-product-error">
                Ticket currency changed. Review fixed amounts before saving
                discounts in {tickets.data.settings.currency.toUpperCase()}.
              </p>
            )}
          {dirty && (
            <div className={styles.actions}>
              <Button
                disabled={readOnly || busy || !tickets.data}
                onClick={() => {
                  const parsed = discountSettingsSchema.safeParse({
                    ...current.settings,
                    currency:
                      tickets.data?.settings.currency ??
                      current.settings.currency,
                  });
                  if (!parsed.success) {
                    setError(
                      parsed.error.issues[0]?.message ??
                        'Review discount settings.',
                    );
                    return;
                  }
                  setReview({ ...current, settings: parsed.data });
                }}
              >
                {busy ? 'Saving…' : 'Review discounts'}
              </Button>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => {
                  setDraft(null);
                  cache.rememberState(draftKey, null);
                  setError('');
                }}
              >
                Discard changes
              </Button>
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  void read.load(true);
                  void tickets.load(true);
                }}
              >
                Reload saved settings
              </Button>
            </div>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="event-product-error">
          {error}
        </p>
      )}
      {notice && <output>{notice}</output>}
      {editing && tickets.data && current && (
        <OfferEditor
          initial={editing}
          currency={tickets.data.settings.currency}
          tickets={tickets.data.settings.tickets}
          onClose={() => setEditing(null)}
          onSave={(offer) => {
            const exists = current.settings.offers.some(
              (o) => o.id === offer.id,
            );
            change(
              exists
                ? current.settings.offers.map((o) =>
                    o.id === offer.id ? offer : o,
                  )
                : [...current.settings.offers, offer],
            );
            setEditing(null);
          }}
        />
      )}
      <EventConfirmation
        open={!!review}
        title="Save discount settings?"
        description={
          'These offers change the totals shown to new buyers in ' +
          (review?.settings.currency.toUpperCase() ?? '') +
          '. Existing orders keep their original prices. Buyers with an older quote must review a new total.'
        }
        action="Save discounts"
        destructive={false}
        onClose={() => setReview(null)}
        onConfirm={() => {
          if (review) save(review);
        }}
      />
    </EventSection>
  );
}
const localTime = (value: string | null) =>
  value
    ? new Date(
        new Date(value).getTime() - new Date(value).getTimezoneOffset() * 60000,
      )
        .toISOString()
        .slice(0, 16)
    : '';
const isoTime = (value: string) =>
  value ? new Date(value).toISOString() : null;
function OfferEditor({
  initial,
  currency,
  tickets,
  onClose,
  onSave,
}: {
  initial: DiscountOffer;
  currency: TicketCurrency;
  tickets: TicketType[];
  onClose: () => void;
  onSave: (offer: DiscountOffer) => void;
}) {
  const [offer, setOffer] = useState(initial),
    [amount, setAmount] = useState(
      initial.reduction.kind === 'fixed'
        ? String(initial.reduction.amount / currencyScale(currency))
        : String(initial.reduction.basisPoints / 100),
    );
  const [reduction, setReduction] = useState(initial.reduction.kind),
    [error, setError] = useState('');
  const prefix = useId();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="event-product-dialog event-reviewed-dialog">
        <DialogHeader>
          <DialogTitle>
            {initial.name ? 'Edit discount' : 'Add discount'}
          </DialogTitle>
          <DialogDescription>
            Uses count orders, not individual tickets. Dates use your device’s
            time zone.
          </DialogDescription>
        </DialogHeader>
        <form
          className={styles.editor}
          onSubmit={(e) => {
            e.preventDefault();
            const value =
              reduction === 'fixed'
                ? parseMoney(amount, currency)
                : /^\d{1,3}(?:\.\d{1,2})?$/.test(amount)
                  ? Math.round(Number(amount) * 100)
                  : null;
            if (value === null) {
              setError('Enter a valid discount amount.');
              return;
            }
            const parsed = discountOfferSchema.safeParse({
              ...offer,
              reduction:
                reduction === 'fixed'
                  ? { kind: 'fixed', amount: value }
                  : { kind: 'percent', basisPoints: value },
            });
            if (!parsed.success) {
              setError(
                parsed.error.issues[0]?.message ?? 'Review the discount.',
              );
              return;
            }
            onSave(parsed.data);
          }}
        >
          <label htmlFor={prefix + '-name'}>
            Offer name
            <Input
              id={prefix + '-name'}
              value={offer.name}
              required
              maxLength={100}
              onChange={(e) => setOffer({ ...offer, name: e.target.value })}
            />
          </label>
          <label htmlFor={prefix + '-kind'}>
            Offer type
            <select
              id={prefix + '-kind'}
              value={offer.kind}
              onChange={(e) =>
                setOffer(
                  e.target.value === 'code'
                    ? { ...offer, kind: 'code', code: '' }
                    : { ...offer, kind: 'quantity', minimumQuantity: 2 },
                )
              }
            >
              <option value="code">Discount code</option>
              <option value="quantity">Group offer</option>
            </select>
          </label>
          {offer.kind === 'code' ? (
            <label htmlFor={prefix + '-code'}>
              Code
              <Input
                id={prefix + '-code'}
                value={offer.code}
                required
                minLength={2}
                maxLength={40}
                onChange={(e) =>
                  setOffer({ ...offer, code: e.target.value.toUpperCase() })
                }
              />
            </label>
          ) : (
            <label htmlFor={prefix + '-quantity'}>
              Minimum eligible tickets
              <Input
                id={prefix + '-quantity'}
                type="number"
                min={2}
                max={10}
                required
                value={offer.minimumQuantity}
                onChange={(e) =>
                  setOffer({
                    ...offer,
                    minimumQuantity: Number.isFinite(e.target.valueAsNumber)
                      ? e.target.valueAsNumber
                      : 2,
                  })
                }
              />
            </label>
          )}
          <label htmlFor={prefix + '-reduction'}>
            Discount type
            <select
              id={prefix + '-reduction'}
              value={reduction}
              onChange={(e) => {
                setReduction(e.target.value === 'fixed' ? 'fixed' : 'percent');
                setAmount('');
              }}
            >
              <option value="percent">Percentage</option>
              <option value="fixed">
                Fixed amount per order ({currency.toUpperCase()})
              </option>
            </select>
          </label>
          <label htmlFor={prefix + '-amount'}>
            {reduction === 'percent'
              ? 'Percent off'
              : 'Amount off (' + currency.toUpperCase() + ')'}
            <Input
              id={prefix + '-amount'}
              inputMode="decimal"
              value={amount}
              required
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          <label htmlFor={prefix + '-uses'}>
            Maximum orders (optional)
            <Input
              id={prefix + '-uses'}
              type="number"
              min={1}
              max={1000000}
              value={offer.maxUses ?? ''}
              onChange={(e) =>
                setOffer({
                  ...offer,
                  maxUses:
                    e.target.value === '' ? null : e.target.valueAsNumber,
                })
              }
            />
          </label>
          <label htmlFor={prefix + '-opens'}>
            Starts (optional)
            <DateField
              mode="datetime"
              label="Starts"
              optional
              id={prefix + '-opens'}
              value={localTime(offer.opensAt)}
              onValueChange={(value) => setOffer({ ...offer, opensAt: isoTime(value) })}
            />
          </label>
          <label htmlFor={prefix + '-closes'}>
            Ends (optional)
            <DateField
              mode="datetime"
              label="Ends"
              optional
              id={prefix + '-closes'}
              value={localTime(offer.closesAt)}
              onValueChange={(value) => setOffer({ ...offer, closesAt: isoTime(value) })}
            />
          </label>
          <fieldset className={styles.scope}>
            <legend>Eligible tickets (none selected means all)</legend>
            {offer.ticketIds.some(
              (id) => !tickets.some((ticket) => ticket.id === id),
            ) && (
              <div>
                <p>A selected ticket was removed.</p>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setOffer({ ...offer, ticketIds: [] })}
                >
                  Apply to all tickets
                </Button>
              </div>
            )}

            {tickets.map((ticket) => (
              <label key={ticket.id}>
                <input
                  type="checkbox"
                  checked={offer.ticketIds.includes(ticket.id)}
                  onChange={(e) =>
                    setOffer({
                      ...offer,
                      ticketIds: e.target.checked
                        ? [...offer.ticketIds, ticket.id]
                        : offer.ticketIds.filter((id) => id !== ticket.id),
                    })
                  }
                />
                {ticket.name}
              </label>
            ))}
          </fieldset>
          <label className={styles.scope}>
            <input
              type="checkbox"
              checked={offer.enabled}
              onChange={(e) =>
                setOffer({ ...offer, enabled: e.target.checked })
              }
            />
            Enabled
          </label>
          {error && (
            <p role="alert" className="event-product-error">
              {error}
            </p>
          )}
          <div className={styles.actions}>
            <Button type="submit">Keep discount</Button>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
