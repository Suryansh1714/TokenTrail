import { calculateTokenCostUsd } from "./pricing";
import type { ModelPrice, PiiType } from "./types";

interface DemoTemplate {
  team: string;
  workflow: string;
  model: string;
  provider: string;
  prompt_preview: string;
  input_tokens: number;
  output_tokens: number;
  latency_ms: number;
  status?: "success" | "blocked";
  pii?: {
    types: PiiType[];
    action: "blocked" | "masked" | "warned";
    count: number;
  };
}

const DEMO_TEMPLATES: DemoTemplate[] = [
  {
    team: "Support",
    workflow: "ticket-triage",
    model: "gpt-4o",
    provider: "openai",
    prompt_preview: "Classify merchant payout delay ticket into billing, KYC, or UPI failure and reply in 2 lines.",
    input_tokens: 420,
    output_tokens: 110,
    latency_ms: 1180,
  },
  {
    team: "Support",
    workflow: "hindi-whatsapp-bot",
    model: "gemini-3.5-flash-lite",
    provider: "google",
    prompt_preview: "Reply politely in Hinglish explaining NEFT settlement takes up to 2 business hours.",
    input_tokens: 340,
    output_tokens: 140,
    latency_ms: 490,
  },
  {
    team: "KYC & Risk",
    workflow: "kyc-doc-extract",
    model: "claude-3-7-sonnet-latest",
    provider: "anthropic",
    prompt_preview: "Extract name and address from KYC text for applicant [AADHAAR_REDACTED] and PAN [PAN_REDACTED].",
    input_tokens: 1850,
    output_tokens: 420,
    latency_ms: 1940,
    pii: { types: ["AADHAAR", "PAN"], action: "masked", count: 2 },
  },
  {
    team: "KYC & Risk",
    workflow: "kyc-doc-extract",
    model: "claude-3-7-sonnet-latest",
    provider: "anthropic",
    prompt_preview: "Verify merchant onboarding payload containing Aadhaar [AADHAAR_REDACTED] and mobile [PHONE_REDACTED].",
    input_tokens: 1450,
    output_tokens: 0,
    latency_ms: 0,
    status: "blocked",
    pii: { types: ["AADHAAR", "PHONE_IN"], action: "blocked", count: 2 },
  },
  {
    team: "Engineering",
    workflow: "sql-copilot",
    model: "gemini-2.5-pro",
    provider: "google",
    prompt_preview: "Write a Postgres query to reconcile failed IMPS payouts grouped by partner bank over 7 days.",
    input_tokens: 2400,
    output_tokens: 680,
    latency_ms: 2350,
  },
  {
    team: "Engineering",
    workflow: "pr-summary",
    model: "gpt-4o",
    provider: "openai",
    prompt_preview: "Summarize diff for webhook retry worker and list potential race conditions.",
    input_tokens: 1900,
    output_tokens: 360,
    latency_ms: 1460,
  },
  {
    team: "Growth",
    workflow: "campaign-copy",
    model: "claude-3-7-sonnet-latest",
    provider: "anthropic",
    prompt_preview: "Write 3 short push notifications for Diwali zero-fee UPI merchant settlement offer.",
    input_tokens: 310,
    output_tokens: 150,
    latency_ms: 1210,
  },
  {
    team: "Support",
    workflow: "refund-escalation",
    model: "gpt-4o",
    provider: "openai",
    prompt_preview: "Customer [EMAIL_REDACTED] reported card [CARD_REDACTED] double debit. Draft escalation note.",
    input_tokens: 580,
    output_tokens: 190,
    latency_ms: 1320,
    pii: { types: ["EMAIL", "CARD"], action: "masked", count: 2 },
  },
  {
    team: "Growth",
    workflow: "lead-scoring",
    model: "gpt-4o-mini",
    provider: "openai",
    prompt_preview: "Score B2B merchant signup from Surat textile hub based on monthly GMV tier.",
    input_tokens: 280,
    output_tokens: 85,
    latency_ms: 410,
  },
  {
    team: "KYC & Risk",
    workflow: "fraud-review",
    model: "gemini-2.5-pro",
    provider: "google",
    prompt_preview: "Analyze velocity anomaly for merchant [EMAIL_REDACTED] and phone [PHONE_REDACTED].",
    input_tokens: 3100,
    output_tokens: 790,
    latency_ms: 2620,
    pii: { types: ["EMAIL", "PHONE_IN"], action: "warned", count: 2 },
  },
];

