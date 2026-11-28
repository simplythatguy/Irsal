# Event discounts

Guests → Tickets has independent discount settings. An organizer can save up to 50 discount codes and automatic group offers, choose a fixed reduction in the event currency or a percentage, scope an offer to ticket types, and set start/end instants and an optional maximum number of orders. Group offers count only the eligible ticket quantities. A code is case-insensitive. Disabled, expired, not-yet-open, exhausted or inapplicable codes are rejected.

The server chooses the largest eligible reduction, once per order. Offers do not stack. Percentage calculations use integer basis points and round the reduction down to the nearest minor currency unit. Fixed reductions cap at the eligible ticket subtotal. Empty ticket scope means all tickets. Empty date/use limits mean no limit for that field.

Discount settings have their own revision. Native save requires authenticated ownership, an active event and organization, the current settings revision, and explicit review of the price change. Stale saves keep the local draft. Existing order prices remain unchanged. After a ticket-currency change, the organizer must review fixed amounts and save the discounts in the new currency.

## Quote and reservation

`POST /api/events/public/:slug/quote` accepts only ticket IDs, quantities, an optional discount code and the existing invitation code. It reads prices and offer rules from the server and creates an immutable quote valid for ten minutes. The public checkout shows the subtotal, discount and total before details are submitted. A changed selection or code invalidates the displayed quote.

A reservation includes the quote ID, normalized code and reviewed currency/total. Under the same registration row lock used for inventory, `irsal_prepare_quoted_order` checks the quote's event/owner, expiration, exact selection, ticket-settings revision and discount-settings revision. It recalculates eligibility, remaining uses and totals before writing anything. Quote acceptance is single-use. Concurrent buyers cannot both take the last code use.

The transaction saves the immutable pricing record and redemption alongside the original ticket-price/admission snapshots. The original encrypted private confirmation capability is captured by the existing email statements in that same transaction when email is configured. Canonical retries return the original order before checking new settings or quote expiration. A changed retry is rejected. Older clients without a discount code retain their existing full-price/free path.

Discounted paid orders create the existing Stripe direct charge in the original account/mode. Stripe receives one aggregate line for the actual net total; the original ticket lines remain available for receipts and admission fulfillment. Refunds cannot exceed the actual net payment. A total of zero creates explicit complimentary admissions without a fabricated payment or a Stripe request.

## Use counts and receipts

A paid checkout reserves an offer use. Verified payment consumes it. Only a verified expired checkout or definitive failed creation releases the reservation. Provider ambiguity, elapsed local timers and a browser redirect do not release it. Complimentary orders consume a use immediately. Refunds, cancellations and removed offers do not erase consumed uses. A maximum cannot be lowered below existing reserved/consumed uses for that offer ID.

Public checkout, private order confirmations, payment details, print views and native paid-order details display the same saved subtotal/discount/net. Changing a ticket price, disabling a code, later refunding an order, or an expired quote does not recalculate its original price.

Migration `0027_event_discounts.sql` owns settings, quotes, order prices and redemption records. Order/event deletion cascades private records; existing financial payment records retain the actual charge amount. Unaccepted expired quotes are cleaned up for that event after one day during later quote requests. Accepted quotes remain referenced by their order price.

## Local verification limits

`tests/event-payments.test.mjs` exercises integer pricing, scoped automatic offers, code windows, quote tampering/staleness/expiry/reuse, concurrent last-use reservation, verified release, full discounts, exact replay, refund limits, owner/active-organization guards and atomic encrypted-capability capture against disposable PostgreSQL-compatible databases. Stripe transport is simulated. Existing payment, order, organizer-account and communication tests remain required.

`tests/browser/event-discounts.spec.mjs` exercises the native draft/review/save path and public discounted/complimentary checkout, receipts and print at phone/desktop widths with intercepted writes. `tests/browser/public-rsvp-routes.spec.mjs` also runs unchanged public routes against a disposable database, including quotes. These checks do not establish live Stripe acceptance, real email delivery, production migration or production rollout.
