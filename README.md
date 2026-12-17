# TokenTrail

**LLM FinOps & Indian PII Guard for Small Teams and Startups.**

TokenTrail gives engineering and product teams a single lightweight API gateway (`POST /api/v1/chat`) to attribute LLM spend by **team, workflow, and model**, catch Indian sensitive data (**Aadhaar, PAN, phone numbers, emails, payment cards**) before prompts leave your infrastructure, and uncover actionable savings with grounded AI analytics.

---

## Live Deployment

- **Live URL**: `[Add your Vercel deployment URL here, e.g. https://tokentrail.vercel.app]`

---

## Problem Statement

Teams across startups have embedded LLMs into support bots, KYC extraction, SQL copilots, and internal tools—yet most only see a single lumped monthly invoice from OpenAI, Anthropic, or Google. Nobody knows:

1. **Which team or workflow** is quietly burning 70% of the token budget.
2. **Whether sensitive customer data** (like Aadhaar numbers, PANs, or mobile numbers) is being pasted into third-party LLM prompts.
3. **Where frontier models are overused** on simple classification or copy tasks that a cheaper flash/mini model can handle.

---

## Startup Inspiration & Open-Source Reference

- **Industry Inspiration**: **Crystil** (raised a **$6M seed round in December 2026**) brought attention to enterprise LLM cost and governance visibility. **TokenTrail** is an original product designed specifically for **small teams and startups in India**—adding native Indian PII protection (Aadhaar, PAN, `+91` phone numbers), INR/USD dual currency views, Hinglish spend Q&A, and zero-friction deployment without enterprise bloat.
- **Open-Source Reference**: Inspired architecturally by open-source LLM observability and proxy projects such as **Langfuse** and **LiteLLM** (`[Confirm exact license from the upstream repository's LICENSE file before submission, e.g. MIT]`). TokenTrail's codebase is written from scratch with no copied code or branding.

---

## Key Features

- **Gateway & Log-Only Endpoint (`POST /api/v1/chat`)**: Drop-in proxy (forwards to Google Gemini) or `log_only: true` mode for reporting usage from external SDKs, authenticated via SHA-256 hashed Bearer API keys.
- **Indian-Context PII Guard**: Scans prompts and system instructions before anything leaves for **Aadhaar**, **PAN**, **Indian mobile numbers**, **email addresses**, and **Luhn-validated card numbers**. Workspaces choose `block` (HTTP `422`), `mask` (`[AADHAAR_REDACTED]`), or `warn` (`X-TokenTrail-PII-Warning`), with every intervention logged to `pii_events`.
- **Fintech Spend Dashboard**: Spend over time, breakdowns by team, workflow, and model, top expensive calls, and a monthly budget bar with an automatic **80% utilization alert**.
- **INR (`₹`) & USD (`$`) + Light / Dark Mode**: Instant currency toggle and restrained fintech UI with clearly labelled demo data (`is_demo = true`).
- **"Ask Your Spend" (English & Hinglish)**: Grounded FinOps chat over real Postgres aggregations—never invents numbers and explicitly says when data is unavailable.
- **Cost Optimizer**: Identifies workflows paying frontier prices for short/medium prompts and estimates monthly savings with a one-line rationale.

### Screenshots

- `[Screenshot Placeholder 1: Overview Dashboard with 80% Budget Alert & Team Breakdown]`
- `[Screenshot Placeholder 2: Playground Blocking an Aadhaar Number (HTTP 422)]`
- `[Screenshot Placeholder 3: AI Insights — Ask Your Spend (Hinglish) & Cost Optimizer]`

---

## Tech Stack

- **Backend**: Node.js, Express 5, TypeScript
- **Frontend**: Vanilla HTML, CSS, and JavaScript served cleanly by Express (`public/`)
- **Database & Auth**: Supabase (Postgres, Email/Password Auth, Row-Level Security via user JWT)
- **AI**: Google Gemini API (`gemini-3.5-flash-lite` by default via REST)
- **Validation**: Zod on every API route
- **Deployment**: Vercel (`api/index.ts` + `vercel.json`)

---

## AI Implementation Details

1. **Ask Your Spend (`src/lib/ai/ask-spend.ts`)**:
   - Uses **retrieval-grounded structured aggregation** instead of free-form LLM guessing.
   - Queries the workspace's last 30 days of `llm_logs` and `pii_events` (plus 7-day and 24-hour slices), builds a compact immutable `GROUND_TRUTH_JSON` snapshot, and instructs Gemini (`temperature: 0.1`) to answer strictly from those numbers in English or Hinglish.
   - If the workspace has 0 logs, it short-circuits deterministically without calling the model.
2. **Cost Optimizer (`src/lib/ai/optimizer.ts`)**:
   - Computes deterministic 30-day run-rate projections per `(team, workflow, model)` group using the workspace's `model_prices` table (`src/lib/pricing.ts`).
   - Pairs each high-spend candidate with a cheaper tier (`gpt-4o -> gpt-4o-mini`, `claude-3-7-sonnet -> claude-3-5-haiku`, `gemini-2.5-pro -> gemini-3.5-flash-lite`), calculates exact projected savings, and asks Gemini for a concise one-line engineering rationale.

---

## Installation & Local Setup

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Set up Supabase**:
   - Create a project in [Supabase](https://supabase.com).
   - Open **SQL Editor**, paste the full contents of [`supabase/migrations/0001_initial_schema.sql`](supabase/migrations/0001_initial_schema.sql), and click **Run**.

3. **Configure environment variables**:
   ```bash
   cp .env.example .env.local
   ```
   Fill in `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `GEMINI_API_KEY`.

4. **Run locally**:
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000), create a workspace on `/signup`, and test end-to-end.

---

## Future Scope

- Streaming SSE support and multi-provider routing (OpenAI + Anthropic upstream keys alongside Gemini)
- Slack / WhatsApp webhook alerts when PII is blocked or budget crosses 80%
- Automated prompt caching detection and per-workflow rate limits
- Exportable GST-friendly monthly FinOps PDF/CSV reports
