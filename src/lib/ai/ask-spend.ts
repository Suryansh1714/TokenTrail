import { computeAnalyticsSummary } from "../analytics";
import { formatMoney } from "../currency";
import { getUsdToInrRate } from "../env";
import { callGemini } from "../gemini";
import type { CurrencyCode, LlmLog, PiiEvent } from "../types";

export interface AskSpendResponse {
  answer: string;
  grounded_rows: number;
  window_days: number;
  model_used: string;
}

function buildCompactFacts(
  logs: LlmLog[],
  piiEvents: PiiEvent[],
  monthlyBudgetUsd: number,
  currency: CurrencyCode
) {
  const now = new Date();
  const sevenDaysAgo = new Date(now);
  sevenDaysAgo.setUTCDate(now.getUTCDate() - 7);
  const oneDayAgo = new Date(now);
  oneDayAgo.setUTCDate(now.getUTCDate() - 1);

  const summary30d = computeAnalyticsSummary(logs, piiEvents, monthlyBudgetUsd, 30);
  const logs7d = logs.filter((l) => new Date(l.created_at) >= sevenDaysAgo);
  const pii7d = piiEvents.filter((p) => new Date(p.created_at) >= sevenDaysAgo);
  const summary7d = computeAnalyticsSummary(logs7d, pii7d, monthlyBudgetUsd, 7);

  const logs24h = logs.filter((l) => new Date(l.created_at) >= oneDayAgo);
  const spend24hUsd = logs24h.reduce((s, l) => s + Number(l.cost_usd), 0);

  // Team + Workflow cross-tab (30d)
  const teamWorkflowMap = new Map<string, { team: string; workflow: string; cost_usd: number; calls: number }>();
  for (const l of logs) {
    const k = `${l.team}::${l.workflow}`;
    const prev = teamWorkflowMap.get(k) ?? {
      team: l.team,
      workflow: l.workflow,
      cost_usd: 0,
      calls: 0,
    };
    prev.cost_usd += Number(l.cost_usd);
    prev.calls += 1;
    teamWorkflowMap.set(k, prev);
  }

  // PII counts by type and action
  const piiByType: Record<string, number> = {};
  const piiByAction: Record<string, number> = {};
  for (const ev of piiEvents) {
    piiByAction[ev.action_taken] = (piiByAction[ev.action_taken] ?? 0) + 1;
    for (const t of ev.detected_types) {
      piiByType[t] = (piiByType[t] ?? 0) + 1;
    }
  }

  const fmt = (usd: number) => ({
    usd: Number(usd.toFixed(4)),
    inr: Number((usd * getUsdToInrRate()).toFixed(2)),
    display: formatMoney(usd, currency),
  });

  return {
    preferred_currency: currency,
    usd_to_inr_rate: getUsdToInrRate(),
    data_window: "last 30 days",
    includes_demo_rows: summary30d.has_demo_data,
    includes_live_rows: summary30d.has_live_data,
    budget: {
      monthly_budget: fmt(summary30d.monthly_budget_usd),
      current_month_spend: fmt(summary30d.month_spend_usd),
      budget_used_pct: summary30d.budget_used_pct,
      alert_80_pct_triggered: summary30d.budget_alert_triggered,
    },
    last_24h: {
      calls: logs24h.length,
      spend: fmt(spend24hUsd),
    },
    last_7_days: {
      total_calls: summary7d.total_calls,
      total_spend: fmt(summary7d.total_spend_usd),
      by_team: summary7d.by_team.map((r) => ({
        team: r.label,
        calls: r.calls,
        spend: fmt(r.cost_usd),
        share_pct: r.share_pct,
      })),
      by_workflow: summary7d.by_workflow.map((r) => ({
        workflow: r.label,
        calls: r.calls,
        spend: fmt(r.cost_usd),
        share_pct: r.share_pct,
      })),
      by_model: summary7d.by_model.map((r) => ({
        model: r.label,
        calls: r.calls,
        spend: fmt(r.cost_usd),
        share_pct: r.share_pct,
      })),
    },
    last_30_days: {
      total_calls: summary30d.total_calls,
      total_spend: fmt(summary30d.total_spend_usd),
      total_input_tokens: summary30d.total_input_tokens,
      total_output_tokens: summary30d.total_output_tokens,
      avg_latency_ms: summary30d.avg_latency_ms,
      by_team: summary30d.by_team.map((r) => ({
        team: r.label,
        calls: r.calls,
        tokens: r.tokens,
        spend: fmt(r.cost_usd),
        share_pct: r.share_pct,
      })),
      by_workflow: summary30d.by_workflow.map((r) => ({
        workflow: r.label,
        calls: r.calls,
        tokens: r.tokens,
        spend: fmt(r.cost_usd),
        share_pct: r.share_pct,
      })),
      by_model: summary30d.by_model.map((r) => ({
        model: r.label,
        calls: r.calls,
        tokens: r.tokens,
        spend: fmt(r.cost_usd),
        share_pct: r.share_pct,
      })),
      team_workflow_pairs: Array.from(teamWorkflowMap.values())
        .sort((a, b) => b.cost_usd - a.cost_usd)
        .slice(0, 12)
        .map((p) => ({
          team: p.team,
          workflow: p.workflow,
          calls: p.calls,
          spend: fmt(p.cost_usd),
        })),
      top_expensive_calls: summary30d.top_expensive_calls.slice(0, 5).map((c) => ({
        team: c.team,
        workflow: c.workflow,
        model: c.model,
        tokens: c.input_tokens + c.output_tokens,
        spend: fmt(Number(c.cost_usd)),
        date: c.created_at.slice(0, 10),
      })),
    },
    pii_guard: {
      total_interventions_30d: piiEvents.length,
      total_interventions_7d: pii7d.length,
      blocked_calls_30d: summary30d.blocked_calls_count,
      by_type: piiByType,
      by_action: piiByAction,
    },
  };
}

