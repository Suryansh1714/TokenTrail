import type { NextFunction, Request, Response } from "express";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isSupabaseConfigured } from "../lib/env";
import { createSupabaseAnonClient, createSupabaseUserClient } from "../lib/supabase";
import { loadOrCreateWorkspace, type WorkspaceContext } from "../lib/workspace";

export const ACCESS_COOKIE = "tt_access_token";
export const REFRESH_COOKIE = "tt_refresh_token";

export interface AuthenticatedRequest extends Request {
  supabase?: SupabaseClient;
  workspaceCtx?: WorkspaceContext;
}

export function setAuthCookies(
  res: Response,
  accessToken: string,
  refreshToken: string
) {
  const isProd = process.env.NODE_ENV === "production";
  const baseOptions = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isProd,
    path: "/",
  };
  res.cookie(ACCESS_COOKIE, accessToken, {
    ...baseOptions,
    maxAge: 60 * 60 * 1000, // 1 hour
  });
  res.cookie(REFRESH_COOKIE, refreshToken, {
    ...baseOptions,
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
  });
}

export function clearAuthCookies(res: Response) {
  res.clearCookie(ACCESS_COOKIE, { path: "/" });
  res.clearCookie(REFRESH_COOKIE, { path: "/" });
}

/**
 * Resolves the signed-in user from HttpOnly cookies, refreshing automatically
 * with tt_refresh_token if the access token expired.
 */
export async function resolveSessionContext(
  req: Request,
  res: Response
): Promise<{ supabase: SupabaseClient; ctx: WorkspaceContext } | null> {
  if (!isSupabaseConfigured()) return null;

  const accessToken = req.cookies?.[ACCESS_COOKIE] as string | undefined;
  const refreshToken = req.cookies?.[REFRESH_COOKIE] as string | undefined;

  if (accessToken) {
    const userClient = createSupabaseUserClient(accessToken);
    if (userClient) {
      const {
        data: { user },
        error,
      } = await userClient.auth.getUser(accessToken);
      if (!error && user) {
        const workspaceName =
          typeof user.user_metadata?.workspace_name === "string"
            ? user.user_metadata.workspace_name
            : null;
        const ctx = await loadOrCreateWorkspace(
          userClient,
          user.id,
          user.email ?? null,
          workspaceName
        );
        return { supabase: userClient, ctx };
      }
    }
  }

  if (refreshToken) {
    const anon = createSupabaseAnonClient();
    if (anon) {
      const { data, error } = await anon.auth.refreshSession({
        refresh_token: refreshToken,
      });
      if (!error && data.session && data.user) {
        setAuthCookies(
          res,
          data.session.access_token,
          data.session.refresh_token
        );
        const refreshedClient = createSupabaseUserClient(data.session.access_token);
        if (refreshedClient) {
          const workspaceName =
            typeof data.user.user_metadata?.workspace_name === "string"
              ? data.user.user_metadata.workspace_name
              : null;
          const ctx = await loadOrCreateWorkspace(
            refreshedClient,
            data.user.id,
            data.user.email ?? null,
            workspaceName
          );
          return { supabase: refreshedClient, ctx };
        }
      }
    }
  }

  return null;
}

export async function requireSession(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  if (!isSupabaseConfigured()) {
    res.status(503).json({
      error:
        "Supabase is not configured. Add SUPABASE_URL and SUPABASE_ANON_KEY in .env.local.",
      code: "SUPABASE_NOT_CONFIGURED",
    });
    return;
  }

  try {
    const resolved = await resolveSessionContext(req, res);
    if (!resolved) {
      res.status(401).json({ error: "Unauthorized. Please sign in first." });
      return;
    }
    req.supabase = resolved.supabase;
    req.workspaceCtx = resolved.ctx;
    next();
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : "Authentication failed",
    });
  }
}
