# Attendee email

Transactional attendee email uses an owner-scoped durable outbox and Resend. New RSVP and free-order confirmations are queued in the same PostgreSQL transaction as the accepted reservation. An email storage error rolls back that reservation; a missing email configuration leaves existing registration behavior available without claiming or queuing email.

The native communication flow supports one saved RSVP or order recipient per review. Confirmation resends, reminders, event updates and cancellation notices require the actual saved recipient and exact current registration revision and published page revision. Preparing a review does not send it. Explicit native confirmation moves that immutable review into the outbox. Cancellation notices do not cancel tickets or issue refunds. Marketing and Chat authority are outside this module.

## Configuration

Sending is disabled unless all of these values are valid:

| Name                    | Value                                                               |
| ----------------------- | ------------------------------------------------------------------- |
| `EMAIL_PROVIDER`        | `resend`                                                            |
| `EMAIL_SENDING_ENABLED` | `true`                                                              |
| `RESEND_API_KEY`        | Server-side Resend key with send, domain read and email read access |
| `RESEND_DOMAIN_ID`      | UUID of the configured sender domain                                |
| `EMAIL_FROM`            | Plain sender email address on that exact domain                     |
| `EMAIL_PUBLIC_BASE_URL` | HTTPS application origin, without a path or credentials             |
| `EMAIL_CAPABILITY_KEY`  | 32 cryptographically random bytes, encoded as base64                |

Before submitting email, the dispatcher reads that domain from Resend and requires its exact ID/name, verified status and enabled sending capability. Both click tracking and open tracking must be disabled. This prevents rewritten private confirmation links and tracking pixels. Configuration diagnostics contain no secrets and never establish provider acceptance or delivery. Domain verification is an actual provider read at dispatch time, not a local flag.

Keep the original encryption key available for the lifetime of saved confirmations. Replacing it makes those encrypted capabilities unavailable; the application never reconstructs a token from a hash or rotates an attendee's management capability. Old registrations, manual guests and imports without an encrypted original capability cannot receive these templates. They return an explicit unavailable error to the authenticated host. Public recovery retains its generic response.

## Persistence and retries

Migration `0025_event_communications.sql` adds encrypted receipt capabilities and the durable outbox. AES-GCM authenticates the original token against its owner, event, source type, source ID and saved token hash. Each full provider payload is separately encrypted against its outbox identity. No plaintext private management token, private URL, canonical email body or credentials are stored in either table. The public preview replaces the capability link with a placeholder. Recipient email and reviewed non-capability text remain private owner-scoped records.

Source, recipient, reviewed text, canonical payload hash and provider domain identity cannot change after preparation. Request IDs replay the original communication; changing a request with an existing ID is rejected. Reservations also preserve their existing exact canonical retries. Source deletion, event deletion and account deletion cascade the private email records. Archived events, disabled owners, unpublished pages, changed published snapshots and stale recipient revisions stop pending sends. An unconfirmed attempt stays unconfirmed when sending stops.

The dispatcher claims work with expiring leases and `SKIP LOCKED`. Every retry uses the same outbox provider key and original canonical JSON bytes. Resend retains idempotency keys for 24 hours; this module stops automatic retry after 23 hours from the first attempted submission. An expired ambiguous operation remains `unknown`. A new message for that same recipient and purpose is blocked while the previous request is queued, submitting or unconfirmed. Provider reconciliation or explicit operational investigation is required before a further resend. A subsequent error cannot erase uncertainty from an earlier attempt.

States distinguish `review`, `queued`, `submitting`, `unknown`, `accepted`, `delivered`, `bounced`, `complained`, `failed` and `cancelled`. A successful send response establishes only `accepted`. Polling the same saved provider ID establishes delivery or a later delivery problem. A missing provider record establishes neither delivery nor safe resend. Accepted records reconcile for 30 days, at most once every five minutes. Polling does not send a new email.

## Interfaces

