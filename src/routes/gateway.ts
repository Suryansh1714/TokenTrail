import { Router, type Request, type Response } from "express";
import type { SupabaseClient } from "@supabase/supabase-js";
import { hashApiKey } from "../lib/api-keys";
import { isServiceRoleConfigured, isSupabaseConfigured } from "../lib/env";
import { callGemini } from "../lib/gemini";
import { scanAndMaskPii } from "../lib/pii-guard";
import { calculateTokenCostUsd } from "../lib/pricing";
import { createSupabaseAdminClient } from "../lib/supabase";
import type { ModelPrice, PiiMode, Workspace } from "../lib/types";
import { gatewayChatSchema } from "../lib/validators";
import { resolveSessionContext } from "../middleware/auth";

export const gatewayRouter = Router();

interface ResolvedGatewayTarget {
  db: SupabaseClient;
  workspace: Workspace;
  modelPrices: ModelPrice[];
  authMethod: "api_key" | "session";
}

async function resolveGatewayTarget(
  req: Request,
  res: Response
): Promise<
  | { ok: true; target: ResolvedGatewayTarget }
  | { ok: false; status: number; error: string; code?: string }
> {
  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      status: 503,
      code: "SUPABASE_NOT_CONFIGURED",
      error: "Supabase is not configured. Add SUPABASE_URL and SUPABASE_ANON_KEY in .env.local.",
    };
  }

  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const rawKey = authHeader.slice(7).trim();
    if (!rawKey) {
      return { ok: false, status: 401, error: "Empty Bearer API key" };
    }

    if (!isServiceRoleConfigured()) {
      return {
        ok: false,
        status: 503,
        code: "SERVICE_ROLE_NOT_CONFIGURED",
        error:
          "SUPABASE_SERVICE_ROLE_KEY is missing. Add it to .env.local to authenticate Bearer API keys.",
      };
    }

    const admin = createSupabaseAdminClient();
    if (!admin) {
      return { ok: false, status: 503, error: "Admin client unavailable" };
    }

    const keyHash = hashApiKey(rawKey);
    const { data: workspace, error } = await admin
      .from("workspaces")
      .select("*")
      .eq("api_key_hash", keyHash)
      .maybeSingle();

    if (error || !workspace) {
      return { ok: false, status: 401, error: "Invalid TokenTrail API key" };
    }

    const { data: prices } = await admin
      .from("model_prices")
      .select("*")
      .eq("workspace_id", workspace.id);

    return {
      ok: true,
      target: {
        db: admin,
        workspace: workspace as Workspace,
        modelPrices: (prices ?? []) as ModelPrice[],
        authMethod: "api_key",
      },
    };
  }

  const resolved = await resolveSessionContext(req, res);
  if (!resolved) {
    return {
      ok: false,
      status: 401,
      error: "Provide Authorization: Bearer <TOKENTRAIL_API_KEY> or sign in first.",
    };
  }

  return {
    ok: true,
    target: {
      db: resolved.supabase,
      workspace: resolved.ctx.workspace,
      modelPrices: resolved.ctx.modelPrices,
      authMethod: "session",
    },
  };
}