/**
 * Generates ~70 realistic demo logs across the last 14 days (heavier in the
 * current month) scaled so total spend lands around 84-90% of a $100 budget,
 * ensuring the 80% budget alert, breakdowns, and cost optimizer all have real data.
 */
export function buildDemoDataset(
  workspaceId: string,
  modelPrices: ModelPrice[],
  monthlyBudgetUsd: number
) {
  const now = new Date();
  const logs: Array<{
    id: string;
    workspace_id: string;
    team: string;
    workflow: string;
    provider: string;
    model: string;
    prompt_preview: string;
    input_tokens: number;
    output_tokens: number;
    latency_ms: number;
    cost_usd: number;
    status: "success" | "blocked";
    is_demo: boolean;
    created_at: string;
  }> = [];

  const piiEvents: Array<{
    workspace_id: string;
    log_id: string;
    team: string;
    workflow: string;
    detected_types: PiiType[];
    action_taken: "blocked" | "masked" | "warned";
    match_count: number;
    is_demo: boolean;
    created_at: string;
  }> = [];

  // Repeat templates across days with deterministic variation (no Math.random SSR issues)
  const multiplier = Math.max(1, Math.round(monthlyBudgetUsd / 100));

  for (let dayOffset = 13; dayOffset >= 0; dayOffset--) {
    const callsToday = dayOffset < 3 ? 7 : 4;
    for (let slot = 0; slot < callsToday; slot++) {
      const tpl = DEMO_TEMPLATES[(dayOffset * 3 + slot) % DEMO_TEMPLATES.length];
      const timestamp = new Date(now);
      timestamp.setUTCDate(now.getUTCDate() - dayOffset);
      // Keep demo timestamps inside current UTC month if dayOffset <= today's day-of-month - 1,
      // otherwise still within last 14 days
      timestamp.setUTCHours(9 + ((slot * 2) % 12), (slot * 17 + dayOffset * 7) % 60, 0, 0);

      const scale = ((dayOffset + slot) % 3 === 0 ? 18 : 12) * multiplier;
      const inputTokens = tpl.input_tokens * (tpl.status === "blocked" ? 1 : scale);
      const outputTokens = tpl.output_tokens * (tpl.status === "blocked" ? 0 : scale);

      const costUsd =
        tpl.status === "blocked"
          ? 0
          : calculateTokenCostUsd(tpl.model, inputTokens, outputTokens, modelPrices)
              .costUsd;

      const logId = crypto.randomUUID();
      const createdAt = timestamp.toISOString();

      logs.push({
        id: logId,
        workspace_id: workspaceId,
        team: tpl.team,
        workflow: tpl.workflow,
        provider: tpl.provider,
        model: tpl.model,
        prompt_preview: tpl.prompt_preview,
        input_tokens: inputTokens,
        output_tokens: outputTokens,
        latency_ms: tpl.latency_ms,
        cost_usd: costUsd,
        status: tpl.status ?? "success",
        is_demo: true,
        created_at: createdAt,
      });

      if (tpl.pii) {
        piiEvents.push({
          workspace_id: workspaceId,
          log_id: logId,
          team: tpl.team,
          workflow: tpl.workflow,
          detected_types: tpl.pii.types,
          action_taken: tpl.pii.action,
          match_count: tpl.pii.count,
          is_demo: true,
          created_at: createdAt,
        });
      }
    }
  }

  // Scale token counts proportionally so current-month demo spend lands near ~86%
  // of the workspace's monthly budget, showcasing the 80% budget alert cleanly.
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const rawMonthSpend = logs
    .filter((l) => new Date(l.created_at) >= monthStart)
    .reduce((sum, l) => sum + l.cost_usd, 0);

  const targetMonthSpend = (monthlyBudgetUsd > 0 ? monthlyBudgetUsd : 100) * 0.86;
  const calibrationFactor = rawMonthSpend > 0 ? targetMonthSpend / rawMonthSpend : 1;

  if (calibrationFactor > 1.05) {
    for (const log of logs) {
      if (log.status === "blocked") continue;
      log.input_tokens = Math.round(log.input_tokens * calibrationFactor);
      log.output_tokens = Math.round(log.output_tokens * calibrationFactor);
      log.cost_usd = calculateTokenCostUsd(
        log.model,
        log.input_tokens,
        log.output_tokens,
        modelPrices
      ).costUsd;
    }
  }

  return { logs, piiEvents };
}
