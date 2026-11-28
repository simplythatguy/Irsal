# Database and image storage

Irsal uses Neon PostgreSQL for accounts, campaign folders, editable design JSON, revision history, image ownership records, durable generation jobs, and account deletion jobs. Image bytes stay in private Cloudflare R2. WorkOS continues to authenticate users; Neon Auth is disabled.

## Environments

| Environment          | PostgreSQL                                                                                                                                   | R2                                                       |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Production           | `irsal-production` / `mute-art-57713916`                                                                                                     | `irsal-studio-files`                                     |
| Local development    | Isolated `irsal_local` database and `irsal_local_runtime` role in the retained development project (`irsal-staging` / `soft-queen-51049764`) | Local `.wrangler/state/`                                 |
| API verification     | Temporary isolated branch/database in the development project                                                                                | Separate `IRSAL_STATE_PATH`                              |
| Retired staging data | Former `neondb` retained separately from local                                                                                               | Private `irsal-staging-files` archive; no serving Worker |

The staging website, Worker and queues were retired on 20 September 2026. The development Neon project and test WorkOS environment remain in use by local. Do not delete them based on their historical staging names. Local runtime credentials cannot read or write the former staging application's tables; production uses a separate project. The retained staging image archive is private data, not an active deployment.

The Vite plugin stores local bindings under `.wrangler/state/v3/`, or `IRSAL_STATE_PATH/v3/` when overridden. `getPlatformProxy({ persist: { path } })` uses the supplied path literally, so import and verification tools must include that final `v3`. The poster-library installer's `--state-path` takes the same base directory as `IRSAL_STATE_PATH` and appends `v3` itself. Its receipt records the resolved persistence path. A local re-import can restore a missing object with an existing ready registration only for the same owner and byte length; existing objects must still match their immutable content hash.

The projects use PostgreSQL 18 in AWS Oregon. `DATABASE_URL` is a private Cloudflare secret, or an ignored local environment variable. Runtime credentials can operate on application tables but cannot create databases, roles, schemas, or bypass row security. Use a separate database owner connection for migrations. No automatic D1 fallback exists.

## Schema and migrations

Ordered SQL under `db/postgres/` is authoritative. `npm run db:init` applies unapplied migrations in a transaction with an advisory lock and verifies their SHA-256 checksums. Never edit an applied migration. `npm run db:new -- add_design_tags` creates a new SQL migration for review. The previous unused Drizzle wrapper has been removed; routes use parameterized PostgreSQL through `lib/postgres.ts`.

`scripts/import-d1-postgres.mjs` reads an ignored D1 SQL export, checks referential integrity, imports the exact approved account identities and design/revision records, and compares every source value before committing. It refuses to overwrite a target that already contains designs. Its `--verify` mode is read-only. Older exports without `avatar_key` import with a null photo override. Legacy D1 bindings and migrations are retained only for recovery in `wrangler.d1-legacy.jsonc` and `drizzle/`; they are not runtime bindings.

Keep migration exports private, retain them only for the agreed recovery window, and remove obsolete recovery copies after validating the cutover. A restore must respect subsequent account deletions; an old export must never be used to reopen a deleted account. Local state is never reset by migration.

## Isolation and growth

Every private Studio API authenticates with WorkOS and resolves an enabled account using its exact verified email and bound WorkOS ID. This remains a private beta with two approved accounts. Verified email changes retain the internal owner ID. Owner indexes support account-scoped queries; a composite foreign key prevents designs from referring to another owner's campaign folder. Database triggers serialize design, folder and image-registration writes with account closure, rejecting late writes after access is disabled.

Documents and revisions use JSONB. PostgreSQL can compress and move large values out of the main row. A stored summary holds the small fields used by the sidebar, so listing designs does not repeatedly read their full documents. Saves retain optimistic revision checks and atomic revision insertion. `generation_jobs` stores the exact owner-scoped source revision, normalized bounded request, progress and final private-asset response until the client saves and acknowledges it. Campaign/design deletion refuses unacknowledged generation work; account deletion cancels those jobs before purging designs.

The HTTP database transport works across independent Workers without keeping per-request sockets alive. The deployment uses pooled Neon URLs. A PostgreSQL database and R2 provide a practical path to millions of accounts; the current free plan and the tests are **not evidence of million-user capacity**. Before public growth, size compute and storage against measured usage, load-test concurrent saves, add paginated workspace browsing for large accounts, establish storage quotas and retention, and monitor query latency, connection pressure, database size, and deletion backlog. Keep old revisions until an explicit retention policy is introduced.

## Account deletion and images

Deletion requires recent identity verification, including the enrolled authenticator, and the exact confirmation `DELETE`. Feedback is optional, bounded, and stored without an account ID or email field. The database transaction disables access and inserts a durable deletion job together; all sessions immediately lose studio access.