gatewayRouter.post("/chat", async (req, res) => {
  const parsed = gatewayChatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: "Validation failed",
      details: parsed.error.flatten(),
    });
    return;
  }

  const resolved = await resolveGatewayTarget(req, res);
  if (!resolved.ok) {
    res.status(resolved.status).json({ error: resolved.error, code: resolved.code });
    return;
  }

  const { db, workspace, modelPrices, authMethod } = resolved.target;
  const input = parsed.data;
  const effectiveMode: PiiMode =
    authMethod === "session" && input.override_pii_mode
      ? input.override_pii_mode
      : workspace.pii_mode;

  // 1. Scan prompt (and optional system instruction) before anything leaves
  const promptScan = scanAndMaskPii(input.prompt);
  const systemScan = input.system_instruction
    ? scanAndMaskPii(input.system_instruction)
    : null;

  const hasPii = promptScan.hasPii || Boolean(systemScan?.hasPii);
  const detectedTypes = Array.from(
    new Set([...promptScan.detectedTypes, ...(systemScan?.detectedTypes ?? [])])
  );
  const matchCount = promptScan.matchCount + (systemScan?.matchCount ?? 0);
  const safePreview = promptScan.maskedText.slice(0, 240);

  // 2. Enforce BLOCK mode before any upstream LLM call
  if (hasPii && effectiveMode === "block") {
    const { data: blockedLog } = await db
      .from("llm_logs")
      .insert({
        workspace_id: workspace.id,
        team: input.team,
        workflow: input.workflow,
        provider: input.provider ?? "google",
        model: input.model,
        prompt_preview: safePreview,
        input_tokens: 0,
        output_tokens: 0,
        latency_ms: 0,
        cost_usd: 0,
        status: "blocked",
        is_demo: false,
      })
      .select("id")
      .single();

    await db.from("pii_events").insert({
      workspace_id: workspace.id,
      log_id: blockedLog?.id ?? null,
      team: input.team,
      workflow: input.workflow,
      detected_types: detectedTypes,
      action_taken: "blocked",
      match_count: matchCount,
      is_demo: false,
    });

    res.status(422).json({
      error: "Request blocked by TokenTrail PII Guard.",
      code: "PII_BLOCKED",
      log_id: blockedLog?.id ?? null,
      pii: {
        detected_types: detectedTypes,
        match_count: matchCount,
        action: "blocked",
        masked_preview: safePreview,
      },
    });
    return;
  }

  const outgoingPrompt =
    hasPii && effectiveMode === "mask" ? promptScan.maskedText : input.prompt;
  const outgoingSystem =
    hasPii && effectiveMode === "mask" && systemScan
      ? systemScan.maskedText
      : input.system_instruction;

  const piiAction: "masked" | "warned" | null = hasPii
    ? effectiveMode === "mask"
      ? "masked"
      : "warned"
    : null;

  // 3. Log usage directly (log_only) or call Gemini live
  let completionText: string | null = null;
  let actualModel = input.model;
  let inputTokens = input.input_tokens ?? Math.max(1, Math.ceil(outgoingPrompt.length / 4));
  let outputTokens = input.output_tokens ?? 0;
  let latencyMs = input.latency_ms ?? 0;

  if (!input.log_only) {
    const geminiResult = await callGemini({
      prompt: outgoingPrompt,
      systemInstruction: outgoingSystem,
      model: input.model,
    });

    if (!geminiResult.ok) {
      if (piiAction) {
        await db.from("pii_events").insert({
          workspace_id: workspace.id,
          log_id: null,
          team: input.team,
          workflow: input.workflow,
          detected_types: detectedTypes,
          action_taken: piiAction,
          match_count: matchCount,
          is_demo: false,
        });
      }

      res.status(geminiResult.code === "MISSING_GEMINI_KEY" ? 503 : 502).json({
        error: geminiResult.error,
        code: geminiResult.code,
        pii: piiAction
          ? {
              detected_types: detectedTypes,
              match_count: matchCount,
              action: piiAction,
            }
          : null,
      });
      return;
    }

    completionText = geminiResult.text;
    actualModel = geminiResult.model;
    inputTokens = geminiResult.inputTokens;
    outputTokens = geminiResult.outputTokens;
    latencyMs = geminiResult.latencyMs;
  }

  // 4. Calculate cost & persist log
  const pricing = calculateTokenCostUsd(
    actualModel,
    inputTokens,
    outputTokens,
    modelPrices
  );

  const { data: createdLog, error: logError } = await db
    .from("llm_logs")
    .insert({
      workspace_id: workspace.id,
      team: input.team,
      workflow: input.workflow,
      provider: input.provider?.toLowerCase() ?? pricing.provider,
      model: actualModel,
      prompt_preview: safePreview,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      latency_ms: latencyMs,
      cost_usd: pricing.costUsd,
      status: "success",
      is_demo: false,
    })
    .select("id, created_at")
    .single();

  if (logError || !createdLog) {
    res.status(500).json({ error: logError?.message ?? "Failed to record LLM log" });
    return;
  }

  if (piiAction) {
    await db.from("pii_events").insert({
      workspace_id: workspace.id,
      log_id: createdLog.id,
      team: input.team,
      workflow: input.workflow,
      detected_types: detectedTypes,
      action_taken: piiAction,
      match_count: matchCount,
      is_demo: false,
    });
  }

  // 5. Compute current month spend vs budget
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);

  const { data: monthLogs } = await db
    .from("llm_logs")
    .select("cost_usd")
    .eq("workspace_id", workspace.id)
    .gte("created_at", monthStart.toISOString());

  const monthSpendUsd = (monthLogs ?? []).reduce(
    (sum, row) => sum + Number(row.cost_usd),
    0
  );
  const monthlyBudgetUsd = Number(workspace.monthly_budget_usd) || 100;
  const budgetUsedPct = (monthSpendUsd / monthlyBudgetUsd) * 100;

  if (piiAction === "warned") {
    res.setHeader("X-TokenTrail-PII-Warning", detectedTypes.join(","));
  }

  res.status(200).json({
    log_id: createdLog.id,
    created_at: createdLog.created_at,
    mode: input.log_only ? "log_only" : "proxy",
    team: input.team,
    workflow: input.workflow,
    provider: input.provider?.toLowerCase() ?? pricing.provider,
    model: actualModel,
    response: completionText,
    usage: {
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      total_tokens: inputTokens + outputTokens,
      latency_ms: latencyMs,
      cost_usd: pricing.costUsd,
      price_matched: pricing.priceFound,
    },
    pii: piiAction
      ? {
          detected_types: detectedTypes,
          match_count: matchCount,
          action: piiAction,
          masked_preview: safePreview,
        }
      : {
          detected_types: [],
          match_count: 0,
          action: "clean",
        },
    budget: {
      month_spend_usd: Number(monthSpendUsd.toFixed(6)),
      monthly_budget_usd: monthlyBudgetUsd,
      used_pct: Number(budgetUsedPct.toFixed(1)),
      alert_80_pct: budgetUsedPct >= 80,
    },
  });
});
