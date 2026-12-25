# BitNews — Bitcoin News Tracker

BitNews polls Bitcoin news RSS feeds (CoinDesk, Cointelegraph, The Block, Decrypt, Bitcoin Magazine, Google News), uses an LLM to classify stories about news that may move the Bitcoin price, stores everything in Vercel Blob, and pushes matching stories to your phone via [ntfy](https://ntfy.sh). A web UI shows a filterable live feed and a per-day digest.

A scheduled GitHub Actions workflow pings the app's poll endpoint every 30 minutes, keeping the deployed app self-sustaining.

## How it works

- `POST /api/poll` (also accepts `GET`) runs the pipeline: fetch feeds → dedupe against the blob store → LLM-classify new stories → notify ntfy. Requests must carry `Authorization: Bearer $CRON_SECRET`; anything else gets `401`.
- The UI at `/` shows the feed with filters; `/day/<date>` shows a day's digest.

## Setup

### 1. Deploy to Vercel

Import this repository into Vercel. The app stores stories in [Vercel Blob](https://vercel.com/docs/vercel-blob); add a Blob store to the project and the `BLOB_READ_WRITE_TOKEN` env var is provisioned automatically.

### 2. Set environment variables

In the Vercel project settings (or `.env.local` for local development), set:

| Variable | Required | Description |
| --- | --- | --- |
| `OPENROUTER_API_KEY` | yes | API key for LLM classification (openrouter.ai) |
| `NTFY_TOPIC` | yes | ntfy topic to push notifications to (use `bit-news`) |
| `CRON_SECRET` | yes | Shared secret guarding `/api/poll` |
| `DAY_TIMEZONE` | no | Timezone for the daily digest grouping (default `America/Detroit`) |
| `LLM_MODEL` | no | Override the default model (default: nvidia/nemotron-3.5-super-vl:free) |

See `.env.example` for a ready-made file.

### 3. Schedule the poll with GitHub Actions

1. Push this repository to GitHub.
2. In the repo's **Settings → Secrets and variables → Actions**, add:
   - `APP_URL` — your deployed URL, e.g. `https://<project>.vercel.app`
   - `CRON_SECRET` — the same secret you set on Vercel
3. Make sure GitHub Actions is enabled. The workflow in `.github/workflows/poll.yml` runs every 30 minutes and fails the run if the poll endpoint does not return `200`. Concurrent poll runs are serialized by the workflow's `concurrency` group, so overlapping runs queue instead of clobbering each other.

### Manual trigger

To poll on demand (outside the schedule):

```bash
curl -X POST -H "Authorization: Bearer <secret>" $APP_URL/api/poll
```

Or in GitHub: **Actions → Poll Bitcoin news → Run workflow**.

### Notifications

Subscribe to the ntfy topic on your phone with the [ntfy app](https://ntfy.sh) or `https://ntfy.sh/<topic>`. Note: the default topic `bit-news` is **public** — anyone could read it or post fake alerts to it. Set `NTFY_TOPIC` to a random, private string if that matters to you.

### Changing the timezone

The daily grouping timezone is `DAY_TIMEZONE` (default `America/Detroit`). Change it in Vercel's environment variables (and locally in `.env.local`), then redeploy.

## Local development

```bash
npm install
cp .env.example .env.local   # fill in your values
npm run dev
```

Tests: `npm test` (vitest). Build: `npm run build`.
