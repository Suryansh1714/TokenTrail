import path from "node:path";
import cookieParser from "cookie-parser";
import express, { type NextFunction, type Request, type Response } from "express";
import { getUsdToInrRate, isSupabaseConfigured } from "./lib/env";
import { resolveSessionContext } from "./middleware/auth";
import { aiRouter } from "./routes/ai";
import { authRouter } from "./routes/auth";
import { dashboardRouter } from "./routes/dashboard";
import { gatewayRouter } from "./routes/gateway";

export function createApp() {
  const app = express();
  const publicDir = path.resolve(process.cwd(), "public");

  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());

  // Health & public config endpoint
  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      runtime: "nodejs",
      supabase_configured: isSupabaseConfigured(),
      usd_to_inr: getUsdToInrRate(),
    });
  });

  // API routes
  app.use("/api/auth", authRouter);
  app.use("/api/v1", gatewayRouter);
  app.use("/api/ai", aiRouter);
  app.use("/api", dashboardRouter);

  // Serve static assets (CSS, JS) cleanly without skipping auth checks on HTML shells
  app.use(
    express.static(publicDir, {
      index: false,
    })
  );

  app.get("/login", async (req, res) => {
    if (isSupabaseConfigured()) {
      const resolved = await resolveSessionContext(req, res).catch(() => null);
      if (resolved) {
        res.redirect("/");
        return;
      }
    }
    res.sendFile(path.join(publicDir, "login.html"));
  });

  app.get("/signup", async (req, res) => {
    if (isSupabaseConfigured()) {
      const resolved = await resolveSessionContext(req, res).catch(() => null);
      if (resolved) {
        res.redirect("/");
        return;
      }
    }
    res.sendFile(path.join(publicDir, "signup.html"));
  });

  // Dashboard shell routes (single-page navigation across views)
  app.get(["/", "/logs", "/playground", "/insights", "/settings"], async (req, res) => {
    if (isSupabaseConfigured()) {
      const resolved = await resolveSessionContext(req, res).catch(() => null);
      if (!resolved) {
        res.redirect(`/login?next=${encodeURIComponent(req.path)}`);
        return;
      }
    }
    res.sendFile(path.join(publicDir, "index.html"));
  });

  // Malformed JSON or unhandled API errors -> clean JSON
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    void _next;
    if (err instanceof SyntaxError && "body" in err) {
      res.status(400).json({ error: "Invalid JSON body" });
      return;
    }
    const message = err instanceof Error ? err.message : "Internal server error";
    if (req.path.startsWith("/api/")) {
      res.status(500).json({ error: message });
      return;
    }
    res.status(500).send(message);
  });

  return app;
}

export const app = createApp();
export default app;
