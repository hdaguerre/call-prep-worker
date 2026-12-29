# call-prep-worker

**Live: https://callprep.hdaguerre.workers.dev**

You type a company's domain and get a call brief for a rep selling an AI inference API (image, video, audio, LLMs,
3D and moderation through one API). The app reads the company's own site. Claude reports facts, each with a quote
copied from the page. Code drops any fact whose quote isn't on the page, then scores fit with a fixed rubric. The
model never picks the score.

It runs as one Cloudflare Worker with one static page. Claude Haiku 5.5 is called through OpenRouter, and briefs are
kept in Workers KV.

![A brief for creatify.ai: fit 89, the points behind the score, an opener angle, what to lead with, who to find, and the quoted evidence](docs/img/creatify-ai.png)

## The check

Nine domains, labelled by hand before looking at the output: five that should fit, four that shouldn't.

**8 of 9** land on the right side of a 50-point line. The quote check dropped 0 facts. The nine briefs cost $0.015 on
OpenRouter. Scores are from the current rubric (fix 9), applied to the same saved facts.

| Domain | Expected | Score | Right? | Why |
|---|---|---|---|---|
| photoroom.com | fit | 79 | yes | Generative media is the product, 4 modalities, API, usage pricing, scale, enterprise |
| krea.ai | fit | 52 | yes | Generative media is the product, 3 modalities |
| captions.ai | fit | 65 | yes | Generative media is the product, 3 modalities, usage pricing, scale, enterprise |
| picsart.com | fit | 97 | yes | Generative media is the product, 6 modalities with video, names Replicate; it also resells 282 models, so it's flagged "qualify first" |
| hedra.com | no fit | 0 | yes | Sells inference itself: a competitor or partner |
| elevenlabs.io | no fit | 0 | yes | Trains and sells its own models: a competitor or partner |
| basecamp.com | no fit | 0 | yes | No generative media on its pages |
| zillow.com | no fit | 0 | yes | No generative media on its pages |
| gusto.com | no fit | error | no | Its site blocks automated readers, so there's no brief |

Full output of the original run (first rubric): [check/results.md](check/results.md). Labels: [check/labels.json](check/labels.json).

## A prospect list from lookalikes

