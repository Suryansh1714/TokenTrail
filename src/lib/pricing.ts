import type { ModelPrice } from "./types";

export const DEFAULT_MODEL_PRICES: Array<
  Pick<ModelPrice, "provider" | "model_name" | "input_cost_per_1m" | "output_cost_per_1m">
> = [
  { provider: "google", model_name: "gemini-3.5-flash-lite", input_cost_per_1m: 0.1, output_cost_per_1m: 0.4 },
  { provider: "google", model_name: "gemini-3.5-flash", input_cost_per_1m: 0.25, output_cost_per_1m: 1.5 },
  { provider: "google", model_name: "gemini-2.5-flash", input_cost_per_1m: 0.15, output_cost_per_1m: 0.6 },
  { provider: "google", model_name: "gemini-2.5-pro", input_cost_per_1m: 1.25, output_cost_per_1m: 10.0 },
  { provider: "openai", model_name: "gpt-4o-mini", input_cost_per_1m: 0.15, output_cost_per_1m: 0.6 },
  { provider: "openai", model_name: "gpt-4o", input_cost_per_1m: 2.5, output_cost_per_1m: 10.0 },
  { provider: "anthropic", model_name: "claude-3-5-haiku-latest", input_cost_per_1m: 0.8, output_cost_per_1m: 4.0 },
  { provider: "anthropic", model_name: "claude-3-7-sonnet-latest", input_cost_per_1m: 3.0, output_cost_per_1m: 15.0 },
];

export function calculateTokenCostUsd(
  modelName: string,
  inputTokens: number,
  outputTokens: number,
  workspacePrices: ModelPrice[]
): { costUsd: number; provider: string; priceFound: boolean } {
  const normalized = modelName.trim().toLowerCase();

  const workspaceMatch = workspacePrices.find(
    (p) => p.is_active && p.model_name.toLowerCase() === normalized
  );
  if (workspaceMatch) {
    const cost =
      (inputTokens / 1_000_000) * Number(workspaceMatch.input_cost_per_1m) +
      (outputTokens / 1_000_000) * Number(workspaceMatch.output_cost_per_1m);
    return {
      costUsd: Number(cost.toFixed(6)),
      provider: workspaceMatch.provider,
      priceFound: true,
    };
  }

  const fallbackMatch = DEFAULT_MODEL_PRICES.find(
    (p) => p.model_name.toLowerCase() === normalized
  );
  if (fallbackMatch) {
    const cost =
      (inputTokens / 1_000_000) * fallbackMatch.input_cost_per_1m +
      (outputTokens / 1_000_000) * fallbackMatch.output_cost_per_1m;
    return {
      costUsd: Number(cost.toFixed(6)),
      provider: fallbackMatch.provider,
      priceFound: true,
    };
  }

  return { costUsd: 0, provider: "custom", priceFound: false };
}
