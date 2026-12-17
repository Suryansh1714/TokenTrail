import { callGemini } from "../gemini";
import { calculateTokenCostUsd } from "../pricing";
import type { LlmLog, ModelPrice, OptimizationSuggestion } from "../types";

interface CandidateGroup {
  id: string;
  team: string;
  workflow: string;
  current_model: string;
  suggested_model: string;
  sample_calls: number;
  current_monthly_usd: number;
  projected_monthly_usd: number;
  estimated_monthly_savings_usd: number;
  avg_input_tokens: number;
  avg_output_tokens: number;
  sample_prompt: string;
  fallback_reason: string;
}

const DOWNGRADE_TARGETS: Record<string, string[]> = {
  "gpt-4o": ["gpt-4o-mini", "gemini-3.5-flash-lite"],
  "claude-3-7-sonnet-latest": ["claude-3-5-haiku-latest", "gemini-3.5-flash-lite"],
  "gemini-2.5-pro": ["gemini-3.5-flash-lite"],
  "gemini-3.5-flash": ["gemini-3.5-flash-lite"],
};

function findBestCheaperModel(
  currentModel: string,
  sampleInputTokens: number,
  sampleOutputTokens: number,
  modelPrices: ModelPrice[]
): string | null {
  const normalized = currentModel.toLowerCase();
  const preferredTargets = DOWNGRADE_TARGETS[normalized];

  if (preferredTargets && preferredTargets.length > 0) {
    return preferredTargets[0];
  }

  // Generic fallback: check workspace's cheapest active model
  const currentCost = calculateTokenCostUsd(
    currentModel,
    sampleInputTokens,
    sampleOutputTokens,
    modelPrices
  ).costUsd;

  const candidates = modelPrices
    .filter((p) => p.is_active && p.model_name.toLowerCase() !== normalized)
    .map((p) => ({
      name: p.model_name,
      cost: calculateTokenCostUsd(
        p.model_name,
        sampleInputTokens,
        sampleOutputTokens,
        modelPrices
      ).costUsd,
    }))
    .filter((c) => c.cost > 0 && c.cost < currentCost * 0.65)
    .sort((a, b) => a.cost - b.cost);

  return candidates[0]?.name ?? null;
}

export function buildOptimizationCandidates(
  logs: LlmLog[],
  modelPrices: ModelPrice[]
): CandidateGroup[] {
  const successLogs = logs.filter((l) => l.status === "success");
  if (successLogs.length === 0) return [];

  // Determine actual observed day span (minimum 1 day, max 30 days)
  const timestamps = successLogs.map((l) => new Date(l.created_at).getTime());
  const minTs = Math.min(...timestamps);
  const maxTs = Math.max(...timestamps);
  const observedDays = Math.max(1, Math.min(30, (maxTs - minTs) / 86_400_000 + 1));
  const monthlyScale = 30 / observedDays;

  const groups = new Map<string, LlmLog[]>();
  for (const log of successLogs) {
    const key = `${log.team}::${log.workflow}::${log.model}`;
    const list = groups.get(key) ?? [];
    list.push(log);
    groups.set(key, list);
  }

  const candidates: CandidateGroup[] = [];

  for (const [key, groupLogs] of groups.entries()) {
    const totalInput = groupLogs.reduce((s, l) => s + l.input_tokens, 0);
    const totalOutput = groupLogs.reduce((s, l) => s + l.output_tokens, 0);
    const currentSpend = groupLogs.reduce((s, l) => s + Number(l.cost_usd), 0);

    const avgInput = Math.round(totalInput / groupLogs.length);
    const avgOutput = Math.round(totalOutput / groupLogs.length);
    const sampleModel = groupLogs[0].model;

    const cheaperModel = findBestCheaperModel(
      sampleModel,
      Math.max(100, avgInput),
      Math.max(50, avgOutput),
      modelPrices
    );

    if (!cheaperModel) continue;

    const projectedWindowSpend = calculateTokenCostUsd(
      cheaperModel,
      totalInput,
      totalOutput,
      modelPrices
    ).costUsd;

    const currentMonthlyUsd = Number((currentSpend * monthlyScale).toFixed(2));
    const projectedMonthlyUsd = Number((projectedWindowSpend * monthlyScale).toFixed(2));
    const savingsUsd = Number((currentMonthlyUsd - projectedMonthlyUsd).toFixed(2));

    // Only suggest meaningful savings (> $0.50/month and > 25% cheaper)
    if (savingsUsd < 0.5 || projectedMonthlyUsd >= currentMonthlyUsd * 0.75) {
      continue;
    }

    candidates.push({
      id: key,
      team: groupLogs[0].team,
      workflow: groupLogs[0].workflow,
      current_model: sampleModel,
      suggested_model: cheaperModel,
      sample_calls: groupLogs.length,
      current_monthly_usd: currentMonthlyUsd,
      projected_monthly_usd: projectedMonthlyUsd,
      estimated_monthly_savings_usd: savingsUsd,
      avg_input_tokens: avgInput,
      avg_output_tokens: avgOutput,
      sample_prompt: groupLogs[0].prompt_preview.slice(0, 140),
      fallback_reason: `Average ${avgOutput.toLocaleString()} output tokens per call suggests ${cheaperModel} can handle this workflow at lower cost.`,
    });
  }

  return candidates
    .sort((a, b) => b.estimated_monthly_savings_usd - a.estimated_monthly_savings_usd)
    .slice(0, 5);
}

