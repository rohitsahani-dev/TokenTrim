-- TokenTrim Lead Capture & Public Shareable Reports Schema (Supabase PostgreSQL)
-- Run this SQL once in your Supabase Project SQL Editor before enabling persistence in production.
--
-- Security model:
-- 1. Row-Level Security (RLS) is ENABLED on both tables.
-- 2. Intentionally NO permissive policies are created for `anon` or `authenticated` roles.
--    All public/client requests go strictly through the Express backend using SUPABASE_SERVICE_ROLE_KEY,
--    preventing direct browser reads/enumerations of private lead records or unprojected JSON payloads.

CREATE TABLE IF NOT EXISTS public.leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL,
  company TEXT,
  role TEXT,
  monthly_spend_band TEXT,
  report_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT leads_email_lowercase CHECK (email = lower(email)),
  CONSTRAINT leads_email_length CHECK (char_length(email) BETWEEN 3 AND 254),
  CONSTRAINT leads_company_length CHECK (company IS NULL OR char_length(company) <= 120),
  CONSTRAINT leads_role_length CHECK (role IS NULL OR char_length(role) <= 80),
  CONSTRAINT leads_spend_band_allowed CHECK (
    monthly_spend_band IS NULL
    OR monthly_spend_band IN ('under_1k', '1k_10k', '10k_50k', '50k_plus', 'prefer_not_to_say')
  ),
  CONSTRAINT leads_report_id_format CHECK (
    report_id IS NULL OR report_id ~ '^[A-Za-z0-9_-]{16,40}$'
  )
);

-- Enforce deduplication by normalized lowercase email address
CREATE UNIQUE INDEX IF NOT EXISTS leads_email_unique_idx ON public.leads (email);
CREATE INDEX IF NOT EXISTS leads_created_at_idx ON public.leads (created_at DESC);

CREATE TABLE IF NOT EXISTS public.public_reports (
  id TEXT PRIMARY KEY,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT public_reports_id_format CHECK (id ~ '^[A-Za-z0-9_-]{16,40}$'),
  CONSTRAINT public_reports_payload_object CHECK (jsonb_typeof(payload) = 'object')
);

CREATE INDEX IF NOT EXISTS public_reports_created_at_idx ON public.public_reports (created_at DESC);

-- Enable Row-Level Security with ZERO anonymous or public policies
ALTER TABLE public.leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.public_reports ENABLE ROW LEVEL SECURITY;

-- Explicitly revoke direct client-role privileges as defense-in-depth
REVOKE ALL ON TABLE public.leads FROM anon, authenticated;
REVOKE ALL ON TABLE public.public_reports FROM anon, authenticated;