Each upload is registered before its R2 write. Successful writes become ready; interrupted writes remain discoverable. Cleanup deletes bounded batches of private objects and design records, removes the WorkOS identity, then removes the account. It skips unexpired upload leases and retries failed R2 or WorkOS operations. The Worker attempts cleanup after closure; a 15-minute scheduled trigger recovers interrupted jobs and removes expired rate-limit records. The UI accurately reports that permanent deletion is in progress. Monitor job age and retry counts; increase worker throughput before deletion volume grows. Provider recovery history expires according to the selected backup plan.

Existing R2 objects are inventoried once during migration; metadata-free legacy objects belong to `irsal-owner`. Uploaded and generated images remain private, with ownership checks on reads and nested design references. Profile photos retain their dedicated private route and metadata-free JPEG normalization.

## Costs checked September 2026

- Neon Free: $0, 0.5 GB storage and 100 CU-hours per project each month. The production and development projects are separate. Free recovery history is six hours. No paid plan was enabled. [Neon pricing](https://neon.com/pricing)
- Neon Launch: usage based, currently $0.106 per CU-hour and $0.35 per GB-month for database storage; recovery history and network transfer can add charges. Growth requires paid capacity. [Neon pricing](https://neon.com/pricing)
- R2 Standard: $0.015 per GB-month, $4.50 per million Class A operations, $0.36 per million Class B operations, with no internet egress charge. Monthly free allowances include 10 GB storage, 1 million Class A and 10 million Class B operations. [R2 pricing](https://developers.cloudflare.com/r2/pricing/)

For scale intuition, one million users keeping 100 images of 2 MB each means roughly 200 TB, or **$3,000/month of R2 storage alone** before free allowances. This is an estimate, not a forecast; requests, PostgreSQL, recovery history, Workers and AI generation are additional. Free plans cover early usage, not an image-heavy service with millions of users.


## Event operations (migration 0011)

Ticketing migration `0012` adds revisioned registration settings, ticket/answer snapshots, source attribution and independent admission codes. Database triggers lock the registration row before checking type quotas, registration/check-in windows and waitlist limits. Public writes require the exact validated ticketing revision; tickets with registrations cannot be deleted or reduced below confirmed capacity. Migration `0013` adds separately reviewed owner-scoped `organizer_profiles` and a public-listing index. Public queries require explicit listing/profile publication, enabled owners and active organizations/events; they never serialize private settings or attendee records. Both migrations are applied to `irsal_local` only. See [EVENTBRITE-PARITY.md](EVENTBRITE-PARITY.md).

Migration `0014` adds `event_orders`, immutable order membership and per-person admission state on the existing inventory rows. Mixed free orders reserve every line atomically or waitlist the complete order. Original guest/group codes remain valid. Migration `0015` stores organizer-owned Stripe connection IDs, verified capabilities and hashed, identity/browser-bound OAuth attempts; no card/bank details or OAuth access tokens are retained. Migration `0016` adds custom event-link aliases while preserving UUID event/collection identities and previous links. These migrations are applied only to `irsal_local`; existing working guest counts were preserved. Paid checkout and financial ledgers are not implemented by these tables.

`event_plans`, `event_registrations` and `event_guests` belong to the exact owned campaign/event and cascade with event/account deletion. Their revisions are independent of poster/conversation revisions. Registration configuration and guest counters use one database row lock; insert/update/delete counters describe committed rows, including idempotent replays and import rollbacks. Runtime roles receive only the normal CRUD privileges for these operational tables; append-only conversation history privileges are unchanged. Public reads whitelist the reviewed snapshot and one approved owned raster; guest contact data and capability hashes stay private. See [EVENT-STUDIO.md](EVENT-STUDIO.md). Migration `0011` is applied to `irsal_local` only; it must be reviewed/applied through the normal production release process before deploying these routes.

### Organizer-owned payments

Migration `0017_event_payments.sql` adds immutable purchase snapshots, capacity holds, account-bound payment/refund receipts and webhook deduplication. It is applied to `irsal_local`; no production migration or real provider operation was performed. Existing event/order/guest counts were unchanged. Holds share the registration lock with free and manual inventory. Refund settlement uses individual Stripe refund receipts and revision checks. Pending financial operations prevent destructive event changes. Buyer/attendee/request payloads cascade on deletion; minimal monetary audit rows remain without personal order content. See [EVENT-PAYMENTS.md](EVENT-PAYMENTS.md) for configuration, retention and release boundaries.

### Local refund correspondence migration, 11 October 2026

`0018_refund_requests.sql` is applied only to `irsal_local`. It adds private, order-cascading refund correspondence and indexes for owned payment reports. Existing development counts remained three events, zero orders and zero guests. Requests preserve exact identities and use the same registration/payment lock order as money operations. A linked organizer approval records the reviewed request revision and prepared financial operation in one transaction. No production migration or working-database QA orders were created.
