'use client';
import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, Clock3, Minus, Plus, Users, X } from 'lucide-react';
import { api } from '@/lib/client';
import {
  orderInputSchema,
  type OrderInput,
  type OrderReceipt,
} from '@/lib/event-orders';
import type { PublicEvent } from '@/lib/event-operations';
import type { RegistrationAnswers } from '@/lib/registration-answers';
import { validateRegistrationAnswers } from '@/lib/event-ticketing';
import { RegistrationQuestions } from './registration-questions';
import { AttendeeTicket } from './attendee-ticket';
import { LoadingIndicator } from '@/components/loading-indicator';
import { formatMoney, REFUND_POLICIES } from '@/lib/event-money';
import { postLinkFromSearch } from '@/lib/social-post-links';
import { OrderPaymentStatus } from './order-payment';
import { OrderPriceSummary } from './order-price';
import {
  EventMoreMenu,
  type MoreMenuItem,
} from '@/components/event-page/event-more-menu';
import { orderQuoteSchema, type OrderQuote } from '@/lib/event-discounts';
import {
  registrationDraftKey,
  registrationStorage,
  readRegistrationSelection,
  saveRegistrationSelection,
  clearRegistrationSelection,
} from '@/lib/registration-draft';
const AttendeeHub = lazy(() => import('./attendee-hub').then((module) => ({ default: module.AttendeeHub })));
const AttendeeSessions = lazy(() => import('./attendee-sessions').then((module) => ({ default: module.AttendeeSessions })));