- `GET /api/events/:id/communications` returns a safe configuration diagnostic and the most recent 100 owned receipt records.
- `POST /api/events/:id/communications/review` takes `{requestId, source, sourceId, sourceRevision, purpose, message?, sendAt?}`. Source is `rsvp` or `order`; purpose is `confirmation`, `reminder`, `event_update` or `cancellation`. Update and cancellation notices require a message. The review expires after 30 minutes.
- `POST /api/events/:id/communications` takes `{reviewId, revision, confirmed: true}`. It queues that saved review only after a database revision/recipient/capability check. Repeating confirmation returns the same operation.
- `POST /api/events/:id/communications/:receiptId/cancel` takes `{revision, confirmed: true}`. It cancels only an unsubmitted review or queued message. A submitting, accepted or unconfirmed operation cannot be recalled. Exact successful cancellation retries return the same record.
- `POST /api/events/public/:slug/recover` takes `{email, requestId}`. It always returns the same accepted response for available, absent, disabled and historical registrations. Recovery uses the actual saved email and encrypted original URL. Same-origin JSON requests, IP limits and a shared recipient limit guard public attempts. No email address, private link or ticket existence appears in the response.

The immutable registration slug is used for private receipts, and the configured HTTPS application origin supplies the host. Public aliases and arbitrary browser-supplied origins never change a private receipt's destination. A closed page retains its existing private receipt access; a draft or archived event cannot send email.

## Message and Invite

Migration `0031_event_messages.sql` adds batch email. `event_message_batches` holds one reviewed batch (`message` or `invitation`), `event_message_recipients` holds one immutable outbox row per recipient, and `event_invitations` holds one invitation per person. The runtime role receives SELECT, INSERT and UPDATE; immutability triggers allow only the state transitions below, and event deletion cascades through the registration row.

Message reviews one group: `going`, `checked_in`, `not_checked_in`, `waitlist` or `invited`. The review saves the exact recipients with their guest revisions, the excluded people with a reason (`no_email`, `duplicate_email`), the published page revision, the text and the send time. Confirmation runs `irsal_confirm_event_message` under the registration row lock and refuses when the page revision changed or the group's current reachable set differs in any recipient, revision or email. A change to another group does not expire the review. Confirmation queues exactly the saved rows, so the confirmed count equals the reviewed recipient set.

Each recipient has its own provider key, `irsal-event-message/<recipient id>`, and its own sealed canonical payload. Immediately before submission the dispatcher rechecks the batch, the owner, the archived flag, the published page revision and that recipient's guest or invitation revision, email and status. A recipient that fails the recheck is cancelled with "changed before sending"; the others continue. Ambiguous retries resend the original bytes with the original key. Cancellation stops only `review` and `queued` rows.

Status counts are `recipients`, `waiting`, `sent`, `delivered`, `failed`, `unknown` and `cancelled`. `sent` is provider acceptance and includes later outcomes. `delivered` counts only recipients whose saved provider ID later reported delivery through reconciliation. Nothing reports reads.

Invite reviews up to 500 people (past guests of the organization, contacts or pasted emails). People already registered, already invited or who declined are excluded with that reason. Each invitation gets 32 random bytes, stored only as a SHA-256 hash; the plaintext exists only inside the sealed email payload and the `#invitation=` link fragment. Cancelling an invitation review revokes its unsent capabilities. An invitation never admits a guest, never promotes from the waitlist and never reveals other guests.

Both flows use the receipt email sender gate: review and confirmation return 503 and queue nothing until the configuration above is valid. The Studio screens stay usable meanwhile, each under one value row, "Email · Off", whose popover says why (each flow sends once the email sender is verified) and what still reaches people: Message offers Copy message (the text followed by the public page link), with Post an update in its popover; Invite offers Copy N emails for the chosen people, with Copy link in its popover; and Manage → Guest emails, whose popover has no action, shows its history and a confirmation email preview built from the published snapshot, drawn as an email with the private link as a button (the link itself held back). Its New email stays unavailable but focusable, with the tooltip "Sends once the email sender is verified." The preview's date line breaks before a " · " separator when it wraps; the sent text keeps plain spaces. Copying sends nothing and records no receipt. Chat and voice have no Message or Invite tool.

Host interfaces (WorkOS, owner-scoped, `Cache-Control: private,no-store`):