export async function generateOptimizationSuggestions(params: {
  logs: LlmLog[];
  modelPrices: ModelPrice[];
}): Promise<
  | {
      ok: true;
      suggestions: OptimizationSuggestion[];
      total_monthly_savings_usd: number;
      model_used: string;
    }
  | {
      ok: false;
      code: "MISSING_GEMINI_KEY" | "GEMINI_API_ERROR";
      error: string;
    }
> {
  const candidates = buildOptimizationCandidates(params.logs, params.modelPrices);

  if (candidates.length === 0) {
    return {
      ok: true,
      suggestions: [],
      total_monthly_savings_usd: 0,
      model_used: "none",
    };
  }

  const prompt = `You are an LLM cost optimization engineer. For each workflow group below, write ONE crisp, specific one-line reason (max 22 words) explaining why switching from current_model to suggested_model makes sense given the prompt style and token sizes.

Return JSON array ONLY with objects: [{"id": "<exact id>", "reason": "<one line reason>"}].

CANDIDATES:
${JSON.stringify(
  candidates.map((c) => ({
    id: c.id,
    team: c.team,
    workflow: c.workflow,
    current_model: c.current_model,
    suggested_model: c.suggested_model,
    avg_input_tokens: c.avg_input_tokens,
    avg_output_tokens: c.avg_output_tokens,
    sample_prompt: c.sample_prompt,
  })),
  null,
  2
)}`;

  const geminiResult = await callGemini({
    prompt,
    temperature: 0.2,
    responseMimeType: "application/json",
  });

  if (!geminiResult.ok) {
    return {
      ok: false,
      code: geminiResult.code,
      error: geminiResult.error,
    };
  }

  const reasonMap = new Map<string, string>();
  try {
    const parsed = JSON.parse(geminiResult.text) as Array<{ id?: string; reason?: string }>;
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (item.id && item.reason) {
          reasonMap.set(item.id, item.reason.trim());
        }
      }
    }
  } catch {
    // Keep deterministic fallback reasons if JSON parsing fails
  }

  const suggestions: OptimizationSuggestion[] = candidates.map((c) => ({
    id: c.id,
    team: c.team,
    workflow: c.workflow,
    current_model: c.current_model,
    suggested_model: c.suggested_model,
    sample_calls: c.sample_calls,
    current_monthly_usd: c.current_monthly_usd,
    projected_monthly_usd: c.projected_monthly_usd,
    estimated_monthly_savings_usd: c.estimated_monthly_savings_usd,
    reason: reasonMap.get(c.id) ?? c.fallback_reason,
  }));

  const totalSavings = Number(
    suggestions
      .reduce((sum, s) => sum + s.estimated_monthly_savings_usd, 0)
      .toFixed(2)
  );

  return {
    ok: true,
    suggestions,
    total_monthly_savings_usd: totalSavings,
    model_used: geminiResult.model,
  };
}
