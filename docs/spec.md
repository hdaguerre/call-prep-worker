# Spec: account call-prep app on Cloudflare, connected to Claude

## Why

A sales team selling an AI inference API (image, video, audio, LLMs, 3D and moderation through one API) needs a fast
first read on an account before a call. Does generative media sit at the core of their product? Which modalities
does it use? Are there signs of volume? Who should the rep look for, and what's the opening question?

The goal was a small internal tool on Cloudflare, connected to Claude, shipped early and checked against hand-labelled
accounts, with its limits written down.

## Decisions

- Stack: one Cloudflare Worker in TypeScript, serving one static page (Workers static assets) and a JSON API.
  Workers KV for the cache, the daily counter and saved runs. Deploys to `*.workers.dev`.
- LLM: Claude Haiku 5.5 through OpenRouter (`MODEL` in `wrangler.jsonc`; switching to a larger model is a one-line
  change). The key is a Worker secret, never in code.
- The Worker fetches the pages itself rather than using a model's web search: the homepage plus up to 3 linked
  pages that look like product, pricing, API, docs or about. Deterministic and cheap, and every fact can be checked
  against text the Worker holds.
- The model reports facts, code decides. Claude returns structured facts, each with a quote copied from the pages.
  The score, the verdict, the products to lead with and the roles to find are computed in code.
- Quote check: a fact whose quote isn't in the fetched text (ignoring case and whitespace) is dropped and counted.
- CRM step is a preview only: the HubSpot company properties it would set, shown as JSON. Nothing is written.
- Company-level only: no names, emails or profiles. The buying group is a list of roles keyed by modality.
- Neutral branding: the page carries no vendor's logo or wording.

## Guards

The URL is public, so:

- Input must be a public hostname: no IPs, no internal TLDs (`localhost`, `internal`, `local`...), no ports, no paths.
- Fetches are https only and stay on that site. Redirects are followed by hand and each hop is checked before it is
  requested (3 hops at most). 8 seconds per page, 1 MB per page cut while streaming, 30,000 characters in total.
- HTML is stripped in one forward pass, so a page with unclosed tags can't make parsing quadratic.
- Briefs are cached 24 hours per hostname. New briefs are capped at 30 a day (a KV counter, not atomic). The
  OpenRouter key carries its own credit limit as the hard spend guard.
- Sites that answer 401, 403 or 429 get a plain "blocks automated readers" message rather than a retry.

## Facts the model reports

| Fact | Meaning |
|---|---|
| `what_they_ship` | Up to 2 plain sentences, each with a quote |
| `core_gen_media` | Is generating or transforming media what users come for, or a side feature? |
| `modalities` | Up to 8: image generation, image editing, video, audio, LLM, 3D, media processing, moderation |
| `volume` | Up to 6: public API, developers as users, usage pricing, scale claim, enterprise |
| `sells_inference` | Does the company sell inference, GPU compute or a model API as its business? |
| `own_models` | Is selling access to models the company trained its main business (a model lab)? |

## Scoring (in code)

See the rubric table in the README and the comments at the top of `src/score.ts`. Kinds:

- buyer: scored normally. Below 50 the page says "no fit".
- hybrid: a gen-media app that also resells models. Scored as a buyer, flagged "qualify first".
- inference seller: sells inference and has no gen-media product of its own. Scored 0, "competitor or partner".
- model lab: sells access to its own models as its main business. Scored 0, "competitor or partner".

## Run history

Every new brief is saved with no expiry (`run:<host>:<inverted time>`, plus a `domain:<host>` summary so a list is one
KV call). Listing runs, opening one and running a domain again (skipping the cache) need a passcode, stored as the
Worker secret `HISTORY_PASSCODE` and compared in constant time. Re-runs still count against the daily cap. Design:
`docs/superpowers/specs/2026-12-29-run-history-design.md`.

## The check

Nine domains, labelled by hand before looking at the output. The result is reported in the README as how many land on
the right side of the 50-point line, how many facts the quote check dropped, and what changed after each pass.
`npm run check` reruns it against a running Worker.

## Not built (see README, "Next")

A real HubSpot write, product-usage signals joined to the domain, Slack alerts on high-fit sign-ups, the brief as an
MCP tool, and browser rendering for JavaScript-only sites.
