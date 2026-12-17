# TokenTrail — 7-Minute Demo & Viva Walkthrough Script

**Target Duration:** ~7 minutes  
**Pre-flight Checklist (before hitting Record):**
- App running cleanly (`npm run dev` or live Vercel URL)
- Freshly signed-in workspace (empty state or ready to click **Load demo data**)
- Have **Settings** open or ready to show `pii_mode`, and **Playground** ready with the Aadhaar sample prompt

---

## 0:00 – 1:00 | The Problem & Market Context (Crystil Research)

> "Every startup today ships AI features—customer support bots, KYC extractors, internal SQL copilots. At the end of the month, the founder gets one big OpenAI or Gemini bill. You don't know whether **Support** or **Growth** caused the spike, and worse, employees or users regularly paste Aadhaar numbers, PAN cards, or phone numbers straight into prompts.
>
> In December 2026, a startup called **Crystil** raised a **$6M seed round** tackling this LLM cost-visibility problem for large enterprises. While researching them, I realized small Indian teams and startups don't need a heavy enterprise suite—they need something lightweight, affordable, built around **Indian PII compliance** (Aadhaar, PAN, `+91` phones), and usable in 5 minutes. That's **TokenTrail**."

---

## 1:00 – 1:45 | Why This Matters

> "This matters for two concrete reasons:
> 1. **Unit economics**: A single misconfigured workflow calling a frontier model (`gpt-4o` or `claude-3-7-sonnet`) for short ticket classification can burn 15–20x more than necessary.
> 2. **Data privacy (DPDP & customer trust)**: Once an Aadhaar or card number leaves in an API call to a third-party provider, you can't unsend it. TokenTrail sits right in front of the call."

---

## 1:45 – 2:30 | Core Architecture & Feature Overview

> "TokenTrail works as a single gateway endpoint—`POST /api/v1/chat`—plus a configurable model price table and Supabase Postgres with Row-Level Security so every workspace is strictly isolated.
>
> Let's walk through it live."

---

## 2:30 – 5:15 | Live Demo

### Step A — Populating the Dashboard (2:30 – 3:15)
1. Start on the **Overview** page (`/`). Show the clean empty state.
2. Click **Load demo data** (point out the clear **"Includes labelled demo data"** amber badge so nothing is disguised as fake live traffic).
3. Walk through:
   - The **80% Budget Alert banner** triggered automatically at the top.
   - **KPI cards**: Month-to-date spend in `₹ INR` (toggle to `$ USD` in the top bar to show dual currency), total calls, token split, and PII interventions.
   - **Spend Over Time** bar chart (hover a bar to show live vs demo breakdown).
   - **Team, Workflow, and Model breakdowns** + **Most Expensive Calls** table.

### Step B — Live PII Guard & Gateway Call (3:15 – 4:15)
1. Navigate to **Playground & SDK** (`/playground`).
2. Select **"Aadhaar + Mobile Leak"**, set PII Policy override to **Block**, and click **Send via TokenTrail Gateway**.
   - Show the **HTTP 422** response: blocked *before* reaching Gemini, detecting `AADHAAR` and `PHONE_IN`.
3. Switch PII Policy override to **Mask** and send again (or use **Clean Support Prompt** to show a real Gemini response + calculated `cost_usd`, tokens, and latency).
4. Briefly open **Logs & PII Audit** (`/logs`) to show the redacted `prompt_preview` (`[AADHAAR_REDACTED]`) and the logged `pii_events` audit entry—proving raw sensitive numbers are never stored.

### Step C — The Two AI Features (4:15 – 5:15)
1. Navigate to **AI Insights** (`/insights`).
2. In **Ask your spend**, ask in English: *"Which workflow cost us the most last week?"* and then in Hinglish: *"Kaunsi team sabse zyada spend kar rahi hai?"*
   - Point out the **"Grounded in N DB rows"** badge and explain that numbers come strictly from Postgres aggregates, never LLM guessing.
3. Click **Analyze recent calls** in **Cost Optimizer**:
   - Show the estimated monthly savings in `₹`/`$`, the suggested model downgrades (e.g. `gpt-4o` -> `gpt-4o-mini`), and the one-line engineering reason.

---

## 5:15 – 6:15 | Tech Stack & How the AI Works (Viva Deep-Dive)

> "Under the hood:
> - **Backend & API**: Pure Node.js + Express + TypeScript, Zod validation on every route, serving a lightweight fintech HTML/CSS/JS UI from `public/`.
> - **Auth & Isolation**: Supabase Auth (HttpOnly session cookies passing the user's JWT) + Postgres **Row-Level Security** policies tied to `auth.uid()`. External SDK calls authenticate with a SHA-256 hashed `tt_live_...` Bearer key.
> - **PII Guard**: Pure TypeScript scanner (`lib/pii-guard.ts`) running in priority order—Luhn-verified cards first, then Aadhaar, PAN, Indian phone numbers, and emails—so 16-digit cards don't collide with 12-digit Aadhaar matches.
> - **Grounded AI**: We aggregate real rows in TypeScript/Postgres first, freeze them into a `GROUND_TRUTH_JSON` snapshot, and prompt Gemini at `temperature: 0.1` so it can never hallucinate spend numbers."

---

## 6:15 – 7:00 | Future Scope & Wrap-up

> "For future scope, I'd add:
> - Streaming SSE responses and direct multi-provider routing keys
> - Slack/WhatsApp alerts on 80% budget breach or Aadhaar leaks
> - Semantic prompt caching recommendations
>
> That's **TokenTrail**—live, open-source-inspired, and built to give Indian startups real visibility and control over their LLM bills. Thanks!"