The check proves the scoring. The next question is whether it finds accounts worth a call. I picked 20 AI video and
image companies that look like the public case studies of inference APIs (video platforms, image platforms, AI art
communities) and ran them all on Dec 29 2026, for about $0.04. These are test cases, not anyone's customers. The ten
below open as saved briefs from the strip at the top of the [live page](https://callprep.hdaguerre.workers.dev), in
this order, without spending a run.

| Domain | What they make | Score | Worth knowing on the call |
|---|---|---|---|
| getimg.ai | AI image platform | 98, qualify first | 6 modalities with video, names 7 models, and also sells model access |
| veed.io | AI video editor | 97, qualify first | Names fal.ai on its site, so the opener is price against a named rival |
| pictory.ai | AI video | 93 | 5 modalities, API, enterprise plan, names 4 models |
| fliki.ai | Video from text | 89 | Video, voice and images; names ElevenLabs, Flux, Kling, Veo |
| creatify.ai | AI video ads | 89 | 4 modalities, public API, usage pricing; names Kling, Veo, Seedance |
| synthesia.io | AI avatar video | 89 | 6 modalities, API, enterprise; names Veo |
| d-id.com | AI avatars | 87 | Video, audio and LLM; API with usage pricing |
| arcads.ai | AI UGC video ads | 79 | Video and audio; names Kling, Veo, Seedance |
| invideo.io | AI video | 76 | Names 8 model families, so it already buys from more than one place; no public API |
| opus.pro | AI video clips | 73 | Video and audio only, but API, pricing and enterprise |

Close behind: tavus.io 70 (qualify first), pixai.art 68, seaart.ai 68, starryai.com 68, kapwing.com 53.

Two notes for anyone building a real list from this. I first typed synthesia.com and got a 0. That domain is a Spanish
chemicals company ("Sistemas de Poliuretano"), so the 0 was right; the AI video company is synthesia.io, which scores
89. The input domain matters as much as the scoring. And five sites couldn't be read at all (civitai.com, tensor.art,
freepik.com and leonardo.ai block automated readers; playground.com wouldn't load), the same limit gusto.com hit in
the check. A rep would still have to look at those by hand.

<table><tr>
<td width="50%"><img src="docs/img/veed-io.png" alt="veed.io: qualify first, 97. Flagged because it also offers models through a fal.ai deployment"></td>
<td width="50%"><img src="docs/img/getimg-ai.png" alt="getimg.ai: qualify first, 98. An AI creative platform that also sells model access through its own API"></td>
</tr></table>

**What changed after the first pass (5 of 8):**

1. hedra.com was relabelled from fit to no fit. Its site sells inference ("Krea cut image-edit time… on Hedra's
   inference stack"), so it competes rather than buys. I added a `sells_inference` fact: a seller with no gen-media
   product of its own scores 0 and is flagged.
2. basecamp.com scored 35 on volume signals alone (API, pricing, scale). Those points now count only once some
   generative media is found, since they measure how much a company generates, not how big it is.
3. krea.ai was unreadable once: a 645 KB homepage behind a redirect. The timeout went from 5 to 8 seconds, and the
   homepage gets one retry.
4. picsart.com sells "282 production-ready models from 32 providers" next to its own editor. I added a hybrid
   kind: scored as a buyer, flagged to qualify first.
5. One reply from the model came back cut off, so invalid JSON or a 429/5xx now gets one retry.

**And after a reviewer-style test:**

6. elevenlabs.io scored 100 as a buyer. Its page says "We build our own foundational models". I added an
   `own_models` fact. It counts only when selling access to the company's own models is its main business, so Picsart
   having "its own AI video model" among 282 others doesn't make it a model lab.
7. "Claude" was counted as a provider for Photoroom, from "Photoroom MCP in Claude, ChatGPT & more". That's an
   integration, not what runs their images. General AI vendors were dropped from the provider list, a company's own
   name no longer counts, and the label now says "mentioned on their site".
8. picsart.com failed twice when the reply hit the output limit. The limit went from 2,000 to 4,000 tokens, and
   the lists in the prompt are capped.
9. The score couldn't rank. 9 of the top 10 lookalikes scored 85 to 100, because most points paid for signals every
   AI media company shows (API, pricing, scale, enterprise). Those are now worth less, modalities are weighted by
   what a call costs to run (video counts most), and the vendor signal is graded (a named reseller like fal.ai
   counts most). No domain scores 100 now, the top 10 spread from 73 to 98, and the check still gets 8 of 9.

**Scores move between runs.** The model doesn't always report the same facts. In repeat runs, captions.ai landed
between 65 and 85 and photoroom.com between 95 and 100 under the first rubric. None of them crossed the 50-point line.

## How it works

1. Read the site. The homepage, plus up to 3 linked pages whose path looks like product, pricing, API, docs or
   about. https only, same site only. Every redirect hop is checked before it's requested, with 3 hops at most. Each
   page gets 8 seconds and is cut at 1 MB while it streams. Tags are stripped in one forward pass, so a hostile page
   can't make parsing slow. All pages together are capped at 30,000 characters.
2. Report facts. One call to Claude Haiku 5.5 with a strict JSON schema ([src/facts.ts](src/facts.ts)). It
   returns what the company ships, whether generative media is the product, which modalities it uses, volume
   signals, whether it sells inference, and whether it sells its own models. Every item carries a quote.
3. Check quotes. A fact whose quote isn't in the fetched text (ignoring case and whitespace) is dropped and
   counted ([src/validate.ts](src/validate.ts)).
4. Score in code ([src/score.ts](src/score.ts)):

   | Signal | Points |
   |---|---|
   | Generative media is the product, not a side feature | 30 |
   | Modalities, weighted by what a call costs: video 12, audio 6, image generation 6, 3D 5, image editing 4, LLM, processing and moderation 2 each | up to 35 |
   | Public API or developers as users | 10 |
   | Usage-based pricing (per image, second, credit) | 5 |
   | Scale claim | 5 |
   | Enterprise plan or sales | 5 |
   | Vendors named on their site: one 4, two 6, three or more 8, a reseller platform (fal.ai, Replicate) 10 | up to 10 |

   API, pricing, scale, enterprise and provider points count only when some generative media is found. A model lab
   or an inference seller with no app of its own scores 0. A gen-media app that also resells models is scored as a
   buyer and flagged.

5. Write the brief. A verdict, the points behind the score, an opener angle, the products to lead with, the roles
   to look for, the quoted evidence, and the HubSpot properties it would set (shown, never written).
   The opener is built in code from that company's own checked facts: it opens on their words for what they make,
   then the strongest vendor signal (a reseller like fal.ai they name, the model families they name, or none), and
   ends on a price question in the unit of their main modality (per image, per second of video).

**Cost and abuse guards:** the input must be a public hostname (no IPs, internal names, ports or paths). Briefs are
cached for 24 hours per domain. New briefs are capped at 30 a day, and a slot is only used once the site has been
read and the model is about to run, so a dead or blocked domain costs nothing. The OpenRouter key has its own credit
limit, which is the real spend guard, because the KV counter isn't atomic and a burst can overshoot it. A brief costs
about $0.002. The page ships with a strict Content-Security-Policy (scripts from the same origin only).

**Run history:** every brief is saved with no expiry. In a window behind the Owner link, the owner can list past
runs, open any of them, run a domain again, and delete one run or all of a domain's runs (after a confirm; deleting
is permanent), behind a passcode stored as a Worker secret. Without the secret, history stays switched off. Each run
records whether the owner or a visitor ran it. Owner briefs skip the daily cap and never read or write the public cache, so
a fresh run can't overwrite what visitors see.

**Saved prospect briefs:** a strip pinned at the top of the page opens the ten lookalike prospects above, ranked
(static snapshots in [public/samples/](public/samples/), saved on Dec 29), so a visitor can see real output without
spending a run or waiting for one. They're copies, read-only, and separate from the private history.

## What it isn't

- Not usage data. A homepage says what a company claims, not what it runs or how much it spends.
- Not a CRM integration. The HubSpot block is a preview; nothing is written anywhere.
- No people data. The buying group is a list of roles to look for, not names.
- Not a qualification. The score is a starting point for the rep.
- Some sites can't be read. Sites that block automated readers (gusto.com, adobe.com) get a plain message.
  Pages built entirely in JavaScript come back thin.

## Run it

Needs Node 22+ and an [OpenRouter](https://openrouter.ai) key.

```bash
npm install
cp .dev.vars.example .dev.vars     # add OPENROUTER_API_KEY; HISTORY_PASSCODE is optional
npm test                           # 94 tests
npx wrangler dev                   # http://localhost:8787
npm run check                      # runs check/labels.json against the local Worker
```

Deploy to your own Cloudflare account:

```bash
npx wrangler kv namespace create call-prep-cache   # put the id in wrangler.jsonc
npx wrangler secret put OPENROUTER_API_KEY
npx wrangler secret put HISTORY_PASSCODE           # optional, 20+ random characters
npx wrangler deploy
```

After a change to the prompt or the rubric, bump the `brief:vN` cache key in [src/index.ts](src/index.ts) so old
briefs aren't served.

## Next

- Write the brief to HubSpot behind a button, with the preview as the confirmation step.
- Join product-usage signals (API sign-ups, spend) to the domain, so the score uses what they run, not what they say.
- A Slack alert when a high-fit company signs up.
- Expose the brief as an MCP tool, so Claude can call it during call prep.
- Pages built in JavaScript: render them with Cloudflare's Browser Rendering instead of plain fetch.

The design notes are in [docs/spec.md](docs/spec.md).
