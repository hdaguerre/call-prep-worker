# Run history (private, behind a passcode)

## Why

Briefs live in KV for 24 hours under one key per domain, and every scoring change starts a new key, so past
runs disappear. The owner wants every run kept, the option to run a domain again, and to read earlier runs.

## Goals

- Every brief that gets generated is saved, with no expiry.
- The owner can list the domains run, see each domain's runs (date, score, kind), and open any of them.
- The owner can run a domain again, skipping the 24-hour cache. The new run is saved next to the old ones.

## Non-goals

- No accounts, no per-visitor history, no editing or deleting runs from the page.
- No importing briefs from before this change. Those are only in the 24-hour cache.

## Anti-goals

- History must never be readable without the passcode. The site is public, and the owner researches real prospects.
- Re-runs must not get around the daily cap or the OpenRouter credit limit.

## Approaches

| Approach | Trade-off |
|---|---|
| Shared history, visible to all visitors | Simplest. But prospect research becomes public. |
| **Private history behind a passcode (picked)** | A bit more work. Visitors get briefs as today. |
| History only in the browser (localStorage) | Lost when the browser is cleared or on another device. Fails the "don't lose it" goal. |

## Design

- **Passcode:** Worker secret `HISTORY_PASSCODE`, set with `npx wrangler secret put HISTORY_PASSCODE`.
  Sent by the page as `authorization: Bearer <passcode>`, compared in constant time. If the secret isn't set,
  the history endpoints return 404.
- **Storage (KV, same namespace):**
  - `run:<host>:<inverted timestamp>` holds the full brief. The inverted timestamp makes listing newest first.
    Metadata `{createdAt, score, kind}` lets a list show the runs without fetching each one.
  - `domain:<host>` holds the latest run's metadata, plus the run count. Listing `domain:` returns every domain
    in one call.
- **Endpoints:**
  - `POST /api/brief {domain}`: unchanged for visitors. Every new (uncached) brief is also saved as a run.
  - `POST /api/brief {domain, fresh: true}`: owner only. Skips the cache, still counts against the daily cap.
  - `GET /api/history`: owner only. Domains, each with its latest score, kind, date and run count.
  - `GET /api/history/<host>`: owner only. That domain's runs (metadata only).
  - `GET /api/run/<key>`: owner only. One saved brief.
- **Page:** an "Owner" link under the form opens a passcode field. Once unlocked, a History panel lists the domains;
  clicking one shows its runs, and clicking a run shows that brief in the usual card. Each brief gets a "Run again"
  button. A "Lock" button forgets the passcode, which the browser otherwise keeps in localStorage.

## Limits, stated rather than engineered away

- No lockout on wrong passcodes, so the passcode must be long (20+ random characters).
- KV is eventually consistent: a run can take up to about a minute to appear in lists from another location.
- KV lists return 1,000 keys per page. The endpoints page through them, which is plenty at demo scale.

## Left to the builder

The exact layout of the History panel, and the error copy.
