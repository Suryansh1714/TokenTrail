import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_MODEL_PRICES } from "./pricing";
import type { ModelPrice, Workspace } from "./types";

export interface WorkspaceContext {
  userId: string;
  email: string | null;
  workspace: Workspace;
  modelPrices: ModelPrice[];
}

/**
 * Loads the signed-in user's workspace using their RLS-scoped Supabase client.
 * Idempotently creates the workspace and seeds default model prices if needed.
 */
export async function loadOrCreateWorkspace(
  supabase: SupabaseClient,
  userId: string,
  email: string | null,
  workspaceNameHint?: string | null
): Promise<WorkspaceContext> {
  let { data: workspace } = await supabase
    .from("workspaces")
    .select("*")
    .eq("owner_id", userId)
    .maybeSingle();

  if (!workspace) {
    const defaultName =
      workspaceNameHint?.trim() || `${email?.split("@")[0] ?? "My"}'s Workspace`;

    const { data: created, error: insertError } = await supabase
      .from("workspaces")
      .insert({
        owner_id: userId,
        name: defaultName,
      })
      .select("*")
      .single();

    if (insertError || !created) {
      throw new Error(insertError?.message ?? "Failed to initialize workspace");
    }
    workspace = created;
  }

  let { data: prices } = await supabase
    .from("model_prices")
    .select("*")
    .eq("workspace_id", workspace.id)
    .order("provider", { ascending: true })
    .order("model_name", { ascending: true });

  if (!prices || prices.length === 0) {
    const rows = DEFAULT_MODEL_PRICES.map((p) => ({
      workspace_id: workspace.id,
      ...p,
    }));
    const { data: seeded } = await supabase
      .from("model_prices")
      .upsert(rows, { onConflict: "workspace_id,model_name" })
      .select("*");
    prices = seeded ?? [];
  }

  return {
    userId,
    email,
    workspace: workspace as Workspace,
    modelPrices: (prices ?? []) as ModelPrice[],
  };
}
