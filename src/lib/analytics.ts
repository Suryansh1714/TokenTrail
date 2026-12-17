import type {
  AnalyticsSummary,
  BreakdownRow,
  DailySpendPoint,
  LlmLog,
  PiiEvent,
} from "./types";

function buildBreakdown(
  logs: LlmLog[],
  keyFn: (log: LlmLog) => string,
  totalSpend: number
): BreakdownRow[] {
  const map = new Map<string, { cost: number; calls: number; tokens: number }>();

  for (const log of logs) {
    const key = keyFn(log) || "unknown";
    const prev = map.get(key) ?? { cost: 0, calls: 0, tokens: 0 };
    prev.cost += Number(log.cost_usd);
    prev.calls += 1;
    prev.tokens += log.input_tokens + log.output_tokens;
    map.set(key, prev);
  }

  return Array.from(map.entries())
    .map(([label, stats]) => ({
      label,
      cost_usd: Number(stats.cost.toFixed(6)),
      calls: stats.calls,
      tokens: stats.tokens,
      share_pct:
        totalSpend > 0 ? Number(((stats.cost / totalSpend) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.cost_usd - a.cost_usd);
}

export function computeAnalyticsSummary(
  logs: LlmLog[],
  piiEvents: PiiEvent[],
  monthlyBudgetUsd: number,
  daysWindow = 14
): AnalyticsSummary {
  const totalSpend = logs.reduce((sum, l) => sum + Number(l.cost_usd), 0);

  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const monthSpend = logs
    .filter((l) => new Date(l.created_at) >= monthStart)
    .reduce((sum, l) => sum + Number(l.cost_usd), 0);

  const safeBudget = monthlyBudgetUsd > 0 ? monthlyBudgetUsd : 100;
  const budgetUsedPct = Number(((monthSpend / safeBudget) * 100).toFixed(1));

  const totalInputTokens = logs.reduce((sum, l) => sum + l.input_tokens, 0);
  const totalOutputTokens = logs.reduce((sum, l) => sum + l.output_tokens, 0);
  const successLogs = logs.filter((l) => l.status === "success");
  const avgLatencyMs =
    successLogs.length > 0
      ? Math.round(
          successLogs.reduce((sum, l) => sum + l.latency_ms, 0) / successLogs.length
        )
      : 0;

  // Build continuous daily timeline
  const dayBuckets = new Map<string, DailySpendPoint>();
  for (let i = daysWindow - 1; i >= 0; i--) {
    const d = new Date(now);
    d.setUTCDate(now.getUTCDate() - i);
    const isoDate = d.toISOString().slice(0, 10);
    dayBuckets.set(isoDate, {
      date: isoDate,
      cost_usd: 0,
      calls: 0,
      demo_cost_usd: 0,
      live_cost_usd: 0,
    });
  }

  for (const log of logs) {
    const isoDate = log.created_at.slice(0, 10);
    const bucket = dayBuckets.get(isoDate);
    if (bucket) {
      const cost = Number(log.cost_usd);
      bucket.cost_usd = Number((bucket.cost_usd + cost).toFixed(6));
      bucket.calls += 1;
      if (log.is_demo) {
        bucket.demo_cost_usd = Number((bucket.demo_cost_usd + cost).toFixed(6));
      } else {
        bucket.live_cost_usd = Number((bucket.live_cost_usd + cost).toFixed(6));
      }
    }
  }

  const topExpensiveCalls = [...logs]
    .sort((a, b) => Number(b.cost_usd) - Number(a.cost_usd))
    .slice(0, 8);

  return {
    total_spend_usd: Number(totalSpend.toFixed(6)),
    month_spend_usd: Number(monthSpend.toFixed(6)),
    monthly_budget_usd: safeBudget,
    budget_used_pct: budgetUsedPct,
    budget_alert_triggered: budgetUsedPct >= 80,
    total_calls: logs.length,
    total_input_tokens: totalInputTokens,
    total_output_tokens: totalOutputTokens,
    avg_latency_ms: avgLatencyMs,
    pii_interventions_count: piiEvents.length,
    blocked_calls_count: logs.filter((l) => l.status === "blocked").length,
    has_demo_data: logs.some((l) => l.is_demo) || piiEvents.some((p) => p.is_demo),
    has_live_data: logs.some((l) => !l.is_demo) || piiEvents.some((p) => !p.is_demo),
    daily_spend: Array.from(dayBuckets.values()),
    by_team: buildBreakdown(logs, (l) => l.team, totalSpend),
    by_workflow: buildBreakdown(logs, (l) => l.workflow, totalSpend),
    by_model: buildBreakdown(logs, (l) => l.model, totalSpend),
    top_expensive_calls: topExpensiveCalls,
  };
}
