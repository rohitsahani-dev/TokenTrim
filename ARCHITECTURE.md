# Architecture — TokenTrim

**TokenTrim** (*Free LLM Cost Optimizer by Meterline — Cut AI costs. Keep performance.*) is a full-stack TypeScript SaaS application built on React 19, Vite 8, Tailwind CSS, Express 5, Zod, and Supabase PostgreSQL.

## System Topology

```text
Browser (React 19 SPA)
  ├─ Local deterministic engine (src/lib/costEngine.ts, src/lib/usageReconciliation.ts)
  ├─ Browser Auth (in-memory session only — never localStorage JWTs)
  ├─ Public views: Overview, Workloads, Optimization, Model Catalog,
  │                Reports, Cost Simulator, Token Inspector, API Gateways,
  │                Provider Connections, Account & Security, Settings
  └─ Share route: /r/:reportId (allowlisted snapshot, SSR OG/Twitter meta)
          │
          ▼ HTTPS (JSON API + security headers + strict CORS)
Express 5 Backend (server.ts -> server/app.ts)
  ├─ Public & guarded endpoints:
  │    GET  /api/health
  │    GET  /api/ready
  │    GET  /api/storage-status
  │    GET  /api/providers/capabilities
  │    POST /api/workloads/extract      (Gemini API + rate limit + $5/day UTC budget)
  │    POST /api/leads                  (duplicate guard + rate limit)
  │    POST /api/reports                (strict Zod + allowlist + 128-bit ID)
  │    GET  /api/reports/:reportId      (allowlisted public snapshot)
  ├─ Authenticated multi-tenant endpoints (Bearer JWT verified via Supabase Auth):
  │    GET/POST /api/workspaces
  │    POST     /api/connections/verify
  │    GET/POST /api/workspaces/:workspaceId/connections
  │    DELETE   /api/workspaces/:workspaceId/connections/:connectionId
  │    POST     /api/workspaces/:workspaceId/connections/:connectionId/sync
  │    GET      /api/workspaces/:workspaceId/connections/:connectionId/sync-runs
  │    GET      /api/workspaces/:workspaceId/usage/summary
  └─ Internal scheduler endpoint (timing-safe INTERNAL_SYNC_SECRET):
       POST /api/internal/sync-tick
          │
          ├──► AES-256-GCM Envelope Encryption (server/crypto.ts)
          │      DEK wrapped by versioned KEK (TOKENTRIM_ENCRYPTION_KEY)
          ├──► Official Provider Connectors (server/connectors/*, SSRF host allowlist)
          │      5 API connectors: OpenAI Admin | Anthropic Admin | Google Gemini (BigQuery spec)
          │                        Mistral Enterprise | DeepSeek (balance-only)
          │      Catalog-only (no live usage connector): Fireworks AI / Together AI legacy entries
          └──► Supabase PostgreSQL (supabase/schema.sql + migrations/002_*.sql)
                 RLS enabled on all tables; REVOKE ALL on secrets, rate limits & budget
```

## Hybrid Usage Intelligence Separation

TokenTrim enforces strict separation between four financial concepts so costs are never double-counted or fabricated:

1. **Actual Provider-Reported Spend (`provider_cost_buckets`)**: Dollars returned directly by official billing/cost APIs (OpenAI `/v1/organization/costs`, Anthropic `/cost_report`, Mistral Enterprise monthly totals). Non-USD currencies (e.g. `EUR`) are stored verbatim and **never** converted using guessed FX rates.
2. **Calculated Estimated Spend (`provider_usage_buckets` & `workloads`)**: Deterministic USD math computed by `src/lib/costEngine.ts` against `src/data/modelCatalog.ts`. Missing pricing or token fields remain `null` — never coerced to `0`.
3. **Hypothetical Optimized Spend**: Modeled projection applying caching, batch, execution modes, and eligible alternatives.
4. **Verified Realized Savings**: Computed **only** when two comparable actual-cost periods exist with positive token volume in both periods.

Manual and AI-extracted workloads whose provider/model overlaps an active connected provider scope are automatically classified as `shadow_linked` during reconciliation (`src/lib/usageReconciliation.ts`).

