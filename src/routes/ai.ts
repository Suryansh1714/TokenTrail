import { Router } from "express";
import { answerSpendQuestion } from "../lib/ai/ask-spend";
import { generateOptimizationSuggestions } from "../lib/ai/optimizer";
import type { LlmLog, PiiEvent } from "../lib/types";
import { askSpendSchema } from "../lib/validators";
import { requireSession, type AuthenticatedRequest } from "../middleware/auth";

export const aiRouter = Router();

aiRouter.use(requireSession);

aiRouter.post("/ask", async (req: AuthenticatedRequest, res) => {
  const parsed = askSpendSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: "Validation failed",
      details: parsed.error.flatten(),
    });
    return;
  }

  const supabase = req.supabase!;
  const ctx = req.workspaceCtx!;

  const since = new Date();
  since.setUTCDate(since.getUTCDate() - 30);

  const [{ data: logs, error: logsErr }, { data: piiEvents, error: piiErr }] =
    await Promise.all([
      supabase
        .from("llm_logs")
        .select("*")
        .eq("workspace_id", ctx.workspace.id)
        .gte("created_at", since.toISOString())
        .order("created_at", { ascending: false })
        .limit(2000),
      supabase
        .from("pii_events")
        .select("*")
        .eq("workspace_id", ctx.workspace.id)
        .gte("created_at", since.toISOString())
        .order("created_at", { ascending: false })
        .limit(1000),
    ]);

  if (logsErr || piiErr) {
    res.status(500).json({
      error: logsErr?.message ?? piiErr?.message ?? "Failed to query logs",
    });
    return;
  }

  const result = await answerSpendQuestion({
    question: parsed.data.question,
    logs: (logs ?? []) as LlmLog[],
    piiEvents: (piiEvents ?? []) as PiiEvent[],
    monthlyBudgetUsd: Number(ctx.workspace.monthly_budget_usd),
    currency: parsed.data.currency,
  });

  if (!result.ok) {
    res.status(result.code === "MISSING_GEMINI_KEY" ? 503 : 502).json({
      error: result.error,
      code: result.code,
    });
    return;
  }

  res.json(result.data);
});

aiRouter.post("/optimize", async (req: AuthenticatedRequest, res) => {
  const supabase = req.supabase!;
  const ctx = req.workspaceCtx!;

  const since = new Date();
  since.setUTCDate(since.getUTCDate() - 30);

  const { data: logs, error } = await supabase
    .from("llm_logs")
    .select("*")
    .eq("workspace_id", ctx.workspace.id)
    .gte("created_at", since.toISOString())
    .order("created_at", { ascending: false })
    .limit(2000);

  if (error) {
    res.status(500).json({ error: error.message });
    return;
  }

  const result = await generateOptimizationSuggestions({
    logs: (logs ?? []) as LlmLog[],
    modelPrices: ctx.modelPrices,
  });

  if (!result.ok) {
    res.status(result.code === "MISSING_GEMINI_KEY" ? 503 : 502).json({
      error: result.error,
      code: result.code,
    });
    return;
  }

  res.json({
    suggestions: result.suggestions,
    total_monthly_savings_usd: result.total_monthly_savings_usd,
    model_used: result.model_used,
  });
});
