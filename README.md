# TokenTrim — Free LLM Cost Optimizer by Meterline

TokenTrim is a deterministic LLM cost-modeling and workload optimization dashboard built with React, TypeScript, Vite, Tailwind CSS, Zod, and an Express API backend for AI-assisted natural-language workload intake.

---

## Features

- **Deterministic Cost Engine (`src/lib/costEngine.ts`):** Computes monthly baseline spend, prompt caching break-even economics, batch discounts, execution-mode adjustments, context/output limit checks, and cost-only alternative model comparisons against a provenance-backed model catalog (`src/data/modelCatalog.ts`).
- **Workload CRUD & Local Persistence:** Create, edit, filter, inspect, and delete LLM workloads with Zod validation and `localStorage` persistence.
- **AI-Assisted Workload Intake (`POST /api/workloads/extract`):** Converts plain-English workload descriptions into an editable draft using Gemini (`gemini-helium` via `@google/genai`), validates untrusted AI JSON with Zod, matches models deterministically against `MODEL_CATALOG`, flags missing or uncertain fields without guessing values, and requires explicit user confirmation before saving.
- **Manual Fallback Guarantee:** Manual workload creation works independently at all times, even when `GEMINI_API_KEY` is unconfigured or the AI provider fails.
- **Lead Capture (`POST /api/leads`):** Captures optimization follow-up requests (`email` required; optional `company`, `role`, `monthlySpendBand`) alongside a clear privacy notice (used solely for follow-up; no marketing consent implied without separate opt-in), duplicate email prevention (`409 DUPLICATE_LEAD`), and live storage-status visibility.
- **Public Shareable Reports (`/r/:reportId`, `POST /api/reports`, `GET /api/reports/:reportId`):** Generates unguessable 128-bit URL-safe public report links backed by server persistence, strict allowlist projection (`projectPublicReportRecord`) that never exposes lead or internal fields, and server-side Open Graph / Twitter metadata injection.
- **Hybrid Usage Intelligence & Provider Connections:** Verified official read-only connectors for OpenAI Admin, Anthropic Admin, Mistral Enterprise, DeepSeek (balance-only), and Google Gemini (GCP Cloud Billing BigQuery spec), with strict separation of actual provider-reported dollars from calculated estimates, non-USD isolation, shadow-link deduplication, AES-256-GCM envelope encryption, real Supabase Auth JWT verification, and persistent PostgreSQL RPC rate-limit/budget guards.
- **Deployment & Architecture Docs:** See [`ARCHITECTURE.md`](./ARCHITECTURE.md) and [`DEPLOYMENT.md`](./DEPLOYMENT.md) for Cloud Run Docker deployment (`Dockerfile`), `/api/health` and `/api/ready` probes, graceful shutdown, secret rotation, and scheduled `/api/internal/sync-tick`.

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4, Recharts 3, Lucide React, HTML Canvas particle charts (zero extra dependencies)
- **Backend:** Express 5 (`server.ts` / `server/app.ts`), Node.js `>= 22.0.0`, Zod 4
- **AI & Data:** `@google/genai` (`gemini-helium`), `@supabase/supabase-js` (PostgreSQL + RLS + Supabase Auth)
- **Testing & Quality:** Vitest 5 (`jsdom`, Testing Library), Oxlint

## Quick Start (Fresh Clone)

```bash
npm install
cp .env.example .env   # Fill in only the variables needed for your mode
npm run dev            # Express API + Vite SPA on http://localhost:3000
```

For production containers, see [`Dockerfile`](./Dockerfile) (multi-stage `node:22-alpine`, non-root `USER node`, `HEALTHCHECK` against `/api/health`, `CMD ["node", "server.ts"]`). Note: when deploying with `NODE_ENV=production`, configure Supabase credentials and apply both SQL files before calling `/api/workloads/extract`, `/api/leads`, or `/api/reports`.

---

## Hosting Architecture & Requirements

### Target Hosting Environment
TokenTrim runs as a **persistent Node.js full-stack application** (`server.ts` using Express 5 + Vite middleware in development and static `dist/` serving + SPA fallback in production), matching Node.js 22+ container platforms such as **Google Cloud Run** / **AI Studio runtime**, Railway, Render, or Fly.io.

- **Important:** Do **not** deploy TokenTrim as a static-only site (e.g., plain GitHub Pages or static S3) if you want `/api/*` endpoints or `/r/:reportId` server metadata active—static hosts cannot execute Express routes or protect `GEMINI_API_KEY` and `SUPABASE_SERVICE_ROLE_KEY`. On serverless-only platforms (such as Vercel), API handlers would need to be adapted into platform serverless functions.
- **Node.js Version:** Node.js `>= 22.0.0` (verified on `v22.24.0`).

---

## Environment Variables & Database Setup

See `.env.example`:

