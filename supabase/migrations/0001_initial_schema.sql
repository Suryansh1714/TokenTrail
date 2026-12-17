-- ============================================================================
-- TokenTrail — Supabase Postgres Schema & Row-Level Security (Single-File SQL)
-- Paste this entire file into the Supabase SQL Editor and click "Run".
-- Safe to re-run: tables, policies, indexes, and triggers are idempotent.
-- ============================================================================

create extension if not exists pgcrypto;

-- 1. WORKSPACES --------------------------------------------------------------
create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references auth.users(id) on delete cascade,
  name text not null default 'My Startup',
  api_key_hash text,
  api_key_prefix text,
  pii_mode text not null default 'mask' check (pii_mode in ('block', 'mask', 'warn')),
  monthly_budget_usd numeric(10, 2) not null default 100.00 check (monthly_budget_usd > 0),
  created_at timestamptz not null default now()
);

create unique index if not exists idx_workspaces_api_key_hash
  on public.workspaces (api_key_hash)
  where api_key_hash is not null;

-- 2. CONFIGURABLE MODEL PRICE TABLE ------------------------------------------
create table if not exists public.model_prices (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  provider text not null,
  model_name text not null,
  input_cost_per_1m numeric(10, 4) not null check (input_cost_per_1m >= 0),
  output_cost_per_1m numeric(10, 4) not null check (output_cost_per_1m >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (workspace_id, model_name)
);

create index if not exists idx_model_prices_workspace
  on public.model_prices (workspace_id);

-- 3. LLM REQUEST LOGS --------------------------------------------------------
create table if not exists public.llm_logs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  team text not null,
  workflow text not null,
  provider text not null,
  model text not null,
  prompt_preview text not null,
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  latency_ms integer not null default 0 check (latency_ms >= 0),
  cost_usd numeric(12, 6) not null default 0 check (cost_usd >= 0),
  status text not null default 'success' check (status in ('success', 'blocked', 'error')),
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_llm_logs_workspace_created
  on public.llm_logs (workspace_id, created_at desc);

create index if not exists idx_llm_logs_workspace_cost
  on public.llm_logs (workspace_id, cost_usd desc);

-- 4. PII GUARD INTERVENTIONS -------------------------------------------------
create table if not exists public.pii_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  log_id uuid references public.llm_logs(id) on delete set null,
  team text not null,
  workflow text not null,
  detected_types text[] not null,
  action_taken text not null check (action_taken in ('blocked', 'masked', 'warned')),
  match_count integer not null check (match_count > 0),
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_pii_events_workspace_created
  on public.pii_events (workspace_id, created_at desc);

-- 5. ROW-LEVEL SECURITY (RLS) ------------------------------------------------
alter table public.workspaces enable row level security;
alter table public.model_prices enable row level security;
alter table public.llm_logs enable row level security;
alter table public.pii_events enable row level security;

-- Workspaces: owners can read/insert/update/delete only their own row
drop policy if exists "workspaces_select_own" on public.workspaces;
create policy "workspaces_select_own" on public.workspaces
  for select using (owner_id = auth.uid());

drop policy if exists "workspaces_insert_own" on public.workspaces;
create policy "workspaces_insert_own" on public.workspaces
  for insert with check (owner_id = auth.uid());

drop policy if exists "workspaces_update_own" on public.workspaces;
create policy "workspaces_update_own" on public.workspaces
  for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists "workspaces_delete_own" on public.workspaces;
create policy "workspaces_delete_own" on public.workspaces
  for delete using (owner_id = auth.uid());

-- Model prices: scoped to owned workspace
drop policy if exists "model_prices_own_workspace" on public.model_prices;
create policy "model_prices_own_workspace" on public.model_prices
  for all
  using (workspace_id in (select id from public.workspaces where owner_id = auth.uid()))
  with check (workspace_id in (select id from public.workspaces where owner_id = auth.uid()));

-- LLM logs: scoped to owned workspace
drop policy if exists "llm_logs_own_workspace" on public.llm_logs;
create policy "llm_logs_own_workspace" on public.llm_logs
  for all
  using (workspace_id in (select id from public.workspaces where owner_id = auth.uid()))
  with check (workspace_id in (select id from public.workspaces where owner_id = auth.uid()));

-- PII events: scoped to owned workspace
drop policy if exists "pii_events_own_workspace" on public.pii_events;
create policy "pii_events_own_workspace" on public.pii_events
  for all
  using (workspace_id in (select id from public.workspaces where owner_id = auth.uid()))
  with check (workspace_id in (select id from public.workspaces where owner_id = auth.uid()));

-- 6. SEED DEFAULT MODEL PRICES HELPER & SIGNUP TRIGGER -----------------------
create or replace function public.seed_default_model_prices(target_workspace_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.model_prices (workspace_id, provider, model_name, input_cost_per_1m, output_cost_per_1m)
  values
    (target_workspace_id, 'google',    'gemini-3.5-flash-lite',   0.1000,  0.4000),
    (target_workspace_id, 'google',    'gemini-3.5-flash',        0.2500,  1.5000),
    (target_workspace_id, 'google',    'gemini-2.5-flash',        0.1500,  0.6000),
    (target_workspace_id, 'google',    'gemini-2.5-pro',          1.2500, 10.0000),
    (target_workspace_id, 'openai',    'gpt-4o-mini',             0.1500,  0.6000),
    (target_workspace_id, 'openai',    'gpt-4o',                  2.5000, 10.0000),
    (target_workspace_id, 'anthropic', 'claude-3-5-haiku-latest', 0.8000,  4.0000),
    (target_workspace_id, 'anthropic', 'claude-3-7-sonnet-latest',3.0000, 15.0000)
  on conflict (workspace_id, model_name) do nothing;
end;
$$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  new_workspace_id uuid;
  workspace_label text;
begin
  workspace_label := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'workspace_name'), ''),
    split_part(coalesce(new.email, 'My Startup'), '@', 1) || '''s Workspace'
  );

  insert into public.workspaces (owner_id, name)
  values (new.id, workspace_label)
  on conflict (owner_id) do nothing
  returning id into new_workspace_id;

  if new_workspace_id is not null then
    perform public.seed_default_model_prices(new_workspace_id);
  end if;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