- `GET /api/events/:id/messages` returns `{configuration, audiences: {<group>: {guests, reachable}}, items}`.
- `POST /api/events/:id/messages/review` takes `{requestId, audience, message, sendAt?}` and returns the batch with `recipients`, `excluded`, `pageRevision`, `revision` and `expiresAt`.
- `GET /api/events/:id/messages/:batchId` returns the batch with its recipients and counts.
- `POST /api/events/:id/messages/:batchId/confirm` and `.../cancel` take `{revision, confirmed: true}`.
- `GET /api/events/:id/invitations` returns `{configuration, invited, candidates, items}`; each invited person carries `status`, `invitedAt` and `delivery`.
- `POST /api/events/:id/invitations/review` takes `{requestId, people: [{email, name?}], note?, sendAt?}`. `GET`, `confirm` and `cancel` under `/api/events/:id/invitations/:batchId` match Message.

Public interfaces (origin check, JSON only, per-route rate limits, `no-store`): `POST /api/events/public/:slug/invitation` takes `{token}` and returns the invitation; `.../accept` takes `{token, requestId, manageToken, name?, ticketId?, answers?}` and goes through the public registration path, capacity and waitlist locks and canonical replay, returning the same body as `POST /api/events/public/:slug`; `.../decline` takes `{token, requestId}`. A wrong token, a token for another event and an expired token return the same refusal. Browser clients are `lib/event-message-client.ts`, `lib/event-invitation-host-client.ts` and `lib/event-invitation-client.ts`.

`node --test --experimental-strip-types tests/event-messages.test.mjs` (also in `npm run test:security`) covers review expiry, the per-recipient recheck, idempotent replay, cancellation, the confirmed count, owner isolation, invitation accept and decline under capacity and waitlist, refused tokens and the disabled sender against real PGlite migrations with a mocked provider. Removing the recipient revision recheck, the page revision recheck, the audience comparison, the sender gate or the invitation's event binding each fails it.

## Scheduled reminders

Native reviews can include a future ISO send time within one year. The editor uses a named time zone and requires an explicit occurrence when clocks repeat. Review and confirmation preserve the exact instant. A send time that passes before confirmation requires a new review.

Queued reminders wait for both their send time and retry deadline. The dispatcher does not claim a future message even if its retry deadline changes. The Worker runs maintenance every 15 minutes, so a scheduled time is the earliest permitted submission, not a promise of minute-exact inbox delivery. A changed published page or recipient cancels an unsubmitted reminder and records the reason.

## Worker and payment integration

Call `dispatchEventCommunications({limit: 20})` from scheduled Worker maintenance. It recovers fulfilled paid-order confirmations, reconciles accepted provider IDs, checks the sender and submits bounded due work. It does not need an authenticated request context.

`prepareReceiptEmailStatements` returns prepared statements for the reservation's existing database transaction. For paid orders, capture the original token with `enqueue: false` in the transaction that creates the pending order. `enqueueFulfilledOrderConfirmations` later queues a single buyer confirmation only after the saved payment is paid and fulfilled and admission rows actually exist. The maintenance scan covers a crash between payment fulfillment and email preparation. A checkout redirect, local timer or pending payment never authorizes that confirmation. The paid-order preparation transaction captures the token. Successful public reservations, recovery requests and native email submissions also request bounded background dispatch through Worker `waitUntil`.

## Verification and limits

`node --test --experimental-strip-types tests/event-communications.test.mjs` runs real isolated PGlite migrations, stores and route handlers, with mocked provider fetch responses. It covers encrypted payloads, original URLs, scheduled sends and cancellation, published-page invalidation, atomic rollback, order revision capture, review guards, owner isolation, concurrent canonical requests, abandoned leases, sender verification, tracking rejection, timeout retries, expiry, delivery reconciliation, generic recovery and rate limits, revocation and deletion.

No real email has been sent, no provider account has been changed, and this migration has not been applied to a working or production database. Tests establish local transaction and dispatcher behavior. Verified DNS configuration, provider acceptance, inbox delivery and production scheduling remain separate release gates.

Provider contracts were checked against the official [send API](https://resend.com/docs/api-reference/emails/send-email), [idempotency documentation](https://resend.com/docs/dashboard/emails/idempotency-keys), [domain read API](https://resend.com/docs/api-reference/domains/get-domain) and [sent-email read API](https://resend.com/docs/api-reference/emails/retrieve-email).
