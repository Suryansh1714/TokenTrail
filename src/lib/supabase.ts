import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  getSupabaseAnonKey,
  getSupabaseUrl,
  isServiceRoleConfigured,
  isSupabaseConfigured,
} from "./env";

/**
 * Anonymous Supabase client for signUp / signInWithPassword / refreshSession.
 */
export function createSupabaseAnonClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  return createClient(getSupabaseUrl()!, getSupabaseAnonKey()!, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

/**
 * User-scoped Supabase client that passes the signed-in user's JWT in the
 * Authorization header so Postgres Row-Level Security (auth.uid()) is enforced.
 */
export function createSupabaseUserClient(accessToken: string): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  return createClient(getSupabaseUrl()!, getSupabaseAnonKey()!, {
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

/**
 * Service-role client used ONLY in server-side API-key authenticated gateway
 * routes (POST /api/v1/chat) where external SDK callers have no user JWT.
 */
export function createSupabaseAdminClient(): SupabaseClient | null {
  if (!isSupabaseConfigured() || !isServiceRoleConfigured()) {
    return null;
  }
  return createClient(getSupabaseUrl()!, process.env.SUPABASE_SERVICE_ROLE_KEY!.trim(), {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