## Core Data Flows

### Deterministic Cost Engine (`src/lib/costEngine.ts`)
1. Workload inputs (`provider`, `currentModel`, `monthlyRequests`, `avgInputTokens`, `avgOutputTokens`, `cacheablePrefixShare`, `batchEligibleShare`, `qualityRequirement`) are validated by Zod (`src/lib/workloadValidation.ts`).
2. `src/data/modelCatalog.ts` resolves the exact catalog entry (`26` entries across 6 primary providers plus Together AI legacy). Deprecated/unknown models are flagged without silent substitution.
3. Baseline monthly USD cost is computed deterministically from uncached input and output token rates; missing pricing/token fields stay `null`.
4. Optimization levers (prompt caching with break-even check, batch discounts, execution-mode adjustments, and cost-only model alternatives meeting context/output/quality constraints) are evaluated without double-counting overlapping discounts.

### AI-Assisted Workload Extraction (`POST /api/workloads/extract`)
1. Express checks body size (`<= 32kb`), Zod input bounds (`10–2,000` chars), and per-IP rate limit (`15 req/min`, `429 AI_RATE_LIMITED`).
2. `server/workloadExtractHandler.ts` verifies `GEMINI_API_KEY` (`503 AI_NOT_CONFIGURED` if missing), then reserves **`$0.05` (`50,000` microdollars)** against `AI_DAILY_BUDGET_USD` (default `$5.00/day` UTC):
   - When `supabaseClient` is configured: calls PostgreSQL RPC `reserve_ai_budget` via `tryReservePersistentAiBudget`. Exhaustion returns `503 AI_BUDGET_EXHAUSTED`; RPC/DB failure returns `503 AI_BUDGET_UNAVAILABLE` (fail-closed).
   - When `supabaseClient` is unconfigured in `NODE_ENV=production`: fails closed with `503 AI_BUDGET_UNAVAILABLE` (never falls back to process memory).
   - When `supabaseClient` is unconfigured in non-production (`dev`/`test`): falls back to process-local `DailyBudgetGuard`.
3. Calls `@google/genai` (`gemini-helium`, `store: false`, `automatic_continuation: false`, `thinking_level: 'low'`, `max_output_tokens: 4096`, `25s` timeout).
4. Settles via `settleAsync(usage)` (charging the full `$0.05` reservation if usage metadata is missing/incomplete) or releases idempotently via `releaseAsync()` on upstream error/timeout.
5. Parses and validates untrusted JSON with Zod, matches models deterministically against `MODEL_CATALOG`, leaves omitted numeric fields `null`, and returns an editable draft that requires explicit user confirmation before saving.

## Security Controls

- **Envelope encryption (`server/crypto.ts`)**: Per-record random 256-bit DEK encrypts each credential with AES-256-GCM; master KEK wraps the DEK with key-version tracking and `rewrapEnvelopeDek()` rotation support.
- **Zero client secrets**: `provider_connection_secrets`, `api_rate_limits`, and `ai_daily_budget_ledger` have `REVOKE ALL` from `anon` and `authenticated`. Only masked fingerprints (`••••1234`) leave the backend.
- **SSRF protection (`server/connectors/types.ts`)**: `fetchOfficialJson` enforces HTTPS and exact hostname allowlists per provider.
- **Multi-instance rate & budget guards (`server/persistentGuards.ts`)**: Hardened `SECURITY DEFINER` PostgreSQL RPCs (`SET search_path = public, pg_temp`) enforce fixed-window rate limits (`check_and_increment_rate_limit`, with temporary local fallback if unconfigured or unreachable) and the atomic `AI_DAILY_BUDGET_USD` UTC AI budget (`reserve_ai_budget`, `settle_ai_budget`, `release_ai_budget`, failing closed with `503 AI_BUDGET_UNAVAILABLE` in production or on RPC error).
- **HTTP hardening (`server/securityHeaders.ts`)**: `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `COOP`, production `HSTS`, and strict non-wildcard origin CORS.
- **Graceful shutdown (`server.ts`)**: Handles `SIGTERM` / `SIGINT` with a bounded 10s drain window.
