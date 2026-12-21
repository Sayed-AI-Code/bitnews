# BitNews — Design

Date: 2026-12-21
Status: approved by owner in conversation

## Intent

The owner wants a tool that automatically keeps track of every Bitcoin news
item each day, flags the ones that may trigger price up/down moves, and
pushes them to his phone. He will read the news on the web and get push
notifications via ntfy. He has no opinions on sources or classification
method — all such choices are delegated to the builder ("I have no idea, go
with yours").

## What the owner decided

- Hosted web tool deployed on Vercel.
- Push notifications via ntfy, topic: `bit-news` (owner's existing topic).
- Push **every** tracked story (owner explicitly chose this over
  high-impact-only or daily-digest).

## Goals

- Collect Bitcoin news continuously from public sources, without API keys
  for the news sources themselves.
- Classify each story by likely price direction and impact using an LLM.
- Store every story permanently; never show the same story twice.
- Web UI:
  - "All" view: every story, newest first.
  - Filters: bullish / bearish / neutral, and high impact.
  - Daily view: all stories from a given day (the "everyday" digest).
- Push each new story to ntfy `bit-news` with direction, impact, title,
  one-line summary, and link.

## Non-goals

- Price prediction, trading signals, or backtesting.
- User accounts, authentication, personalization, multi-user support.
- Historical backfill beyond the most recent feed window (RSS only exposes
  recent items; that is fine).
- Twitter/X ingestion (access requires paid APIs; out of scope).
- Mobile-native apps; the web UI just needs to be usable on a phone.

## Constraints

- Vercel Hobby (free) tier: serverless functions, Vercel Blob or
  Marketplace storage (Neon Postgres) are acceptable. No always-on server.
  Vercel Hobby cron cannot fire every 30 minutes reliably, so scheduling
  lives in GitHub Actions (owner's decision).
- No paid news APIs. RSS feeds only for collection.
- One external paid dependency: an LLM API key (OpenAI or Anthropic),
  supplied by the owner as a Vercel environment variable. The builder picks
  the provider; the code should keep the provider call isolated in one
  module so switching is cheap.
- ntfy is free public infrastructure: `POST https://ntfy.sh/<topic>` with
  title/priority/tags headers and the summary as the body. Topic stays
  public/unauthenticated (owner's decision); anyone guessing the name could
  post fake alerts, accepted.
- The owner lives in Michigan, USA. Day boundaries use `America/Detroit`
  (exposed as `DAY_TIMEZONE` env var, defaulting to `America/Detroit`).

## The "how" as decided by the owner

(Nothing beyond the three bullets in "What the owner decided" — the owner
delegated the rest.)

## Design

### Sources (builder's call, this is the proposal the owner approved)

Poll every 30 minutes via a Vercel cron job:

- CoinDesk, Cointelegraph, The Block, Decrypt, Bitcoin Magazine, CoinGape
  RSS feeds.
- Google News RSS query feed for "Bitcoin" as a catch-all for other outlets.

Exact feed URLs: builder verifies each is live at implementation time and
swaps dead ones for equivalent reputable outlets.

### Pipeline (cron: fetch → dedupe → classify → store → notify)

1. Fetch all feeds; parse title, link, source, published time, summary.
2. Dedupe against storage: skip if URL seen, or if normalized-title hash
   (lowercase, strip punctuation/stopwords) matches a story from the last 14
   days. Same story syndicated across outlets counts once.
3. For each new story, one LLM call (batched: one call can classify several
   stories to save tokens) returns per story:
   - `direction`: bullish | bearish | neutral
   - `impact`: high | medium | low
   - `reason`: one line, why it may move price (or why not)
   - `summary`: 1–2 sentences
   Failures degrade gracefully: story is stored with direction=unknown,
   impact=low, and classification retried on next run.
4. Persist story rows.
5. Send one ntfy push per new story **immediately, even if classification
   failed** (owner's decision): unclassified stories push as
   "⚪ Unknown — <headline>" and the site later shows the completed
   classification. Classified pushes: title like
   "🔴 Bearish · High — <headline>", body = summary + link. Priority
   header: 5 for high impact, 3 otherwise. Tag by direction.

### Storage

Single table `stories`: id, url (unique), title, source, published_at,
fetched_at, summary, direction, impact, reason, title_hash. Any of Vercel
Blob (JSON file with optimistic locking) or Neon Postgres is acceptable;
builder picks based on what sets up easiest on the target account.

### Web UI

Next.js app on Vercel:

- `/` — all stories, newest first, infinite/paged scroll. Each card: time,
  source, direction badge, impact badge, title (links out), summary,
  reason line.
- Filter chips: Bullish / Bearish / Neutral / High impact (combinable with
  the list, client-side filter over fetched pages or query params — builder's
  call).
- `/day/<yyyy-mm-dd>` — that day's stories, plus a compact "daily summary"
  header line generated from the day's stories (counts of bullish/bearish,
  highest-impact item). A "day" runs midnight-to-midnight in
  `America/Detroit` (owner lives in Michigan, USA).
- Clean, fast, dark-mode-friendly; usable on a phone browser. Visual style
  is the builder's call; no brand constraints.

### Ops

- Scheduling: a GitHub Actions workflow (`.github/workflows/poll.yml`) runs
  `*/30 * * * *` and curls the app's `/api/poll` route, guarded by a
  `CRON_SECRET` bearer token. The route is the only pipeline entry point;
  Vercel cron is not used (Hobby limitation).
- Env vars (Vercel): `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` (whichever
  provider the builder picks), `NTFY_TOPIC=bit-news`, `CRON_SECRET`.
  GitHub repo secrets: `APP_URL` and `CRON_SECRET` for the workflow.
- README with deploy steps: push repo to GitHub, import into Vercel, set
  env vars, add repo secrets, enable Actions.

## Error handling & limits

- Feed fetch failure: log, skip that feed, continue with others.
- ntfy failure: log; do not re-push duplicates on retry (store a
  `notified_at` flag; only rows without it get pushed).
- LLM cost control: cap classification per run (e.g. 50 stories), batch
  multiple stories per call.
- Rate limits: none of the sources need keys; poll interval stays at 30
  minutes or higher to be polite.

## Left to the builder

- Provider choice (OpenAI vs Anthropic), storage choice (Blob vs Neon),
  feed URL verification and swaps, UI styling, page/pagination mechanics,
  batching prompt design.