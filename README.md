# Where Are We With AI?

A calm, self-updating, static public check-in on AI capabilities, workforce productivity, jobs/layoffs, cyber security, and banking stability.

## Architecture

1. **Deterministic Data Fetch (`scripts/fetch-data.mjs`)** — Zero AI. Pulls primary public data directly into `public/data/metrics.json`:
   - **Capabilities:** Official METR Time-Horizon YAML (`https://metr.org/assets/benchmark_results_1_1.yaml`)
   - **Productivity:** FRED `OPHNFB` (Quarterly Nonfarm Business Real Output Per Hour)
   - **Jobs & Layoffs:** FRED `UNRATE`, `LNS14000036`, `USINFO`, `CES6054000001`, `JTSJOL`, `ICSA`
   - **Banking & Cash:** FRED `WCURCIR`, `DPSACBW027SBOG`, `DPSSCBW027SBOG`, `WLCFLPCL`
   - **Markets & Attention:** Yahoo Finance (`KRE`, `^VIX`, `NVDA`, `SOXX`, `ANT`, `GC=F`), Polymarket Gamma API, Wikimedia 30-day Pageviews, and CISA/Google News RSS velocity (`public/data/news-inbox.json`).
2. **Two-Pass AI Editorial Updater (`scripts/update-editorial.mjs`)** — Writer + Fact-Check Critic pass that reads `metrics.json`, `news-inbox.json`, and the previous `editorial.json` to update structured prose without touching charts or inventing statistics.
3. **Deterministic Verification Gate (`scripts/verify-editorial.mjs`)** — Blocks publication if schema, dates, URLs, or anti-sensationalism rules fail.
4. **Pure Static Frontend (`src/App.tsx`)** — Reads `./data/metrics.json` and `./data/editorial.json`. Zero backend servers, $0 hosting, survives viral traffic spikes.

## Automated Cloud Setup (GitHub Actions)

1. Push this repository to GitHub (`main` branch).
2. Add **one** LLM API key in **Settings → Secrets and variables → Actions → Secrets**:
   - `ANTHROPIC_API_KEY` *(default: `claude-sonnet-4-20250514`)*, **or**
   - `OPENAI_API_KEY` *(default: `gpt-4.1-mini`)*, **or**
   - `GEMINI_API_KEY` *(default: `gemini-2.5-flash`)*
   - *(Optional repo variables: `EDITORIAL_PROVIDER`, `EDITORIAL_MODEL`)*
3. Enable **Settings → Pages → Source: GitHub Actions** (or connect the repo to **Vercel** / **Cloudflare Pages**—zero config needed).

`.github/workflows/update-data.yml` runs automatically:
- **Daily** at 7:00 AM ET (`12:00 UTC`)
- **Thursdays** at 4:45 PM ET (`21:45 UTC`, 15 min after the Fed `H.4.1` cash & Discount Window print)
- **Fridays** at 9:00 AM ET (`14:00 UTC`, after BLS Jobs & Fed `H.8`)

## Local Development

```bash
npm install
npm run update:all   # Fetches live metrics, runs editorial update (if key set), verifies schema
npm run dev          # Opens http://localhost:5173
npm run build        # Production static bundle in dist/
```