export async function answerSpendQuestion(params: {
  question: string;
  logs: LlmLog[];
  piiEvents: PiiEvent[];
  monthlyBudgetUsd: number;
  currency: CurrencyCode;
}): Promise<
  | { ok: true; data: AskSpendResponse }
  | { ok: false; code: "MISSING_GEMINI_KEY" | "GEMINI_API_ERROR"; error: string }
> {
  if (params.logs.length === 0 && params.piiEvents.length === 0) {
    return {
      ok: true,
      data: {
        answer:
          "Your workspace currently has 0 logged LLM calls and 0 PII events. Load demo data from the Overview page or send a prompt in Playground to ask questions backed by real numbers.",
        grounded_rows: 0,
        window_days: 30,
        model_used: "deterministic-empty-guard",
      },
    };
  }

  const facts = buildCompactFacts(
    params.logs,
    params.piiEvents,
    params.monthlyBudgetUsd,
    params.currency
  );

  const systemInstruction = `You are TokenTrail's FinOps Assistant for an Indian startup team.
You can understand and reply in English OR Hinglish (natural Roman-script Hindi + English) matching the user's question language.

STRICT GROUNDING RULES:
1. Answer ONLY using the numbers and facts inside GROUND_TRUTH_JSON.
2. NEVER invent, estimate, or extrapolate numbers not present in GROUND_TRUTH_JSON.
3. If the question asks for something outside the 30-day window or a metric not tracked in GROUND_TRUTH_JSON, clearly state: "The current database records do not contain enough data to answer that." (or the Hinglish equivalent if asked in Hinglish).
4. Format currency using the user's preferred_currency (${params.currency}) from the precomputed "display" fields (you can mention USD/INR alongside if helpful).
5. Keep answers concise, crisp, and actionable (3-6 sentences or bullet points max).`;

  const prompt = `GROUND_TRUTH_JSON:
${JSON.stringify(facts, null, 2)}

USER_QUESTION:
${params.question}`;

  const result = await callGemini({
    prompt,
    systemInstruction,
    temperature: 0.1,
  });

  if (!result.ok) {
    return {
      ok: false,
      code: result.code,
      error: result.error,
    };
  }

  return {
    ok: true,
    data: {
      answer: result.text,
      grounded_rows: params.logs.length + params.piiEvents.length,
      window_days: 30,
      model_used: result.model,
    },
  };
}
