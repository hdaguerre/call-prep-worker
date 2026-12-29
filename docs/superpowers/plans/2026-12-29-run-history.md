# Run History Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Save every brief permanently, and let the owner, behind a passcode, list past runs, open any of them and run a domain again.

**Architecture:** A new `src/history.ts` owns run storage in the existing KV namespace and the passcode check. `src/index.ts` adds the owner routes and saves each new brief. `public/index.html` gets an owner panel.

**Tech Stack:** Cloudflare Workers, KV, TypeScript, Vitest (Node).

**Spec:** docs/superpowers/specs/2026-12-29-run-history-design.md

## Global Constraints

- Passcode: Worker secret `HISTORY_PASSCODE`. Sent as `authorization: Bearer <passcode>`. Compared in constant time.
- If `HISTORY_PASSCODE` is unset, the history endpoints return 404.
- Keys: `run:<host>:<inverted timestamp, 13 digits>` (full brief, metadata `{createdAt, score, kind}`) and
  `domain:<host>` (metadata `{host, createdAt, score, kind, runs}`). No expiry.
- Re-runs (`fresh: true`) are owner only and still count against `DAILY_CAP`.
- Visitor behaviour of `POST /api/brief` is unchanged apart from saving the run.

## Review Focus

- A wrong or missing passcode on every owner route → 401, with no data in the body (route tests).
- `fresh: true` without the passcode → 401, and nothing is spent (route test: buildBrief not called).
- `GET /api/run/<key>` with a key outside `run:` (e.g. `cap:2026-12-29`) → 400 (route test).
- More than one page of KV list results → all domains returned (history test with page size 2).
- A failed brief (422 or 502) → nothing saved (route test).

---

### Task 1: history module

**Files:** Create `src/history.ts`, `test/history.test.ts`, `test/fake-kv.ts`

**Produces:**
- `saveRun(kv: KVNamespace, brief: Brief): Promise<string>`: returns the run key, updates `domain:<host>` (runs + 1).
- `listDomains(kv): Promise<DomainSummary[]>`: newest run first; pages through `list()` cursors.
- `listRuns(kv, host): Promise<RunSummary[]>`: newest first, metadata only, each with its `key`.
- `getRun(kv, key): Promise<Brief | null>`: rejects keys not matching `/^run:[a-z0-9.-]+:\d{13}$/` by throwing.
- `isOwner(req: Request, passcode: string | undefined): Promise<boolean>`: SHA-256 both sides, compare all bytes.

- [ ] Tests: save then list shows the run; two runs of one domain list newest first, `runs: 2`; listDomains pages
      past a page size of 2; getRun refuses `cap:x`; isOwner true for the right Bearer, false for wrong, missing, or
      an unset passcode.
- [ ] Watch them fail, implement, watch them pass, commit.

### Task 2: routes

**Files:** Modify `src/index.ts`; create `test/index.test.ts` (mocks `../src/brief`).

- [ ] Tests: a new brief is saved; a cached brief is not saved again; `fresh` skips the cache for the owner, and
      returns 401 for a visitor without calling buildBrief; the history routes return 401 without the passcode and 404
      when it's unset; `/api/run/cap:x` → 400; a 422 brief saves nothing. Cache key unchanged (`brief:v6`).
- [ ] Watch them fail, implement, watch them pass, commit.

### Task 3: page

**Files:** Modify `public/index.html`.

- [ ] Pull the card rendering into `show(brief)`. Add the owner link, passcode field, history list, runs list, "Run
      again" and "Lock". Keep the passcode in localStorage.
- [ ] Verify in the browser against `wrangler dev` with a test passcode in `.dev.vars`: unlock, wrong passcode,
      run, run again, open an old run, lock. Commit.

### Task 4: ship

- [ ] `npm test`, `npx tsc --noEmit`. Deploy after the owner sets `HISTORY_PASSCODE`; check that unlocking works live.
