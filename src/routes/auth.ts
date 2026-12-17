import { Router } from "express";
import { isSupabaseConfigured } from "../lib/env";
import { createSupabaseAnonClient } from "../lib/supabase";
import { loginSchema, signupSchema } from "../lib/validators";
import {
  clearAuthCookies,
  resolveSessionContext,
  setAuthCookies,
} from "../middleware/auth";

export const authRouter = Router();

authRouter.get("/me", async (req, res) => {
  if (!isSupabaseConfigured()) {
    res.status(503).json({
      configured: false,
      error: "Supabase is not configured yet.",
    });
    return;
  }

  try {
    const resolved = await resolveSessionContext(req, res);
    if (!resolved) {
      res.status(401).json({ configured: true, authenticated: false });
      return;
    }
    res.json({
      configured: true,
      authenticated: true,
      email: resolved.ctx.email,
      workspace: {
        id: resolved.ctx.workspace.id,
        name: resolved.ctx.workspace.name,
        pii_mode: resolved.ctx.workspace.pii_mode,
        monthly_budget_usd: Number(resolved.ctx.workspace.monthly_budget_usd),
      },
    });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : "Failed to verify session",
    });
  }
});

authRouter.post("/signup", async (req, res) => {
  if (!isSupabaseConfigured()) {
    res.status(503).json({
      error:
        "Supabase credentials are missing in .env.local. Add SUPABASE_URL and SUPABASE_ANON_KEY.",
      code: "SUPABASE_NOT_CONFIGURED",
    });
    return;
  }

  const parsed = signupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: "Validation failed",
      details: parsed.error.flatten(),
    });
    return;
  }

  const anon = createSupabaseAnonClient();
  if (!anon) {
    res.status(503).json({ error: "Supabase client unavailable" });
    return;
  }

  const { data, error } = await anon.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: {
        workspace_name: parsed.data.workspace_name,
      },
    },
  });

  if (error) {
    res.status(400).json({ error: error.message });
    return;
  }

  if (data.session) {
    setAuthCookies(res, data.session.access_token, data.session.refresh_token);
    res.status(201).json({
      authenticated: true,
      needs_verification: false,
      email: data.user?.email ?? parsed.data.email,
    });
    return;
  }

  res.status(201).json({
    authenticated: false,
    needs_verification: true,
    email: parsed.data.email,
  });
});

authRouter.post("/login", async (req, res) => {
  if (!isSupabaseConfigured()) {
    res.status(503).json({
      error:
        "Supabase credentials are missing in .env.local. Add SUPABASE_URL and SUPABASE_ANON_KEY.",
      code: "SUPABASE_NOT_CONFIGURED",
    });
    return;
  }

  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: "Validation failed",
      details: parsed.error.flatten(),
    });
    return;
  }

  const anon = createSupabaseAnonClient();
  if (!anon) {
    res.status(503).json({ error: "Supabase client unavailable" });
    return;
  }

  const { data, error } = await anon.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error || !data.session) {
    res.status(401).json({ error: error?.message ?? "Invalid email or password" });
    return;
  }

  setAuthCookies(res, data.session.access_token, data.session.refresh_token);
  res.json({
    authenticated: true,
    email: data.user?.email ?? parsed.data.email,
  });
});

authRouter.post("/logout", (_req, res) => {
  clearAuthCookies(res);
  res.json({ ok: true });
});
