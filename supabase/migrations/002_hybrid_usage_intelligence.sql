-- TokenTrim Hybrid Usage Intelligence & Persistent Guards Migration (002)
-- Run AFTER supabase/schema.sql in Supabase Project SQL Editor.
-- Additive only: preserves public.leads and public.public_reports untouched.

-- 1. Workspaces & Multi-Tenant Membership
CREATE TABLE IF NOT EXISTS public.workspaces (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  created_by UUID NOT NULL REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS public.workspace_members (
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'member', 'viewer')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  PRIMARY KEY (workspace_id, user_id)
);

-- 2. Provider Connections (public safe metadata ONLY — zero plaintext secrets)
CREATE TABLE IF NOT EXISTS public.provider_connections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('openai', 'anthropic', 'google', 'mistral', 'deepseek')),
  display_label TEXT NOT NULL CHECK (char_length(display_label) BETWEEN 1 AND 80),
  auth_type TEXT NOT NULL CHECK (auth_type IN ('admin_api_key', 'gcp_service_account_json', 'api_key_balance_only')),
  key_fingerprint TEXT NOT NULL,
  external_account_ref TEXT,
  capabilities JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL CHECK (status IN ('pending_verification', 'active', 'auth_error', 'rate_limited', 'disconnected', 'revoked')),
  last_verified_at TIMESTAMPTZ,
  last_synced_at TIMESTAMPTZ,
  last_error_code TEXT,
  created_by UUID NOT NULL REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);
CREATE INDEX IF NOT EXISTS provider_connections_workspace_idx
  ON public.provider_connections (workspace_id, created_at DESC);

-- 3. Envelope-Encrypted Credentials Vault (ZERO client/RLS access — backend service role only)
CREATE TABLE IF NOT EXISTS public.provider_connection_secrets (
  connection_id UUID PRIMARY KEY REFERENCES public.provider_connections(id) ON DELETE CASCADE,
  ciphertext BYTEA NOT NULL,
  iv BYTEA NOT NULL,
  auth_tag BYTEA NOT NULL,
  wrapped_dek BYTEA NOT NULL,
  dek_iv BYTEA NOT NULL,
  dek_auth_tag BYTEA NOT NULL,
  kms_key_version TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

-- 4. Hybrid Workloads Table (manual, AI-extracted, or linked shadow projections)
CREATE TABLE IF NOT EXISTS public.workloads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  source TEXT NOT NULL DEFAULT 'manual_workload'
    CHECK (source IN ('manual_workload', 'ai_extracted_workload', 'provider_linked')),
  reconciliation_mode TEXT NOT NULL DEFAULT 'active_standalone'
    CHECK (reconciliation_mode IN ('active_standalone', 'shadow_linked', 'manual_override')),
  linked_connection_id UUID REFERENCES public.provider_connections(id) ON DELETE SET NULL,
  linked_scope_key TEXT,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  provider TEXT NOT NULL CHECK (provider IN ('openai', 'anthropic', 'google', 'mistral', 'deepseek', 'together')),
  current_model TEXT NOT NULL CHECK (char_length(current_model) BETWEEN 1 AND 120),
  monthly_requests BIGINT NOT NULL CHECK (monthly_requests >= 0),
  avg_input_tokens INTEGER NOT NULL CHECK (avg_input_tokens >= 0),
  avg_output_tokens INTEGER NOT NULL CHECK (avg_output_tokens >= 0),
  task_type TEXT NOT NULL,
  quality_requirement TEXT NOT NULL,
  cacheable_prefix_share NUMERIC(5,2) NOT NULL CHECK (cacheable_prefix_share BETWEEN 0 AND 100),
  batch_eligible_share NUMERIC(5,2) NOT NULL CHECK (batch_eligible_share BETWEEN 0 AND 100),
  created_by UUID NOT NULL REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);
CREATE INDEX IF NOT EXISTS workloads_workspace_idx
  ON public.workloads (workspace_id, created_at DESC);

