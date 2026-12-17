import { Router } from "express";
import { computeAnalyticsSummary } from "../lib/analytics";
import { generateWorkspaceApiKey } from "../lib/api-keys";
import { buildDemoDataset } from "../lib/demo-data";
import {
  isGeminiConfigured,
  isServiceRoleConfigured,
  isSupabaseConfigured,
} from "../lib/env";
import type { LlmLog, PiiEvent } from "../lib/types";
import {
  deleteModelPriceSchema,
  demoActionSchema,
  updateWorkspaceSettingsSchema,
  upsertModelPriceSchema,
} from "../lib/validators";
import { requireSession, type AuthenticatedRequest } from "../middleware/auth";

export const dashboardRouter = Router();

dashboardRouter.use(requireSession);

// GET /api/analytics
dashboardRouter.get("/analytics", async (req: AuthenticatedRequest, res) => {
  const supabase = req.supabase!;
  const ctx = req.workspaceCtx!;

  const days = Math.min(90, Math.max(7, Number(req.query.days ?? "14") || 14));
  const scope = String(req.query.scope ?? "all");

  const since = new Date();
  since.setUTCDate(since.getUTCDate() - days);

  let logsQuery = supabase
    .from("llm_logs")
    .select("*")
    .eq("workspace_id", ctx.workspace.id)
    .gte("created_at", since.toISOString())
    .order("created_at", { ascending: false })
    .limit(2000);

  let piiQuery = supabase
    .from("pii_events")
    .select("*")
    .eq("workspace_id", ctx.workspace.id)
    .gte("created_at", since.toISOString())
    .order("created_at", { ascending: false })
    .limit(1000);

  if (scope === "live") {
    logsQuery = logsQuery.eq("is_demo", false);
    piiQuery = piiQuery.eq("is_demo", false);
  } else if (scope === "demo") {
    logsQuery = logsQuery.eq("is_demo", true);
    piiQuery = piiQuery.eq("is_demo", true);
  }

  const [{ data: logs, error: logsErr }, { data: piiEvents, error: piiErr }] =
    await Promise.all([logsQuery, piiQuery]);

  if (logsErr || piiErr) {
    res.status(500).json({
      error: logsErr?.message ?? piiErr?.message ?? "Query failed",
    });
    return;
  }

  const summary = computeAnalyticsSummary(
    (logs ?? []) as LlmLog[],
    (piiEvents ?? []) as PiiEvent[],
    Number(ctx.workspace.monthly_budget_usd),
    days
  );

  res.json({
    workspace_name: ctx.workspace.name,
    pii_mode: ctx.workspace.pii_mode,
    has_api_key: Boolean(ctx.workspace.api_key_hash),
    summary,
  });
});

// GET /api/logs
dashboardRouter.get("/logs", async (req: AuthenticatedRequest, res) => {
  const supabase = req.supabase!;
  const ctx = req.workspaceCtx!;

  const team = typeof req.query.team === "string" ? req.query.team.trim() : "";
  const status = typeof req.query.status === "string" ? req.query.status.trim() : "";
  const limit = Math.min(200, Math.max(10, Number(req.query.limit ?? "100") || 100));

  let logsQuery = supabase
    .from("llm_logs")
    .select("*")
    .eq("workspace_id", ctx.workspace.id)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (team && team !== "all") {
    logsQuery = logsQuery.eq("team", team);
  }
  if (status && status !== "all") {
    logsQuery = logsQuery.eq("status", status);
  }

  const piiQuery = supabase
    .from("pii_events")
    .select("*")
    .eq("workspace_id", ctx.workspace.id)
    .order("created_at", { ascending: false })
    .limit(limit);

  const [{ data: logs, error: logsErr }, { data: piiEvents, error: piiErr }] =
    await Promise.all([logsQuery, piiQuery]);

  if (logsErr || piiErr) {
    res.status(500).json({
      error: logsErr?.message ?? piiErr?.message ?? "Failed to fetch logs",
    });
    return;
  }

  res.json({
    logs: logs ?? [],
    pii_events: piiEvents ?? [],
  });
});

// POST /api/demo
dashboardRouter.post("/demo", async (req: AuthenticatedRequest, res) => {
  const parsed = demoActionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: "Validation failed",
      details: parsed.error.flatten(),
    });
    return;
  }

  const supabase = req.supabase!;
  const ctx = req.workspaceCtx!;

  await supabase
    .from("pii_events")
    .delete()
    .eq("workspace_id", ctx.workspace.id)
    .eq("is_demo", true);

  await supabase
    .from("llm_logs")
    .delete()
    .eq("workspace_id", ctx.workspace.id)
    .eq("is_demo", true);

  if (parsed.data.action === "clear") {
    res.json({ cleared: true, inserted_logs: 0, inserted_pii_events: 0 });
    return;
  }

  const { logs, piiEvents } = buildDemoDataset(
    ctx.workspace.id,
    ctx.modelPrices,
    Number(ctx.workspace.monthly_budget_usd)
  );

  const { error: logsError } = await supabase.from("llm_logs").insert(logs);
  if (logsError) {
    res.status(500).json({ error: logsError.message });
    return;
  }

  if (piiEvents.length > 0) {
    const { error: piiError } = await supabase.from("pii_events").insert(piiEvents);
    if (piiError) {
      res.status(500).json({ error: piiError.message });
      return;
    }
  }

  res.json({
    loaded: true,
    inserted_logs: logs.length,
    inserted_pii_events: piiEvents.length,
  });
});