type DraftItem = OrderInput['items'][number];
type EditItem = {
  id: string;
  answers: RegistrationAnswers;
  attendees: {
    id: string;
    name: string;
    email: string;
    answers: RegistrationAnswers;
  }[];
};
const token = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
const savedAnswers = (
  answers: { id: string; value: RegistrationAnswers[string] }[],
) => Object.fromEntries(answers.map((answer) => [answer.id, answer.value]));
export type OrderReceiptOrigin = 'restored' | 'returned' | 'submitted' | 'updated';
export function OrderCheckout({
  event: initial,
  onEvent,
  onReceipt,
  onResume,
  cancelRequest = 0,
  active = true,
}: {
  event: PublicEvent;
  onEvent: (event: PublicEvent) => void;
  /** The page follows the receipt so its status line and main button stay current. */
  onReceipt?: (receipt: OrderReceipt, origin: OrderReceiptOrigin) => void;
  /** A saved ticket selection or unacknowledged attempt was restored and needs the form open. */
  onResume?: () => void;
  /** Cancel registration and Leave waitlist in the page's More menu open the exact cancel review. */
  cancelRequest?: number;
  /** The registration sheet is open; a single free ticket skips straight to details. */
  active?: boolean;
}) {
  const event = initial,
    endpoint = '/api/events/public/' + event.slug + '/orders',
    key = 'event-order-pending:' + (event.registrationSlug ?? event.slug),
    receiptKey =
      'event-order-receipt:' + (event.registrationSlug ?? event.slug),
    selectionKey = registrationDraftKey(event);
  const [discountCode, setDiscountCode] = useState(''),
    [quote, setQuote] = useState<OrderQuote | null>(null);
  const [step, setStep] = useState<'tickets' | 'details'>('tickets');
  const [separatePaymentWindow, setSeparatePaymentWindow] = useState(false);
  const [items, setItems] = useState<DraftItem[]>([]),
    [name, setName] = useState(''),
    [email, setEmail] = useState(''),
    [website, setWebsite] = useState('');
  const [accessCode, setAccessCode] = useState(''),
    [receipt, setReceipt] = useState<OrderReceipt | null>(null),
    [manageToken, setManageToken] = useState('');
  const [pending, setPending] = useState<OrderInput | null>(null),
    [restoring, setRestoring] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [selectionRestored, setSelectionRestored] = useState(false),
    [selectionStorageAvailable, setSelectionStorageAvailable] = useState(true),
    [invalidFields, setInvalidFields] = useState<
      { id: string; label: string }[]
    >([]);
  const [editing, setEditing] = useState<EditItem[] | null>(null),
    [cancelReview, setCancelReview] = useState(false),
    [selected, setSelected] = useState('');
  useEffect(() => {
    if (cancelRequest) queueMicrotask(() => setCancelReview(true));
  }, [cancelRequest]);
  const report = useRef({ onReceipt, onResume });
  useEffect(() => {
    report.current = { onReceipt, onResume };
  });
  const lock = useRef(false),
    alive = useRef(true),
    // A single free ticket opens straight to details, but never over a restored or cleared choice.
    autoAdvanced = useRef(false),
    heading = useRef<HTMLHeadingElement>(null),
    errorSummary = useRef<HTMLParagraphElement>(null),
    prefix = useId();
  const choices = useMemo(
    () =>
      event.ticketing?.tickets.length
        ? event.ticketing.tickets
        : event.ticketing?.hasHiddenTickets
          ? []
          : [
              {
                id: null,
                name: 'General admission',
                description: '',
                price: 0,
                minPerOrder: 1,
                maxPerOrder: 10,
                available:
                  !event.full || event.ticketing?.waitlistEnabled !== false,
                unavailableReason: null,
                full: event.full,
                remaining: null,
              },
            ],
    [event.ticketing, event.full],
  );
  const draftDefinition = useRef({ choices, selectionKey });
  useEffect(() => {
    draftDefinition.current = { choices, selectionKey };
  }, [choices, selectionKey]);
  const total = items.reduce((sum, item) => sum + item.quantity, 0);
  const currency = event.ticketing?.currency ?? 'cad';
  const amount = items.reduce(
    (sum, item) =>
      sum +
      item.quantity * (choices.find((t) => t.id === item.ticketId)?.price ?? 0),
    0,
  );
  const payable = pending?.acceptedTotal ?? quote?.total ?? amount;
  const collect = !!event.ticketing?.collectAttendees;
  const orderTickets =
    receipt?.items.flatMap((item) =>
      item.admissions.map((person) => ({ item, person })),
    ) ?? [];
  const shown =
    orderTickets.find((ticket) => ticket.person.id === selected) ??
    orderTickets[0];
  const questions = event.ticketing?.questions ?? [];
  const answered = (ticketId: string | null, answers: RegistrationAnswers) => {
    try {
      validateRegistrationAnswers(questions, ticketId ?? undefined, answers);
      return true;
    } catch {
      return false;
    }
  };
  const detailsReady =
    !!name.trim() &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) &&
    items.every((item) =>
      collect
        ? item.attendees.every(
            (person) => !!person.name.trim() && answered(item.ticketId, person.answers),
          )
        : answered(item.ticketId, item.answers),
    );
  const singleFree =
    choices.length === 1 && choices[0].price === 0 && !event.ticketing?.hasHiddenTickets;
  // One free ticket type: the sheet title already says what this is.
  const plainDetails = singleFree && step === 'details' && !collect && items.length === 1;
  // A free single ticket that allows more than one per order changes its count with a stepper.
  const singleMax = singleFree ? Math.min(choices[0].maxPerOrder, 10) : 0;
  const stepper =
    singleFree && step === 'details' && items.length === 1 && singleMax > choices[0].minPerOrder;
  const orderMenu: MoreMenuItem[] = receipt
    ? [
        {
          label: 'Copy private link',
          onSelect: () =>
            void action(async () => {
              await navigator.clipboard.writeText(
                location.origin + location.pathname + '#order=' + manageToken,
              );
              setNotice('Private confirmation link copied.');
            }),
        },
        ...(receipt.allowEdits
          ? [{ label: 'Edit attendee details', onSelect: beginEditing }]
          : []),
        {
          label: 'Refresh confirmation',
          onSelect: () => void manage({ action: 'read' }),
        },
        ...(receipt.canCancel
          ? [
              {
                label: 'Cancel order',
                danger: true,
                onSelect: () => setCancelReview(true),
              },
            ]
          : []),
      ]
    : [];
  const receiptTitle = receipt
    ? receipt.status === 'pending'
      ? receipt.payment?.state === 'open'
        ? 'Complete your payment.'
        : receipt.payment?.state === 'paid'
          ? 'Payment received. Preparing your tickets.'
          : receipt.payment?.state === 'expired'
            ? 'Your payment reservation expired.'
            : receipt.payment?.state === 'failed'
              ? 'Payment could not be started.'
              : 'Checking your payment.'
      : receipt.status === 'going'
        ? 'Your tickets are ready.'
        : receipt.status === 'waitlist'
          ? 'You’re on the waitlist.'
          : receipt.status === 'cancelled'
            ? 'Order cancelled'
            : 'Your order'
    : '';
  useEffect(() => {
    if (receiptTitle) heading.current?.focus();
  }, [receiptTitle]);
  useEffect(() => {
    if (error) errorSummary.current?.focus();
  }, [error]);
  useEffect(() => {
    alive.current = true;
    let active = true;
    let capability =
      new URLSearchParams(location.hash.slice(1)).get('order') ?? '';
    const returning =
      new URLSearchParams(location.search).get('payment_return') === '1';
    if (!capability && returning) {
      try {
        capability = sessionStorage.getItem(receiptKey) ?? '';
      } catch {
        /* A separate payment window keeps the original receipt open. */
      }
    }
    queueMicrotask(() => {
      if (!active) return;
      if (/^[a-f0-9]{64}$/.test(capability)) {
        setManageToken(capability);
        try {
          sessionStorage.setItem(receiptKey, capability);
        } catch {
          setSeparatePaymentWindow(true);
        }
        if (returning)
          history.replaceState(
            null,
            '',
            location.pathname + '#order=' + capability,
          );
        void api<OrderReceipt>(endpoint + '?manage=true', {
          method: 'POST',
          body: JSON.stringify({
            manageToken: capability,
            action: returning ? 'refresh' : 'read',
          }),
        })
          .then((result) => {
            if (!active) return;
            setReceipt(result);
            report.current.onReceipt?.(result, returning ? 'returned' : 'restored');
          })
          .catch((cause: Error) => {
            if (active) setError(cause.message);
          })
          .finally(() => {
            if (active) setRestoring(false);
          });
      } else {
        try {
          const selection = readRegistrationSelection(
            registrationStorage(),
            draftDefinition.current.selectionKey,
          );
          if (selection) {
            const restored = selection.items.filter((item) => {
              const choice = draftDefinition.current.choices.find(
                (ticket) => ticket.id === item.ticketId,
              );
              return (
                choice && (choice.available || choice.unavailableReason === 'payment') &&
                item.quantity >= choice.minPerOrder &&
                item.quantity <= choice.maxPerOrder
              );
            });
            if (
              restored.length &&
              restored.reduce((sum, item) => sum + item.quantity, 0) <= 10
            ) {
              setItems(
                restored.map((item) => ({
                  ...item,
                  answers: {},
                  attendees: Array.from({ length: item.quantity }, () => ({
                    name: '',
                    email: '',
                    answers: {},
                  })),
                })),
              );
              setStep(selection.step);
              setSelectionRestored(true);
              autoAdvanced.current = true;
              report.current.onResume?.();
            }
          }
          const raw = sessionStorage.getItem(key);
          if (raw) {
            const result = orderInputSchema.safeParse(JSON.parse(raw));
            if (result.success) {
              const value = result.data;
              setPending(value);
              setItems(value.items);
              setName(value.name);
              setEmail(value.email);
              setAccessCode(value.accessCode);
              setDiscountCode(value.discountCode ?? '');
              setStep('details');
              setSelectionRestored(false);
              autoAdvanced.current = true;
              report.current.onResume?.();
            }
          }
        } catch {
          /* An in-memory request can still be retried when storage is unavailable. */
        }
        setRestoring(false);
      }
    });
    return () => {
      active = false;
      alive.current = false;
    };
    // Restore on checkout entry. Same-event form changes preserve the live draft.
  }, [endpoint, key, receiptKey]);
  useEffect(() => {
    if (restoring || receipt || pending || manageToken) return;
    const saved = saveRegistrationSelection(
      registrationStorage(),
      selectionKey,
      {
        step,
        items: items.filter(
          (item) =>
            !event.ticketing?.tickets.find(
              (ticket) => ticket.id === item.ticketId,
            )?.hidden,
        ),
      },
    );
    queueMicrotask(() => setSelectionStorageAvailable(saved));
  }, [
    restoring,
    receipt,
    pending,
    manageToken,
    selectionKey,
    step,
    items,
    event.ticketing?.tickets,
  ]);
  function clearDraft() {
    clearRegistrationSelection(registrationStorage(), selectionKey);
    setItems([]);
    setName('');
    setEmail('');
    setWebsite('');
    setAccessCode('');
    setDiscountCode('');
    setQuote(null);
    setStep('tickets');
    setSelectionRestored(false);
    autoAdvanced.current = true;
    setInvalidFields([]);
    setError('');
    setNotice('Registration cleared from this tab.');
    requestAnimationFrame(() => heading.current?.focus());
  }
  function quantity(ticketId: string | null, count: number) {
    setQuote(null);
    setItems((current) => {
      if (!count) return current.filter((item) => item.ticketId !== ticketId);
      const previous = current.find((item) => item.ticketId === ticketId);
      const next: DraftItem = {
        ticketId,
        quantity: count,
        answers: previous?.answers ?? {},
        attendees: Array.from(
          { length: count },
          (_, i) =>
            previous?.attendees[i] ?? { name: '', email: '', answers: {} },
        ),
      };
      return previous
        ? current.map((item) => (item === previous ? next : item))
        : [...current, next];
    });
  }
  function patchItem(index: number, patch: Partial<DraftItem>) {
    setItems((current) =>
      current.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    );
  }
  async function action(run: () => Promise<void>, propagate = false) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await run();
    } catch (cause) {
      if (propagate) throw cause;
      if (alive.current) setError((cause as Error).message);
    } finally {
      lock.current = false;
      if (alive.current) setBusy(false);
    }
  }
  async function fetchQuote(draft: DraftItem[]) {
    return orderQuoteSchema.parse(
      await api<unknown>('/api/events/public/' + event.slug + '/quote', {
        method: 'POST',
        body: JSON.stringify({
          items: draft.map(({ ticketId, quantity }) => ({
            ticketId,
            quantity,
          })),
          discountCode,
          accessCode,
        }),
      }),
    );
  }
  async function reviewTotal(advance = false, draft = items) {
    await action(async () => {
      const result = await fetchQuote(draft);
      if (!alive.current) return;
      setQuote(result);
      if (advance) {
        if (result.total > 0 && !event.ticketing?.paymentsAvailable)
          throw new Error('Card checkout is unavailable. A discount covering the full total is required to reserve these tickets.');
        setSelectionRestored(false);
        setStep('details');
        requestAnimationFrame(() => heading.current?.focus());
      }
    });
  }
  useEffect(() => {
    if (!active || autoAdvanced.current || restoring || receipt || pending || manageToken) return;
    if (!singleFree || step !== 'tickets' || items.length || !event.open) return;
    const choice = choices[0];
    if (!choice.available) return;
    autoAdvanced.current = true;
    const draft: DraftItem[] = [
      {
        ticketId: choice.id,
        quantity: choice.minPerOrder,
        answers: {},
        attendees: Array.from({ length: choice.minPerOrder }, () => ({
          name: '',
          email: '',
          answers: {},
        })),
      },
    ];
    queueMicrotask(() => {
      setItems(draft);
      void reviewTotal(true, draft);
    });
  });
  async function reserve() {
    await action(async () => {
      // A free single ticket's count changes in place; its total is quoted again as it is reserved.
      let accepted = quote;
      if (!pending && !accepted && singleFree) {
        accepted = await fetchQuote(items);
        if (!alive.current) return;
        setQuote(accepted);
      }
      if (!pending && !accepted)
        throw new Error('Review the current ticket total before reserving.');
      const value: OrderInput =
        pending ??
        orderInputSchema.parse({
          requestId: crypto.randomUUID(),
          manageToken: token(),
          name,
          email,
          website,
          quoteId: accepted?.id,
          discountCode,
          acceptedTotal: accepted?.total,
          acceptedCurrency: accepted?.currency,
          accessCode,
          trackingSource: (
            new URLSearchParams(location.search).get('ref') ?? ''
          )
            .replace(/[^a-zA-Z0-9._-]/g, '')
            .slice(0, 80),
          via: postLinkFromSearch(location.search),
          items: items.map((item) => ({
            ...item,
            attendees: collect ? item.attendees : [],
          })),
        });
      setPending(value);
      try {
        sessionStorage.setItem(key, JSON.stringify(value));
      } catch {
        /* Exact in-memory replay remains available. */
      }
      try {
        const result = await api<OrderReceipt>(endpoint, {
          method: 'POST',
          body: JSON.stringify(value),
        });
        if (!alive.current) return;
        setReceipt(result);
        report.current.onReceipt?.(result, 'submitted');
        clearRegistrationSelection(registrationStorage(), selectionKey);
        setSelectionRestored(false);
        setManageToken(value.manageToken);
        setPending(null);
        history.replaceState(
          null,
          '',
          location.pathname + '#order=' + value.manageToken,
        );
        try {
          sessionStorage.setItem(receiptKey, value.manageToken);
          sessionStorage.removeItem(key);
        } catch {
          setSeparatePaymentWindow(true);
        }
      } catch (cause) {
        const status = (cause as Error & { status?: number }).status;
        if (status && status >= 400 && status < 500 && status !== 429) {
          if (alive.current) {
            setPending(null);
            setQuote(null);
          }
          try {
            sessionStorage.removeItem(key);
          } catch {
            /* No persistent storage. */
          }
        }
        throw cause;
      }
    });
  }
  async function manage(body: Record<string, unknown>, propagate = false) {
    await action(async () => {
      const result = await api<OrderReceipt>(endpoint + '?manage=true', {
        method: 'POST',
        body: JSON.stringify({
          manageToken,
          revision: receipt?.revision,
          ...body,
        }),
      });
      if (alive.current) {
        setReceipt(result);
        report.current.onReceipt?.(result, 'updated');
        setEditing(null);
        setCancelReview(false);
        setNotice(
          body.action === 'update'
            ? 'Attendee details saved.'
            : body.action === 'request_refund'
              ? 'Refund request saved. Check this confirmation for the organizer’s response.'
              : body.action === 'cancel'
                ? 'Your order is cancelled.'
                : 'Confirmation updated.',
        );
      }
    }, propagate);
  }
  function beginEditing() {
    if (!receipt) return;
    setEditing(
      receipt.items.map((item) => ({
        id: item.id,
        answers: savedAnswers(item.answers),
        attendees: item.admissions.map((a) => ({
          id: a.id,
          name: a.name,
          email: a.email,
          answers: savedAnswers(a.answers),
        })),
      })),
    );
    setError('');
    setNotice('');
  }
  if (restoring) return <LoadingIndicator label="Opening registration" />;
  return (
    <div className="public-order-checkout">
      {receipt ? (
        <>
          {receipt.status !== 'going' && (
          <span className="public-event-receipt-icon">
            {receipt.status === 'pending' ? (
              <Clock3 size={22} />
            ) : receipt.status === 'cancelled' ? (
              <X size={22} />
            ) : receipt.status === 'waitlist' ? (
              <Users size={22} />
            ) : (
              <Check size={22} />
            )}
          </span>
          )}
          <h2
            ref={heading}
            tabIndex={-1}
            aria-live="polite"
            className={receipt.status === 'going' ? 'public-sr-only' : undefined}
          >
            {receiptTitle}
          </h2>
          {receipt.status !== 'going' && (
            <p>
              {receipt.status === 'pending'
                ? 'Keep this private order link to check your payment and collect your tickets.'
                : receipt.status === 'waitlist'
                  ? 'Your order is waiting together. No places are confirmed yet.'
                  : 'Your places have been released. Contact the host if your plans change.'}
            </p>
          )}
          {receipt.payment && (
            <OrderPaymentStatus
              payment={receipt.payment}
              busy={busy}
              contactEmail={event.ticketing?.contactEmail ?? ''}
              separateWindow={separatePaymentWindow}
              onRefresh={() => void manage({ action: 'refresh' })}
              onRequest={(refund) =>
                manage({ action: 'request_refund', refund }, true)
              }
              onRestart={() => {
                setReceipt(null);
                setManageToken('');
                setPending(null);
                setItems([]);
                setStep('tickets');
                setError('');
                setNotice('');
                history.replaceState(null, '', location.pathname);
                try {
                  sessionStorage.removeItem(key);
                  sessionStorage.removeItem(receiptKey);
                } catch {
                  /* No pending write remains. */
                }
              }}
            />
          )}
          {!receipt.payment && !!receipt.pricing?.subtotal && (
            <OrderPriceSummary price={receipt.pricing} />
          )}
          {!!receipt.items.length &&
            !receipt.items.every((item) => item.status === 'going') && (
            <div className="public-order-lines">
              {receipt.items.map((item) => (
                <div key={item.id}>
                  <span>
                    {item.quantity} × {item.ticketName}
                  </span>
                  <strong>
                    {item.status === 'going'
                      ? 'Confirmed'
                      : item.status === 'waitlist'
                        ? 'Waitlist'
                        : 'Cancelled'}
                  </strong>
                </div>
              ))}
            </div>
          )}
          {editing ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void manage({ action: 'update', items: editing });
              }}
            >
              {editing.map((item, i) => (
                <fieldset
                  className="public-order-attendees"
                  disabled={busy}
                  key={item.id}
                >
                  <legend>{receipt.items[i].ticketName}</legend>
                  {!receipt.collectAttendees && (
                    <RegistrationQuestions
                      questions={receipt.questions}
                      ticketId={receipt.items[i].ticketId ?? undefined}
                      answers={item.answers}
                      onChange={(answers) =>
                        setEditing((current) =>
                          current!.map((row, n) =>
                            n === i ? { ...row, answers } : row,
                          ),
                        )
                      }
                    />
                  )}
                  {item.attendees.map((person, j) => (
                    <PersonFields
                      key={person.id}
                      index={j}
                      person={person}
                      disabled={busy}
                      questions={
                        receipt.collectAttendees ? receipt.questions : []
                      }
                      ticketId={receipt.items[i].ticketId}
                      onChange={(patch) =>
                        setEditing((current) =>
                          current!.map((row, n) =>
                            n === i
                              ? {
                                  ...row,
                                  attendees: row.attendees.map((a, k) =>
                                    k === j ? { ...a, ...patch } : a,
                                  ),
                                }
                              : row,
                          ),
                        )
                      }
                    />
                  ))}
                </fieldset>
              ))}
              <button
                type="submit"
                className="public-event-primary"
                disabled={busy}
              >
                {busy ? 'Saving…' : 'Save attendee details'}
              </button>
              <button
                type="button"
                className="public-event-quiet"
                disabled={busy}
                onClick={() => setEditing(null)}
              >
                Cancel editing
              </button>
            </form>
          ) : (
            <>
              {orderTickets.length > 1 && (
                <label className="public-order-ticket-picker">
                  Your tickets
                  <select
                    aria-label="Choose admission ticket"
                    value={shown?.person.id ?? ''}
                    onChange={(e) => setSelected(e.target.value)}
                  >
                    {orderTickets.map(({ item, person }, i) => (
                      <option key={person.id} value={person.id}>
                        {i + 1}. {person.name} · {item.ticketName}
                        {person.checkedInAt ? ' · Checked in' : ''}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {shown && (
                <AttendeeTicket
                  key={shown.person.id}
                  event={event}
                  receipt={{
                    status: shown.item.status,
                    name: shown.person.name,
                    partySize: 1,
                    checkedIn: !!shown.person.checkedInAt,
                    checkInCode:
                      shown.item.status === 'going' ? shown.person.id : null,
                    ticketName: shown.item.ticketName,
                    confirmationMessage: receipt.confirmationMessage,
                    onlineUrl: receipt.onlineUrl,
                  }}
                  menuItems={orderMenu}
                />
              )}
              {shown?.person.checkedInAt && (
                <p className="public-event-notice">
                  This ticket has checked in.
                </p>
              )}
              {receipt.status === 'going' && manageToken && <Suspense fallback={<LoadingIndicator label="Opening attendee hub" />}><AttendeeHub slug={event.slug} capability={{ kind: 'order', manageToken }} /></Suspense>}
              {receipt.status === 'going' && manageToken && <Suspense fallback={<LoadingIndicator label="Opening your agenda" />}><AttendeeSessions slug={event.slug} capability={{ kind: 'order', manageToken }} /></Suspense>}
              <p className="public-event-confirmation-note">
                Anyone with this page’s private link can manage this order.
              </p>
              {!shown && (
                <div className="public-order-utilities">
                  <EventMoreMenu items={orderMenu} label="Order options" />
                </div>
              )}
              {receipt.canCancel && cancelReview && (
                  <div className="public-event-cancel">
                    <p>
                      Cancel all {orderTickets.length} tickets in this order?
                      Every reserved place will be released.
                    </p>
                    <button
                      className="public-event-danger"
                      disabled={busy}
                      onClick={() => void manage({ action: 'cancel' })}
                    >
                      Cancel all tickets
                    </button>
                    <button
                      className="public-event-quiet"
                      disabled={busy}
                      onClick={() => setCancelReview(false)}
                    >
                      Keep my tickets
                    </button>
                  </div>
                )}
            </>
          )}
        </>
      ) : manageToken ? (
        <>
          <h2>Your confirmation</h2>
          <p>Use your original private order link, or ask the host for help.</p>
          <button
            className="public-event-secondary"
            disabled={busy}
            onClick={() => void manage({ action: 'read' })}
          >
            Try again
          </button>
        </>
      ) : !event.open && !pending ? (
        <>
          <h2>Registration has closed.</h2>
          <p>
            {event.ticketing?.closedMessage ||
              'Check with the host for more information.'}
          </p>
        </>
      ) : (
        <>
          <div className="public-event-rsvp-heading">
            <h2
              ref={heading}
              tabIndex={-1}
              className={plainDetails ? 'public-sr-only' : undefined}
            >
              {step === 'tickets' ? 'Choose your tickets' : 'Your details'}
            </h2>
            <span hidden={plainDetails}>
              {total
                ? payable > 0
                  ? formatMoney(payable, currency)
                  : 'Free'
                : 'Select tickets'}
            </span>
          </div>
          {!singleFree && (
          <ol className="public-order-steps" aria-label="Registration steps">
            <li aria-current={step === 'tickets' ? 'step' : undefined}>
              1 <span>Tickets</span>
            </li>
            <li aria-current={step === 'details' ? 'step' : undefined}>
              2 <span>Details</span>
            </li>
          </ol>
          )}
          {selectionRestored && (
            <output className="public-event-notice">
              Ticket selection restored for this tab. Enter your details and
              answers again.
            </output>
          )}
          {!pending && !selectionStorageAvailable && (
            <p className="public-event-draft-note">
              This browser cannot keep ticket choices. Keep this page open until you submit.
            </p>
          )}
          {step === 'tickets' ? (
            <>
              {event.ticketing?.hasHiddenTickets && (
                <form
                  className="public-ticket-code"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void action(async () => {
                      const result = await api<PublicEvent>(
                        '/api/events/public/' + event.slug + '/tickets',
                        {
                          method: 'POST',
                          body: JSON.stringify({ accessCode }),
                        },
                      );
                      if (
                        !result.ticketing?.tickets.some(
                          (ticket) => ticket.hidden,
                        )
                      )
                        throw new Error(
                          'That code did not reveal any tickets.',
                        );
                      const availableIds = new Set(
                        result.ticketing.tickets.map((ticket) => ticket.id),
                      );
                      const nextItems = items.filter(
                        (item) => item.ticketId && availableIds.has(item.ticketId),
                      );
                      setItems(nextItems);
                      onEvent(result);
                      setNotice(
                        nextItems.length === items.length
                          ? 'Invitation tickets are available.'
                          : 'Your ticket selection changed. Review the available tickets.',
                      );
                    });
                  }}
                >
                  <label htmlFor={prefix + '-code'}>Invitation code</label>
                  <div>
                    <input
                      id={prefix + '-code'}
                      maxLength={80}
                      value={accessCode}
                      onChange={(e) => {
                        setAccessCode(e.target.value);
                        setQuote(null);
                      }}
                      disabled={busy}
                    />
                    <button
                      type="submit"
                      className="public-event-secondary"
                      disabled={busy || !accessCode.trim()}
                    >
                      Apply code
                    </button>
                  </div>
                </form>
              )}
              <div className="public-order-ticket-types">
                {choices.map((ticket) => {
                  const count =
                    items.find((item) => item.ticketId === ticket.id)
                      ?.quantity ?? 0;
                  return (
                    <div
                      className="public-order-ticket-type"
                      key={ticket.id ?? 'general'}
                    >
                      <div>
                        <label
                          htmlFor={prefix + '-' + (ticket.id ?? 'general')}
                        >
                          {ticket.name}
                        </label>
                        {ticket.description && <p>{ticket.description}</p>}
                        {ticket.price > 0 && (
                          <p>{formatMoney(ticket.price, currency)}</p>
                        )}
                        <small>
                          {ticket.full
                            ? ticket.available
                              ? 'Waitlist'
                              : 'Full'
                            : ticket.unavailableReason === 'payment'
                              ? 'Card checkout unavailable; full discount required'
                              : !ticket.available
                              ? ticket.price > 0 &&
                                !event.ticketing?.paymentsAvailable
                                ? 'Payments unavailable'
                                : 'Not open'
                              : ticket.remaining === null
                                ? ticket.price > 0
                                  ? 'Paid admission'
                                  : 'Free admission'
                                : ticket.remaining + ' remaining'}
                        </small>
                      </div>
                      <select
                        id={prefix + '-' + (ticket.id ?? 'general')}
                        aria-label={ticket.name + ' quantity'}
                        value={count}
                        disabled={
                          busy ||
                          (!ticket.available && ticket.unavailableReason !== 'payment') ||
                          (event.full && ticket.price > 0) ||
                          (event.full &&
                            event.ticketing?.waitlistEnabled === false)
                        }
                        onChange={(e) =>
                          quantity(ticket.id, Number(e.target.value))
                        }
                      >
                        <option value={0}>0</option>
                        {Array.from(
                          {
                            length: ticket.maxPerOrder - ticket.minPerOrder + 1,
                          },
                          (_, i) => i + ticket.minPerOrder,
                        ).map((n) => (
                          <option
                            key={n}
                            value={n}
                            disabled={total - count + n > 10}
                          >
                            {n}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>
              {!choices.length && (
                <p>Enter your invitation code to see available tickets.</p>
              )}
              {amount > 0 && (
                <div className="public-ticket-code">
                  <label htmlFor={prefix + '-discount'}>Discount code</label>
                  <input
                    id={prefix + '-discount'}
                    value={discountCode}
                    maxLength={40}
                    autoCapitalize="characters"
                    disabled={busy}
                    onChange={(e) => {
                      setDiscountCode(e.target.value.toUpperCase());
                      setQuote(null);
                    }}
                  />
                  <button
                    type="button"
                    className="public-event-secondary"
                    disabled={busy || !total}
                    onClick={() => void reviewTotal()}
                  >
                    Apply code
                  </button>
                </div>
              )}
              {quote && quote.subtotal > 0 && <OrderPriceSummary price={quote} />}
              <div className="public-order-total">
                <span>
                  {total} {total === 1 ? 'ticket' : 'tickets'}
                </span>
                <strong>
                  {payable > 0 ? formatMoney(payable, currency) : 'Free'}
                </strong>
              </div>
              <button
                className="public-event-primary"
                disabled={busy || total === 0 || total > 10}
                onClick={() => void reviewTotal(true)}
              >
                Continue
              </button>
            </>
          ) : (
            <form
              onInvalidCapture={(event) => {
                const fields = Array.from(
                  event.currentTarget.querySelectorAll(
                    'input:invalid, select:invalid, textarea:invalid',
                  ),
                );
                setInvalidFields(
                  fields
                    .filter((field) => field.id)
                    .map((field) => {
                      const person = field
                        .closest('.public-order-person')
                        ?.querySelector('h3')?.textContent;
                      const label =
                        Array.from(
                          event.currentTarget.querySelectorAll('label'),
                        )
                          .find((label) => label.htmlFor === field.id)
                          ?.textContent?.trim() ||
                        field.closest('label')?.textContent?.trim() ||
                        'Required detail';
                      return {
                        id: field.id,
                        label: person ? person + ' · ' + label : label,
                      };
                    }),
                );
              }}
              onChange={() => setInvalidFields([])}
              onSubmit={(e) => {
                e.preventDefault();
                setInvalidFields([]);
                void reserve();
              }}
            >
              {!!invalidFields.length && (
                <div className="public-registration-errors" role="alert">
                  <p>Complete the required details before reserving.</p>
                  <ul>
                    {invalidFields.map((field) => (
                      <li key={field.id}>
                        <button
                          type="button"
                          className="public-event-quiet"
                          onClick={() =>
                            document.getElementById(field.id)?.focus()
                          }
                        >
                          {field.label}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="public-order-lines" hidden={plainDetails || stepper}>
                {items.map((item) => (
                  <div key={item.ticketId ?? 'general'}>
                    <span>
                      {item.quantity} ×{' '}
                      {choices.find((choice) => choice.id === item.ticketId)
                        ?.name ?? 'Selected ticket'}
                    </span>
                    <strong>
                      {(choices.find((t) => t.id === item.ticketId)?.price ??
                        0) > 0
                        ? formatMoney(
                            item.quantity *
                              (choices.find((t) => t.id === item.ticketId)
                                ?.price ?? 0),
                            currency,
                          )
                        : 'Free'}
                    </strong>
                  </div>
                ))}
              </div>
              {quote && quote.subtotal > 0 && <OrderPriceSummary price={quote} />}
              {!quote && !pending && !singleFree && (
                <button
                  type="button"
                  className="public-event-secondary"
                  disabled={busy}
                  onClick={() => void reviewTotal()}
                >
                  Review total
                </button>
              )}
              <label htmlFor={prefix + '-name'}>Your name</label>
              <input
                id={prefix + '-name'}
                autoComplete="name"
                maxLength={150}
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={busy || !!pending}
              />
              <label htmlFor={prefix + '-email'}>Email address</label>
              <input
                id={prefix + '-email'}
                type="email"
                autoComplete="email"
                maxLength={254}
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={busy || !!pending}
              />
              {stepper && (
                <fieldset className="public-order-quantity">
                  <legend>Tickets</legend>
                  <button
                    type="button"
                    aria-label="Remove a ticket"
                    disabled={busy || !!pending || total <= choices[0].minPerOrder}
                    onClick={() => quantity(choices[0].id, total - 1)}
                  >
                    <Minus size={16} aria-hidden="true" />
                  </button>
                  <output aria-live="polite">{total}</output>
                  <button
                    type="button"
                    aria-label="Add a ticket"
                    disabled={busy || !!pending || total >= singleMax}
                    onClick={() => quantity(choices[0].id, total + 1)}
                  >
                    <Plus size={16} aria-hidden="true" />
                  </button>
                </fieldset>
              )}
              {items.map((item, i) => (
                <fieldset
                  className="public-order-attendees"
                  key={item.ticketId ?? 'general'}
                  disabled={busy || !!pending}
                >
                  <legend className={plainDetails ? 'public-sr-only' : undefined}>
                    {choices.find((choice) => choice.id === item.ticketId)
                      ?.name ?? 'General admission'}
                  </legend>
                  {collect ? (
                    <>
                      <button
                        type="button"
                        className="public-event-quiet"
                        disabled={busy || !!pending || !name.trim()}
                        onClick={() =>
                          patchItem(i, {
                            attendees: item.attendees.map((a, n) =>
                              n === 0 ? { ...a, name, email } : a,
                            ),
                          })
                        }
                      >
                        Use my details for attendee 1
                      </button>
                      {Array.from({ length: item.quantity }, (_, j) => (
                        <PersonFields
                          key={j}
                          index={j}
                          person={
                            item.attendees[j] ?? {
                              name: '',
                              email: '',
                              answers: {},
                            }
                          }
                          disabled={busy || !!pending}
                          questions={event.ticketing?.questions ?? []}
                          ticketId={item.ticketId}
                          onChange={(patch) =>
                            patchItem(i, {
                              attendees: item.attendees.map((a, n) =>
                                n === j ? { ...a, ...patch } : a,
                              ),
                            })
                          }
                        />
                      ))}
                    </>
                  ) : (
                    <RegistrationQuestions
                      questions={event.ticketing?.questions ?? []}
                      ticketId={item.ticketId ?? undefined}
                      answers={item.answers}
                      onChange={(answers) => patchItem(i, { answers })}
                      disabled={busy || !!pending}
                    />
                  )}
                </fieldset>
              ))}
              <div className="public-event-honeypot" aria-hidden="true">
                <label htmlFor={prefix + '-website'}>Website</label>
                <input
                  id={prefix + '-website'}
                  tabIndex={-1}
                  autoComplete="off"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                />
              </div>
              <p className="public-event-disclosure">
                {(event.organizer || 'The host') +
                  (event.ticketing?.questions.length
                    ? ' sees your name, email and answers.'
                    : ' sees your name and email.')}
                {!singleFree &&
                  payable === 0 &&
                  amount === 0 &&
                  event.ticketing?.waitlistEnabled !== false &&
                  ' If a selection fills up, the whole order joins the waitlist.'}
              </p>
              {payable > 0 && (
                <p className="public-event-disclosure">
                  Total: {formatMoney(payable, currency)}. Card details are
                  entered securely on Stripe.{' '}
                  {
                    REFUND_POLICIES[
                      event.ticketing?.refundPolicy ?? 'contact_host'
                    ]
                  }
                  .{' '}
                  {event.ticketing?.paymentMode === 'test' &&
                    'This is a test checkout.'}
                </p>
              )}
              {pending && !busy && (
                <output>
                  Your last attempt is saved. Retry to safely check its result.
                </output>
              )}
              <button
                type="submit"
                className="public-event-primary"
                data-ready={String(!!pending || detailsReady)}
                aria-disabled={!pending && !detailsReady ? true : undefined}
                disabled={busy || (!quote && !pending && !singleFree)}
              >
                {busy
                  ? payable > 0
                    ? 'Preparing checkout…'
                    : 'Reserving…'
                  : pending
                    ? 'Retry my order'
                    : payable > 0
                      ? 'Continue to payment'
                      : 'Register'}
              </button>
              {/* A free single ticket changes its count in place; other orders go back to their tickets. */}
              {!pending && !singleFree && (
                <button
                  type="button"
                  className="public-event-quiet"
                  disabled={busy}
                  onClick={() => {
                    setStep('tickets');
                    setError('');
                    setInvalidFields([]);
                    requestAnimationFrame(() => heading.current?.focus());
                  }}
                >
                  {choices.length === 1 && !event.ticketing?.hasHiddenTickets && items[0]?.quantity === choices[0].minPerOrder
                    ? 'More tickets'
                    : 'Change tickets'}
                </button>
              )}
            </form>
          )}
          {/* Clearing only helps once the guest has typed or chosen something. */}
          {!pending &&
            total > 0 &&
            (!singleFree ||
              selectionRestored ||
              total !== choices[0].minPerOrder ||
              !!name.trim() ||
              !!email.trim()) && (
            <button
              type="button"
              className="public-event-quiet"
              disabled={busy}
              onClick={clearDraft}
            >
              Clear registration
            </button>
          )}
        </>
      )}
      {error && (
        <p
          className="public-event-error"
          role="alert"
          tabIndex={-1}
          ref={errorSummary}
        >
          {error}
        </p>
      )}
      {notice && <output className="public-event-notice">{notice}</output>}
    </div>
  );
}
function PersonFields({
  person,
  index,
  ticketId,
  questions,
  disabled,
  onChange,
}: {
  person: DraftItem['attendees'][number];
  index: number;
  ticketId: string | null;
  questions: NonNullable<PublicEvent['ticketing']>['questions'];
  disabled: boolean;
  onChange: (patch: Partial<DraftItem['attendees'][number]>) => void;
}) {
  const id = useId();
  return (
    <div className="public-order-person">
      <h3>Attendee {index + 1}</h3>
      <label htmlFor={id + '-name'}>Attendee name</label>
      <input
        id={id + '-name'}
        value={person.name}
        onChange={(e) => onChange({ name: e.target.value })}
        maxLength={150}
        required
        disabled={disabled}
        autoComplete="off"
      />
      <label htmlFor={id + '-email'}>Attendee email · optional</label>
      <input
        id={id + '-email'}
        type="email"
        value={person.email}
        onChange={(e) => onChange({ email: e.target.value })}
        maxLength={254}
        disabled={disabled}
        autoComplete="off"
      />
      <RegistrationQuestions
        questions={questions}
        ticketId={ticketId ?? undefined}
        answers={person.answers}
        onChange={(answers) => onChange({ answers })}
        disabled={disabled}
      />
    </div>
  );
}