| Variable | Scope | Required | Description |
|---|---|---|---|
| `GEMINI_API_KEY` | **Server-only** | Optional (required for AI intake) | Google Gemini API key read exclusively on the server via `process.env.GEMINI_API_KEY`. **Never** expose it via `VITE_*` variables or client bundles. |
| `AI_DAILY_BUDGET_USD` | **Server-only** | Optional (default `5.00`) | Daily UTC budget cap (USD) enforced on `POST /api/workloads/extract` (positive finite number, safety-capped at `1000`). |
| `SUPABASE_URL` | **Server-only** | Required in production | Supabase project URL for server-side persistence, rate limits, and AI budget ledger. |
| `SUPABASE_SERVICE_ROLE_KEY` | **Server-only** | Required in production | Supabase service-role secret read exclusively on the server. **Never** prefix with `VITE_*` or ship to browser code. |
| `VITE_SUPABASE_URL` | Client-safe | Optional (for Auth UI) | Public Supabase project URL used for browser-side Supabase Auth sign-in. |
| `VITE_SUPABASE_ANON_KEY` | Client-safe | Optional (for Auth UI) | Public Supabase anon/publishable key only. **Never** place the service-role key here. |
| `TOKENTRIM_ENCRYPTION_KEY` | **Server-only** | Required for saved provider keys | 32-byte base64 master KEK for AES-256-GCM envelope encryption of stored provider credentials. |
| `TOKENTRIM_ENCRYPTION_KEY_VERSION` | **Server-only** | Optional (default `v1`) | Key version identifier stored alongside wrapped DEKs for zero-downtime key rotation. |
| `TOKENTRIM_PREVIOUS_ENCRYPTION_KEYS` | **Server-only** | Optional | Comma-separated previous master keys (`version:base64key,...`) used to decrypt existing envelopes during rotation. |
| `INTERNAL_SYNC_SECRET` | **Server-only** | Required for `/api/internal/sync-tick` | Shared secret verified in constant time for scheduled provider usage syncs. |
| `ALLOWED_ORIGINS` | **Server-only** | Optional | Comma-separated browser origins allowed by strict non-wildcard CORS (same-origin is always allowed). |
| `PORT` | **Server-only** | Optional (default `3000`) | Listening port for standalone Node hosts. |