-- 5. Sync Runs Ledger (with partial unique index acting as active-sync mutex)
CREATE TABLE IF NOT EXISTS public.provider_sync_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id UUID NOT NULL REFERENCES public.provider_connections(id) ON DELETE CASCADE,
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  run_type TEXT NOT NULL CHECK (run_type IN ('initial_backfill', 'incremental', 'manual_retry', 'reconciliation')),
  stream TEXT NOT NULL CHECK (stream IN ('usage', 'cost', 'balance')),
  window_start TIMESTAMPTZ NOT NULL,
  window_end TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'succeeded', 'partial', 'failed', 'cancelled')),
  page_cursor TEXT,
  records_fetched INTEGER NOT NULL DEFAULT 0,
  records_upserted INTEGER NOT NULL DEFAULT 0,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  error_code TEXT,
  error_summary TEXT,
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);
CREATE UNIQUE INDEX IF NOT EXISTS provider_sync_runs_active_mutex_idx
  ON public.provider_sync_runs (connection_id, stream)
  WHERE status IN ('queued', 'running');
CREATE INDEX IF NOT EXISTS provider_sync_runs_history_idx
  ON public.provider_sync_runs (connection_id, created_at DESC);

-- 6. Normalized Usage Buckets (tokens & requests — idempotent upsert)
CREATE TABLE IF NOT EXISTS public.provider_usage_buckets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  connection_id UUID NOT NULL REFERENCES public.provider_connections(id) ON DELETE CASCADE,
  sync_run_id UUID REFERENCES public.provider_sync_runs(id) ON DELETE SET NULL,
  provider TEXT NOT NULL,
  period_start TIMESTAMPTZ NOT NULL,
  period_end TIMESTAMPTZ NOT NULL,
  granularity TEXT NOT NULL CHECK (granularity IN ('1m', '1h', '1d', 'month')),
  raw_model_id TEXT,
  resolved_catalog_id TEXT,
  external_scope_key TEXT NOT NULL DEFAULT '',
  service_tier TEXT NOT NULL DEFAULT '',
  is_batch BOOLEAN,
  requests BIGINT,
  input_tokens BIGINT,
  uncached_input_tokens BIGINT,
  cached_input_tokens BIGINT,
  cache_write_tokens BIGINT,
  output_tokens BIGINT,
  calculated_estimated_cost_usd NUMERIC(18,6),
  completeness TEXT NOT NULL CHECK (completeness IN ('tokens_only_estimated', 'partial_or_unmapped')),
  idempotency_key TEXT NOT NULL,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT usage_bucket_unique_key UNIQUE (connection_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS provider_usage_workspace_period_idx
  ON public.provider_usage_buckets (workspace_id, period_start DESC);

-- 7. Actual Provider-Reported Cost Buckets (separate table prevents double-counting)
CREATE TABLE IF NOT EXISTS public.provider_cost_buckets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  connection_id UUID NOT NULL REFERENCES public.provider_connections(id) ON DELETE CASCADE,
  sync_run_id UUID REFERENCES public.provider_sync_runs(id) ON DELETE SET NULL,
  provider TEXT NOT NULL,
  period_start TIMESTAMPTZ NOT NULL,
  period_end TIMESTAMPTZ NOT NULL,
  line_item TEXT NOT NULL DEFAULT '',
  raw_model_id TEXT,
  external_scope_key TEXT NOT NULL DEFAULT '',
  currency TEXT NOT NULL,
  reported_amount NUMERIC(18,6) NOT NULL,
  reported_amount_usd NUMERIC(18,6),
  completeness TEXT NOT NULL CHECK (completeness IN ('complete_actual', 'cost_only_unattributed')),
  idempotency_key TEXT NOT NULL,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT cost_bucket_unique_key UNIQUE (connection_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS provider_cost_workspace_period_idx
  ON public.provider_cost_buckets (workspace_id, period_start DESC);

-- 8. Balance Snapshots (DeepSeek balance-only accounts — NEVER summed as spend)
CREATE TABLE IF NOT EXISTS public.provider_balance_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  connection_id UUID NOT NULL REFERENCES public.provider_connections(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  currency TEXT NOT NULL,
  is_available BOOLEAN NOT NULL,
  total_balance NUMERIC(18,6) NOT NULL,
  granted_balance NUMERIC(18,6),
  topped_up_balance NUMERIC(18,6),
  captured_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

-- 9. Multi-Instance Persistent Rate Limits (backend service role only)
CREATE TABLE IF NOT EXISTS public.api_rate_limits (
  bucket_key TEXT NOT NULL,
  window_start TIMESTAMPTZ NOT NULL,
  hit_count INTEGER NOT NULL DEFAULT 1,
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (bucket_key, window_start)
);
CREATE INDEX IF NOT EXISTS api_rate_limits_expires_idx
  ON public.api_rate_limits (expires_at);

-- 10. Atomic Daily AI Budget Ledger ($5.00/day UTC cap across all backend replicas)
CREATE TABLE IF NOT EXISTS public.ai_daily_budget_ledger (
  day_key DATE PRIMARY KEY,
  budget_microdollars BIGINT NOT NULL,
  spent_microdollars BIGINT NOT NULL DEFAULT 0 CHECK (spent_microdollars >= 0),
  reserved_microdollars BIGINT NOT NULL DEFAULT 0 CHECK (reserved_microdollars >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

-- Atomic rate limit RPC (fixed-window counter safe under concurrent replicas)
CREATE OR REPLACE FUNCTION public.check_and_increment_rate_limit(
  p_bucket_key TEXT,
  p_window_seconds INTEGER,
  p_max_requests INTEGER
)
RETURNS TABLE(allowed BOOLEAN, current_count INTEGER, retry_after_seconds INTEGER)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := timezone('utc', now());
  v_epoch BIGINT := floor(extract(epoch FROM v_now))::BIGINT;
  v_window_start_epoch BIGINT;
  v_window_start TIMESTAMPTZ;
  v_expires TIMESTAMPTZ;
  v_count INTEGER;
BEGIN
  IF p_window_seconds IS NULL OR p_window_seconds <= 0 THEN
    RAISE EXCEPTION 'p_window_seconds must be positive';
  END IF;
  IF p_max_requests IS NULL OR p_max_requests <= 0 THEN
    RAISE EXCEPTION 'p_max_requests must be positive';
  END IF;

  v_window_start_epoch := (v_epoch / p_window_seconds) * p_window_seconds;
  v_window_start := to_timestamp(v_window_start_epoch);
  v_expires := to_timestamp(v_window_start_epoch + p_window_seconds);

  INSERT INTO public.api_rate_limits (bucket_key, window_start, hit_count, expires_at)
  VALUES (p_bucket_key, v_window_start, 1, v_expires)
  ON CONFLICT (bucket_key, window_start)
  DO UPDATE SET hit_count = public.api_rate_limits.hit_count + 1
  RETURNING hit_count INTO v_count;

  -- Opportunistic cleanup of expired buckets
  DELETE FROM public.api_rate_limits WHERE expires_at < v_now - interval '5 minutes';

  IF v_count > p_max_requests THEN
    RETURN QUERY SELECT FALSE, v_count, GREATEST(1, ((v_window_start_epoch + p_window_seconds) - v_epoch)::INTEGER);
  ELSE
    RETURN QUERY SELECT TRUE, v_count, 0;
  END IF;
END;
$$;

-- Atomic AI budget reserve RPC
CREATE OR REPLACE FUNCTION public.reserve_ai_budget(
  p_day_key DATE,
  p_budget_microdollars BIGINT,
  p_reserve_microdollars BIGINT
)
RETURNS TABLE(reserved BOOLEAN, spent_microdollars BIGINT, reserved_microdollars BIGINT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.ai_daily_budget_ledger%ROWTYPE;
BEGIN
  IF p_budget_microdollars IS NULL OR p_budget_microdollars < 0 THEN
    RAISE EXCEPTION 'p_budget_microdollars must be non-negative';
  END IF;
  IF p_reserve_microdollars IS NULL OR p_reserve_microdollars <= 0 THEN
    RAISE EXCEPTION 'p_reserve_microdollars must be positive';
  END IF;

  INSERT INTO public.ai_daily_budget_ledger (day_key, budget_microdollars, spent_microdollars, reserved_microdollars)
  VALUES (p_day_key, p_budget_microdollars, 0, 0)
  ON CONFLICT (day_key) DO NOTHING;

  SELECT * INTO v_row
  FROM public.ai_daily_budget_ledger
  WHERE day_key = p_day_key
  FOR UPDATE;

  IF (v_row.spent_microdollars + v_row.reserved_microdollars + p_reserve_microdollars) > p_budget_microdollars THEN
    RETURN QUERY SELECT FALSE, v_row.spent_microdollars, v_row.reserved_microdollars;
    RETURN;
  END IF;

  UPDATE public.ai_daily_budget_ledger
  SET reserved_microdollars = v_row.reserved_microdollars + p_reserve_microdollars,
      budget_microdollars = p_budget_microdollars,
      updated_at = timezone('utc', now())
  WHERE day_key = p_day_key
  RETURNING * INTO v_row;

  RETURN QUERY SELECT TRUE, v_row.spent_microdollars, v_row.reserved_microdollars;
END;
$$;

CREATE OR REPLACE FUNCTION public.settle_ai_budget(
  p_day_key DATE,
  p_reserve_microdollars BIGINT,
  p_actual_microdollars BIGINT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE public.ai_daily_budget_ledger
  SET reserved_microdollars = GREATEST(0, reserved_microdollars - GREATEST(0, p_reserve_microdollars)),
      spent_microdollars = spent_microdollars + GREATEST(0, p_actual_microdollars),
      updated_at = timezone('utc', now())
  WHERE day_key = p_day_key;
END;
$$;

CREATE OR REPLACE FUNCTION public.release_ai_budget(
  p_day_key DATE,
  p_reserve_microdollars BIGINT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE public.ai_daily_budget_ledger
  SET reserved_microdollars = GREATEST(0, reserved_microdollars - GREATEST(0, p_reserve_microdollars)),
      updated_at = timezone('utc', now())
  WHERE day_key = p_day_key;
END;
$$;

-- Enable Row-Level Security on ALL new tables
ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_connection_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workloads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_sync_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_usage_buckets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_cost_buckets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_balance_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.api_rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_daily_budget_ledger ENABLE ROW LEVEL SECURITY;

-- Zero client privileges on secrets vault, rate limit, and budget tables
REVOKE ALL ON TABLE public.provider_connection_secrets FROM anon, authenticated;
REVOKE ALL ON TABLE public.api_rate_limits FROM anon, authenticated;
REVOKE ALL ON TABLE public.ai_daily_budget_ledger FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.check_and_increment_rate_limit(TEXT, INTEGER, INTEGER) FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.reserve_ai_budget(DATE, BIGINT, BIGINT) FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.settle_ai_budget(DATE, BIGINT, BIGINT) FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.release_ai_budget(DATE, BIGINT) FROM anon, authenticated;

-- Strict tenant membership RLS policies for authenticated users
CREATE POLICY workspaces_select_member ON public.workspaces
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.workspace_members m
    WHERE m.workspace_id = workspaces.id AND m.user_id = auth.uid()
  ));

CREATE POLICY workspace_members_select_self ON public.workspace_members
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY provider_connections_select_member ON public.provider_connections
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.workspace_members m
    WHERE m.workspace_id = provider_connections.workspace_id AND m.user_id = auth.uid()
  ));

CREATE POLICY workloads_member_all ON public.workloads
  FOR ALL TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.workspace_members m
    WHERE m.workspace_id = workloads.workspace_id AND m.user_id = auth.uid()
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.workspace_members m
    WHERE m.workspace_id = workloads.workspace_id
      AND m.user_id = auth.uid()
      AND m.role IN ('owner', 'admin', 'member')
  ));

CREATE POLICY provider_sync_runs_select_member ON public.provider_sync_runs
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.workspace_members m
    WHERE m.workspace_id = provider_sync_runs.workspace_id AND m.user_id = auth.uid()
  ));

CREATE POLICY provider_usage_buckets_select_member ON public.provider_usage_buckets
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.workspace_members m
    WHERE m.workspace_id = provider_usage_buckets.workspace_id AND m.user_id = auth.uid()
  ));

CREATE POLICY provider_cost_buckets_select_member ON public.provider_cost_buckets
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.workspace_members m
    WHERE m.workspace_id = provider_cost_buckets.workspace_id AND m.user_id = auth.uid()
  ));

CREATE POLICY provider_balance_snapshots_select_member ON public.provider_balance_snapshots
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.workspace_members m
    WHERE m.workspace_id = provider_balance_snapshots.workspace_id AND m.user_id = auth.uid()
  ));
