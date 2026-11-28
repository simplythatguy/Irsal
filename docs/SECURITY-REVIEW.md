# Security review — 20 September 2026

This review covers the current application code, its browser build, dependency
advisories, and limited read-only checks of `https://irsal.ai`. The changes below
are local changes awaiting release. This is not a guarantee against compromise
or a full penetration test of the hosting and identity-provider accounts.

## Ticketing and public discovery addition, 11 October 2026

The public event surface now also includes access-code ticket discovery and calendar download. Private management receipts can update name/answers when the host permits; revision checks and a locked exact ticketing revision prevent stale edits. They remain unrelated to door admission codes. Answers, private online links and codes never appear in directory responses. QR/camera images are decoded locally; HTML permits same-origin camera access for explicit native scanner actions, while CSP/nonces and static asset headers remain intact.

Public directory and organizer endpoints expose only explicitly listed events/reviewed profiles from active organizations and enabled owners. Unlisted events remain noindexed by default. New private organizer/ticket/report endpoints use the existing WorkOS allowlist; report scopes never broaden ownership. SQL tests cover listing withdrawal, owner isolation, access codes, quotas, windows, answer validation, revisions/replays and wrong/duplicate admission. The current private-route audit covers 100 API methods against anonymous and forged sessions. Browser QR and camera checks use isolated data and a synthetic media stream; no physical-device or production certification is implied. See [EVENTBRITE-PARITY.md](EVENTBRITE-PARITY.md).

## Earlier event registration addition, 11 October 2026

Local event-product work adds three deliberate public endpoints beneath `/api/events/public/:slug`: snapshot/RSVP, capability-scoped management and the reviewed cover. All event-management endpoints retain `withAuth`; the private API export test explicitly distinguishes these public routes.

Public snapshots are whitelisted saved fields. Publication requires the exact owned saved revision and a ready owned raster from the selected saved poster. The cover route resolves that snapshot's asset under its owner; callers cannot supply another key. Draft/archived/deleted events and disabled owners fail closed. No guest list, email, notes, conversation or raw storage key is returned by public reads. RSVP management requires a 256-bit capability, stored as a hash and carried by the browser in a URL fragment. It only reads/cancels the matching registration. Public mutations enforce origin, content type, bounded bytes, validation and persistent hashed-IP rate limits.

Migration `0011` isolates operational data from poster payloads and adds owner/event cascade constraints. Database locks enforce capacity across simultaneous registrations, manual changes and atomic imports. Canonical request hashes and exact replay prevent duplicate seats after ambiguous responses. Tests cover ownership, stale revisions, changed replay bytes, capacity/waitlists, cancellation, disabled/archived parents, approved-cover ownership, public CSRF/body limits and CSV formulas. A real isolated-local PostgreSQL run also confirmed one remaining seat admitted exactly one of three concurrent requests. These checks are not production or penetration-test certification.

## Findings addressed

| Finding | Change |
| --- | --- |
| Six dependency audit findings, including five high-severity package entries, in the Cloudflare development toolchain | Upgrade the Cloudflare Vite plugin, Wrangler, Miniflare and matching Worker types; pin the patched Sharp dependency. Full and production-only npm audits report zero known vulnerabilities. The original counts include transitive chains, not six independent production exploits. |
| No application security headers on the sampled live pages | Add a fresh 128-bit script nonce to each Worker request, propagate it through Vinext and the root layout, and enforce CSP. Disable framing, inline event handlers, script eval in production, object embedding, external form submissions, and external API connections. Add MIME sniffing, referrer, permissions, HTTPS and cache protections. Static assets receive separate headers because Cloudflare can serve them before the Worker runs. |
| Public benchmark HTML and unnecessary browser implementation exposure | Exclude the benchmark, build manifests and source maps from uploaded assets; deny their production paths. Stop preloading studio code on the unauthenticated sign-in screen. Enforce a build-time boundary against private service modules in client chunks. |
| JSON and multipart bodies could be fully buffered before their actual size was checked | Read bounded byte streams, cancel oversized bodies, and require JSON content type for JSON actions. Apply actual byte limits to social uploads as well. |
| Unknown-email probes avoided the sign-in rate limit; image uploads had no per-account request limit | Apply persistent IP limits before checking email approval and add an owner-scoped image upload limit. Retain account-specific code-attempt limits. |
| Sibling-subdomain requests with missing Origin were not rejected by Fetch Metadata | Reject both cross-site and same-site mutation origins. Only the actual same-origin browser application is trusted. |