// GET /api/settings
dashboardRouter.get("/settings", async (req: AuthenticatedRequest, res) => {
  const ctx = req.workspaceCtx!;
  res.json({
    workspace: {
      id: ctx.workspace.id,
      name: ctx.workspace.name,
      api_key_prefix: ctx.workspace.api_key_prefix,
      has_api_key: Boolean(ctx.workspace.api_key_hash),
      pii_mode: ctx.workspace.pii_mode,
      monthly_budget_usd: Number(ctx.workspace.monthly_budget_usd),
      created_at: ctx.workspace.created_at,
    },
    model_prices: ctx.modelPrices,
    capabilities: {
      supabase_configured: isSupabaseConfigured(),
      service_role_configured: isServiceRoleConfigured(),
      gemini_configured: isGeminiConfigured(),
    },
  });
});

// PATCH /api/settings
dashboardRouter.patch("/settings", async (req: AuthenticatedRequest, res) => {
  const parsed = updateWorkspaceSettingsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: "Validation failed",
      details: parsed.error.flatten(),
    });
    return;
  }

  const supabase = req.supabase!;
  const ctx = req.workspaceCtx!;

  const updates: Record<string, unknown> = {};
  if (parsed.data.name !== undefined) updates.name = parsed.data.name;
  if (parsed.data.pii_mode !== undefined) updates.pii_mode = parsed.data.pii_mode;
  if (parsed.data.monthly_budget_usd !== undefined) {
    updates.monthly_budget_usd = parsed.data.monthly_budget_usd;
  }

  let generatedPlaintextKey: string | null = null;
  if (parsed.data.rotate_api_key) {
    const key = generateWorkspaceApiKey();
    updates.api_key_hash = key.hash;
    updates.api_key_prefix = key.prefix;
    generatedPlaintextKey = key.plaintext;
  }

  if (Object.keys(updates).length === 0) {
    res.status(400).json({ error: "No valid fields provided" });
    return;
  }

  const { data: updated, error } = await supabase
    .from("workspaces")
    .update(updates)
    .eq("id", ctx.workspace.id)
    .select("*")
    .single();

  if (error || !updated) {
    res.status(500).json({ error: error?.message ?? "Failed to update workspace settings" });
    return;
  }

  res.json({
    workspace: {
      id: updated.id,
      name: updated.name,
      api_key_prefix: updated.api_key_prefix,
      has_api_key: Boolean(updated.api_key_hash),
      pii_mode: updated.pii_mode,
      monthly_budget_usd: Number(updated.monthly_budget_usd),
      created_at: updated.created_at,
    },
    new_api_key: generatedPlaintextKey,
  });
});

// POST /api/settings (upsert model price)
dashboardRouter.post("/settings", async (req: AuthenticatedRequest, res) => {
  const parsed = upsertModelPriceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: "Validation failed",
      details: parsed.error.flatten(),
    });
    return;
  }

  const supabase = req.supabase!;
  const ctx = req.workspaceCtx!;

  const { data, error } = await supabase
    .from("model_prices")
    .upsert(
      {
        workspace_id: ctx.workspace.id,
        provider: parsed.data.provider.toLowerCase(),
        model_name: parsed.data.model_name.trim(),
        input_cost_per_1m: parsed.data.input_cost_per_1m,
        output_cost_per_1m: parsed.data.output_cost_per_1m,
        is_active: true,
      },
      { onConflict: "workspace_id,model_name" }
    )
    .select("*")
    .single();

  if (error) {
    res.status(500).json({ error: error.message });
    return;
  }

  res.status(201).json({ model_price: data });
});

// DELETE /api/settings (delete model price)
dashboardRouter.delete("/settings", async (req: AuthenticatedRequest, res) => {
  const parsed = deleteModelPriceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: "Validation failed",
      details: parsed.error.flatten(),
    });
    return;
  }

  const supabase = req.supabase!;
  const ctx = req.workspaceCtx!;

  const { error } = await supabase
    .from("model_prices")
    .delete()
    .eq("id", parsed.data.id)
    .eq("workspace_id", ctx.workspace.id);

  if (error) {
    res.status(500).json({ error: error.message });
    return;
  }

  res.json({ deleted: true });
});
