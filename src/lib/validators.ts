import { z } from "zod";

export const signupSchema = z.object({
  workspace_name: z.string().trim().min(2, "Workspace name is required").max(80),
  email: z.string().trim().email("Valid work email is required"),
  password: z.string().min(6, "Password must be at least 6 characters").max(128),
});

export const loginSchema = z.object({
  email: z.string().trim().email("Valid email is required"),
  password: z.string().min(1, "Password is required").max(128),
});

export const gatewayChatSchema = z.object({
  team: z.string().trim().min(1, "team is required").max(60),
  workflow: z.string().trim().min(1, "workflow is required").max(80),
  model: z.string().trim().min(1, "model is required").max(80).default("gemini-3.5-flash-lite"),
  provider: z.string().trim().min(1).max(40).optional(),
  prompt: z.string().trim().min(1, "prompt is required").max(32000),
  system_instruction: z.string().trim().max(4000).optional(),
  log_only: z.boolean().optional().default(false),
  input_tokens: z.number().int().min(0).max(2_000_000).optional(),
  output_tokens: z.number().int().min(0).max(2_000_000).optional(),
  latency_ms: z.number().int().min(0).max(600_000).optional(),
  override_pii_mode: z.enum(["block", "mask", "warn"]).optional(),
});

export const updateWorkspaceSettingsSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  pii_mode: z.enum(["block", "mask", "warn"]).optional(),
  monthly_budget_usd: z.number().positive().max(1_000_000).optional(),
  rotate_api_key: z.boolean().optional(),
});

export const upsertModelPriceSchema = z.object({
  provider: z.string().trim().min(1).max(40),
  model_name: z.string().trim().min(1).max(80),
  input_cost_per_1m: z.number().min(0).max(10000),
  output_cost_per_1m: z.number().min(0).max(10000),
});

export const deleteModelPriceSchema = z.object({
  id: z.string().uuid(),
});

export const askSpendSchema = z.object({
  question: z.string().trim().min(2, "Please enter a question").max(600),
  currency: z.enum(["INR", "USD"]).optional().default("INR"),
});

export const demoActionSchema = z.object({
  action: z.enum(["load", "clear"]),
});