These changes preserve the private studio, public marketing pages, independent
owner workspaces, generation recovery, private R2 storage and social publishing
contracts. No database migration or access-list expansion was introduced.

## Authentication and data access

The existing security boundary is server-side `withAuth`, not the hidden studio
link. Every private API method was exercised with anonymous and forged sessions
using the real middleware and route exports. All 49 methods rejected them before
business operations or provider calls.

Additional tests use isolated PostgreSQL fixtures and mock only external
transports. They verify enabled-account checks on each request, exact verified
email matching, bound WorkOS identity, immediate account-disable enforcement,
missing-configuration rejection, and cross-owner isolation for designs,
revisions, campaign groups, assets and nested asset references. Existing tests
cover OAuth state/PKCE, simultaneous request contexts, email transfer, recent
identity verification, private asset storage, signed social media grants,
webhook signatures, and publishing idempotency.

Code review also covered sign-in and MFA completion, session cookies and refresh,
profile/email/MFA/deletion routes, prepared SQL queries, upload validation,
provider URL restrictions and errors, SVG escaping, and client/server imports.
No high-confidence authentication bypass or exposed API key was found within
this scope. This statement does not establish that no other vulnerability exists.

## Secret and browser checks

- The initial scan covered 603 tracked files and 2,074 historical text blobs.
  Recognizable provider tokens, private keys and credential-bearing database
  URLs were not found. This is pattern-based coverage, not detection of every
  possible secret format.
- Twelve configured secret values were also compared with tracked files and
  browser assets without printing the values; none matched.
- The production browser build contains no source maps or matched private
  configuration, provider credentials or checked server-prompt fragments.
  Private service imports now fail the client build.
- Browser inspection confirmed that the sign-in screen does not load the main
  studio chunk before authentication. All 23 initial scripts carried the
  response's nonce; an unsigned inline script was blocked.
- The isolated production Worker returned 404 for the quality lab, client-entry
  manifest, Vite manifest and source-map probes. The public landing, contact
  transition and sign-in screen rendered successfully under CSP.

Browser JavaScript, rendered content, API paths and the current user's requests
remain inspectable. Minification and source-map exclusions reduce disclosure;
they do not make client code secret. Server credentials, private prompts and
authorization decisions must remain on the server. HTTPS image/media sources
remain allowed for supported social-account and post-comment previews. Inline
styles remain allowed for React and animation compatibility.

## Validation and release boundary

Run `npm run test:security`, `npm test`, `npm run lint`, `npm run typecheck`,
`IRSAL_DEPLOY_TARGET=cloudflare npm run build`, and
`npm run check:browser-security`. CI runs the security tests as part of the full
suite, rejects high-severity dependency advisories and checks the public build.
The final offline suite passed all 388 tests; lint, TypeScript, the Cloudflare
build, and browser-asset checks also passed. The local development server still
serves the quality lab, while the production build denies it.
Keep dependency checks current: zero known advisories today is not a lasting
security certification.

Production was only probed without authentication. The sampled studio APIs
returned 401; `/.env` and `/.git/config` returned 404. The live benchmark page was
public and the sampled live responses lacked these new security headers. This
review did not deploy changes, rotate secrets, modify accounts, run paid
generation, or write production fixtures. Concurrent UI work in the checkout
was preserved; browser verification used an isolated source/build snapshot.

A release must follow `AGENTS.md`: review the intended changes, run the required
checks, then verify the deployed Worker version, production browser bundles and
a fresh authenticated runtime status. The live enabled-account list, MFA
configuration, credential scopes, Cloudflare account controls and secret
rotation history were not independently audited here. Authenticated real-provider
sign-in and MFA completion were not exercised by this credential-free review.

References: [Cloudflare static asset headers](https://developers.cloudflare.com/workers/static-assets/headers/),
[OWASP Content Security Policy guidance](https://cheatsheetseries.owasp.org/cheatsheets/Content_Security_Policy_Cheat_Sheet.html),
and the [ws memory-exhaustion advisory](https://github.com/websockets/ws/security/advisories/GHSA-96hv-2xvq-fx4p).