### Supabase Schema, Migrations & Row-Level Security (RLS)
1. Apply [`supabase/schema.sql`](./supabase/schema.sql) in the Supabase SQL Editor to create `public.leads` and `public.public_reports`.
2. Apply [`supabase/migrations/002_hybrid_usage_intelligence.sql`](./supabase/migrations/002_hybrid_usage_intelligence.sql) to create workspaces, provider connections, encrypted credential storage, normalized usage/cost buckets, `api_rate_limits`, `ai_daily_budget_ledger`, and the hardened `SECURITY DEFINER` RPCs (`SET search_path = public, pg_temp`).
3. **RLS & Access Control:** RLS is enabled on all tables. `public.leads`, `public.public_reports`, `provider_connection_secrets`, `api_rate_limits`, and `ai_daily_budget_ledger` have `REVOKE ALL ... FROM anon, authenticated`. All privileged reads and writes run exclusively through the Express backend using `SUPABASE_SERVICE_ROLE_KEY` (`persistSession: false`).
4. **Storage Modes (`GET /api/storage-status`):**
   - `supabase`: `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are set (persistent PostgreSQL).
   - `memory_dev_only`: Unconfigured in non-production (`NODE_ENV !== 'production'`); data stays in Node process memory only and clears on restart.
   - `unconfigured_production`: Unconfigured when `NODE_ENV=production`; lead, public report, and AI extraction budget APIs fail closed with HTTP `503` (`DB_NOT_CONFIGURED` / `AI_BUDGET_UNAVAILABLE`).

---

## API Limitations & Guardrails

### AI Workload Extraction (`POST /api/workloads/extract`)
- **Model:** `gemini-helium` via `@google/genai` (`ai.interactions.create`, `store: false`, `automatic_continuation: false`, `generation_config: { thinking_level: 'low', max_output_tokens: 4096 }`)
- **Input Limits:** Request body max `32kb`; plain-English `description` must be `10–2,000` characters.
- **Per-IP Rate Limit:** Enforces up to **15 requests per 60-second sliding window per client IP** exclusively on `POST /api/workloads/extract` (other routes are unaffected). Exceeding the limit returns HTTP `429` (`AI_RATE_LIMITED`) with a JSON error and `Retry-After` header.
- **Daily AI Budget Guard (`AI_DAILY_BUDGET_USD`, default `$5.00/day` UTC):**
  - Uses documented `gemini-helium` paid-tier rates (`$1.50/1M` uncached input, `$0.075/1M` cached input, `$7.50/1M` output including thinking/reasoning tokens).
  - Reserves **`$0.05` (`50,000` microdollars)** atomically before each Gemini request—covering worst-case uncached input (`1,547` system prompt bytes + `2,561` JSON schema bytes + `6,000` max 3-byte UTF-8 user bytes + `500` framing tokens = `10,608` tokens -> `$0.015912`) plus `4,096` combined output/thinking tokens (`$0.030720`), totaling **`$0.046632`** (verified to show `$0.04` was insufficient)—so neither concurrent requests nor bounded settlement can exceed the daily cap.
  - Settles using `interaction.usage` metadata when returned; if usage metadata is missing or incomplete, charges the full `$0.05` reservation (never assuming a call was free). Releases the reservation if the upstream Gemini request errors or times out.
  - Rejects new extraction requests with HTTP `503` (`AI_BUDGET_EXHAUSTED`) once the cap is reached, and resets automatically at `00:00:00 UTC`.
  - When Supabase is configured, reservations execute atomically through PostgreSQL RPCs (`reserve_ai_budget`, `settle_ai_budget`, `release_ai_budget`) via `server/persistentGuards.ts`, shared across replicas and restarts. If the RPC or database is unreachable, or if Supabase is unconfigured in `NODE_ENV=production`, extraction fails closed with HTTP `503` (`AI_BUDGET_UNAVAILABLE`) instead of falling back to process memory.
- **Timeout:** Upstream Gemini requests time out after `25s` and return `502 AI_PROVIDER_ERROR` so callers can switch immediately to manual entry.
- **Anti-Fabrication Policy:** Omitted metrics (`monthlyRequests`, `avgInputTokens`, `avgOutputTokens`, `cacheablePrefixShare`, `batchEligibleShare`, `qualityRequirement`, etc.) are left `null`/empty rather than guessed, and unknown/deprecated models are flagged rather than silently replaced.
- **Prompt & Schema Details:** See [`PROMPTS.md`](./PROMPTS.md).

### Lead Capture & Shareable Reports Guardrails
- **Lead Submissions (`POST /api/leads`):** Request body max `8kb`; `10` requests per `15 minutes` per IP (`429 RATE_LIMITED`); normalized case-insensitive email uniqueness (`409 DUPLICATE_LEAD`).
- **Report Creation (`POST /api/reports`):** Request body max `32kb`; `15` requests per `60 seconds` per IP (`429 RATE_LIMITED`); strict `.strict()` Zod schema and allowlist sanitizer; generates 128-bit `crypto.randomBytes(16).toString('base64url')` IDs.
- **Report Reads (`GET /api/reports/:reportId` & `/r/:reportId`):** `60` requests per `60 seconds` per IP (`429 RATE_LIMITED`); returns only allowlisted report fields (`projectPublicReportRecord`), never lead details or database metadata; escapes all values injected into Open Graph and Twitter HTML meta tags.

### Privacy & Data Retention Policy
- **Leads (`public.leads`):** Email addresses are collected solely to respond to the user's explicit optimization follow-up request. Submitting a lead does **not** grant marketing or newsletter consent without a separate opt-in.
- **Public Reports (`public.public_reports`):** Public snapshots contain workload cost summaries only (no email, company, role, lead ID, or internal database fields). Anyone holding the unguessable `/r/:reportId` URL can view the snapshot.
- **Retention & Deletion:** **No automated deletion or scheduled expiry job is currently implemented.** Leads and public reports remain stored in Supabase PostgreSQL until manually deleted or purged on request via Supabase SQL / administrative access. (In `memory_dev_only` mode, records are ephemeral and cleared when the server process stops.)

### Persistence & Multi-Instance Enforcement
- **AI Daily Budget (`POST /api/workloads/extract`):** Backed by PostgreSQL RPCs (`reserve_ai_budget`, `settle_ai_budget`, `release_ai_budget`) across all replicas whenever Supabase is configured. In `NODE_ENV=production` without Supabase—or whenever the RPC fails/migration `002` is missing—requests fail closed with HTTP `503 AI_BUDGET_UNAVAILABLE` (no silent fallback to memory). Process-local `DailyBudgetGuard` is used only in non-production development/test runs without Supabase.
- **Per-IP Rate Limiters (`createPersistentRateLimiter`):** Backed by PostgreSQL RPC `check_and_increment_rate_limit` across replicas when Supabase is configured, with a local per-instance fallback only if Supabase is unconfigured or the RPC temporarily errors. Pair application limits with Google Cloud Billing Budgets and Gemini API quotas.

---

## Scripts & Verification

```bash
# Development (Express API + Vite SPA on port 3000)
npm run dev

# Type-check & production frontend bundle
npm run build

# Start production Node server (serves dist/ + /api/* + /r/:reportId)
NODE_ENV=production npm run start

# Run test suite (unit, API, UI, and env-gated Gemini integration)
npm run test:run

# Run Oxlint checks
npm run lint
```
