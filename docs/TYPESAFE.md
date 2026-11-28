# TypeSafe Jev in Irsal

Jev is used for one job: classifying a spoken Studio request as navigation to an enabled screen. It has no other role. Poster briefs, branding, clarification, captions, event details, reference matching and commission checks are not Jev calls; they use deterministic rules or the native text/image paths.

The voice navigation path (`lib/studio-voice-navigation.ts`) answers only for an explicit, supported screen request. Anything else returns `none` and falls through to the normal voice path. Navigation never starts image work, saves, publishes or changes records.

## Configuration

Use the installed `typesafe-ai` skill when changing this integration. The official contract is [System One](https://docs.typesafe.ai/introduction); the adapter posts to `https://api.typesafe.ai/v1/systemone` and validates Noul probabilities, Choice distributions and Score distributions before using them.

Server-only configuration:

```dotenv
TYPESAFE_API_KEY=
TYPESAFE_MODEL=jev-1.13.0
TYPESAFE_MODE=active
```

The local key belongs in ignored `.env` (or the existing private environment file), never in browser-prefixed variables or Git. Deployed Workers require their own separate secret. `active` uses confident judgments; `shadow` records judgments without applying them; `off` or a missing key skips requests. `/api/status` exposes only mode, model and integration version. Never treat an unavailable result as a passed review.

The adapter caps state/question bytes conservatively, uses a five-second total timeout and at most one overload retry (429/529 with a short Retry-After). It uses `redirect: 'manual'`, which is supported by Workers, and rejects redirect responses without forwarding the API key. Workers rejects `redirect: 'error'` before sending a request; Node-only transport mocks cannot detect this, so the chat adapter also has a native Workers runtime regression test. It validates response types/options/distributions, caps response bytes and logs timings/status/model/token counts without state or credentials. Thresholds are application heuristics, not calibrated accuracy guarantees. Brand-conflict/omission warnings use 0.8 to request one bounded text correction before a paid image; other commission checks use 0.9 and caption corrections use 0.97. Explicit yes/no criteria distinguish brand conflicts from user overrides and detached categories. English is the strongest documented language; Arabic needs representative human evaluation.

## Verification

- `npm test` covers the Jev transport (`tests/jev.test.mjs`) and the Workers fetch path (`tests/jev-worker.test.mjs`).
- Voice navigation contracts are covered by `tests/studio-voice.test.mjs` and `tests/studio-agent-api.test.mjs`.

