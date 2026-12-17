export type PiiMode = "block" | "mask" | "warn";

export type PiiType = "AADHAAR" | "PAN" | "PHONE_IN" | "EMAIL" | "CARD";

export type LogStatus = "success" | "blocked" | "error";

export type CurrencyCode = "INR" | "USD";

export interface Workspace {
  id: string;
  owner_id: string;
  name: string;
  api_key_hash: string | null;
  api_key_prefix: string | null;
  pii_mode: PiiMode;
  monthly_budget_usd: number;
  created_at: string;
}

export interface ModelPrice {
  id: string;
  workspace_id: string;
  provider: string;
  model_name: string;
  input_cost_per_1m: number;
  output_cost_per_1m: number;
  is_active: boolean;
  created_at: string;
}

export interface LlmLog {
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
  status: LogStatus;
  is_demo: boolean;
  created_at: string;
}

export interface PiiEvent {
  id: string;
  workspace_id: string;
  log_id: string | null;
  team: string;
  workflow: string;
  detected_types: PiiType[];
  action_taken: "blocked" | "masked" | "warned";
  match_count: number;
  is_demo: boolean;
  created_at: string;
}

export interface BreakdownRow {
  label: string;
  cost_usd: number;
  calls: number;
  tokens: number;
  share_pct: number;
}

export interface DailySpendPoint {
  date: string;
  cost_usd: number;
  calls: number;
  demo_cost_usd: number;
  live_cost_usd: number;
}

export interface AnalyticsSummary {
  total_spend_usd: number;
  month_spend_usd: number;
  monthly_budget_usd: number;
  budget_used_pct: number;
  budget_alert_triggered: boolean;
  total_calls: number;
  total_input_tokens: number;
  total_output_tokens: number;
  avg_latency_ms: number;
  pii_interventions_count: number;
  blocked_calls_count: number;
  has_demo_data: boolean;
  has_live_data: boolean;
  daily_spend: DailySpendPoint[];
  by_team: BreakdownRow[];
  by_workflow: BreakdownRow[];
  by_model: BreakdownRow[];
  top_expensive_calls: LlmLog[];
}

export interface OptimizationSuggestion {
  id: string;
  team: string;
  workflow: string;
  current_model: string;
  suggested_model: string;
  sample_calls: number;
  current_monthly_usd: number;
  projected_monthly_usd: number;
  estimated_monthly_savings_usd: number;
  reason: string;
}
