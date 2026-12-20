# Engineering Development Log — TokenTrim (`DEVLOG.md`)

> This document tracks **technical architecture decisions, implementation milestones, real bugs encountered, and their fixes** in chronological order. For daily structured progress logs (hours worked, learned, stuck on, tomorrow), see [`BUILD_LOG.md`](./BUILD_LOG.md).

---

## 1. Initial Project Setup (React 19 + Vite 8 + TypeScript 7 + Tailwind v4)

- **Decision:** Use a single full-stack Node 22 codebase (`server.ts` serving Express 5 API routes + Vite middleware in development and static `dist/` + SSR metadata injection in production) rather than splitting into separate frontend/backend repos.
- **Why:** Simplifies secret isolation (`GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `TOKENTRIM_ENCRYPTION_KEY`) and lets `/r/:reportId` serve server-rendered Open Graph / Twitter metadata without exposing private database rows.
- **Issue resolved:** Early local Windows PowerShell execution-policy friction documented on Day 1.
- **Status:** Implemented & verified locally.

## 2. Workload CRUD & Provenance-Backed Model Catalog

- **Decision:** Define strict runtime Zod validation boundaries (`src/lib/workloadValidation.ts`) and keep `MODEL_CATALOG` (`src/data/modelCatalog.ts`) purely declarative with explicit discriminated pricing statuses (`priced`, `zero_price`, `not_supported`, `not_documented`, `not_verified`).
- **Why:** Coercing missing or unverified pricing to `$0` silently corrupts optimization recommendations.
- **Scope:** 26 catalog entries across 6 primary providers (`openai`, `anthropic`, `google`, `mistral`, `deepseek`, `fireworks`) plus legacy `together` compatibility.
- **Status:** Implemented & tested (`12` validation + `5` CRUD DOM + `17` catalog invariant tests).

## 3. Deterministic Cost Engine & Execution-Mode Isolation

- **Decision:** Build `src/lib/costEngine.ts` as pure, side-effect-free TypeScript before introducing any AI features.
- **Key modeling choice:** Dedicated Batch API (`batchEligibleShare`), Fireworks `Spot` (preemptible), and `Flex` (queued slower) are modeled separately so non-batch modes never silently apply to `batchEligibleShare`, and unverified double-discounts (e.g., OpenAI caching + batch stacking) are blocked while verified stacking (Anthropic) is allowed.
- **Safety boundary:** Uncalibrated benchmark scores (`MODEL_TIERS.md`) permanently block automatic cross-model downgrades; `taskType: 'other'` maps to isolated `other_unclassified`.
- **Status:** Implemented & tested (`25` tests in `src/lib/costEngine.test.ts`).

## 4. AI Workload Extraction & Abuse Protection

- **Decision:** Use `gemini-helium` via `@google/genai` (`ai.interactions.create`, `store: false`, `automatic_continuation: false`, `thinking_level: 'low'`, `max_output_tokens: 4096`) with strict anti-fabrication system prompt (`src/lib/workloadIntake.ts`).
- **Bug caught during budget audit:** Initial `$0.04` per-request budget reservation was insufficient for worst-case uncached 3-byte UTF-8 user input (`6,000` bytes) + system prompt (`1,547` bytes) + JSON schema (`2,561` bytes) + `500` framing overhead (`10,608` tokens = `$0.015912`) + `4,096` output/thinking tokens (`$0.030720`), totaling **`$0.046632`**. Raised `DEFAULT_RESERVATION_MICRODOLLARS` to **`50,000` (`$0.05`)**.
- **Guardrail:** Missing/incomplete `interaction.usage` metadata conservatively charges the full `$0.05` reserve rather than assuming the call was free.
- **Status:** Implemented & tested (`workloadIntake.test.ts`, `workloadExtractHandler.test.ts`, `abuseProtection.test.ts`). Live Gemini test (`geminiIntegration.test.ts`) is env-gated and skipped when `GEMINI_API_KEY` is unset.

## 5. Supabase Persistence, Lead Capture & Public Shareable Reports

- **Decision:** Keep zero permissive `anon` or `authenticated` RLS policies on `public.leads` and `public.public_reports` (`supabase/schema.sql`), routing all access through Express with `SUPABASE_SERVICE_ROLE_KEY`.
- **Privacy safeguard:** `POST /api/reports` generates 128-bit `base64url` CSPRNG IDs and runs strict allowlist projection (`projectPublicReportRecord`) on both write and read so emails, companies, roles, lead IDs, and internal metadata can never leak into `/api/reports/:reportId` or `/r/:reportId` HTML meta tags.
- **Status:** Implemented & unit-tested (`leadsAndReports.test.ts`, `leadAndReportSchemas.test.ts`). Live Supabase connectivity reported `databaseReachable: false` on `/api/ready` inside this container — external DB verification pending.

## 6. Custom Particle Charts & Reduced-Motion Support

- **Decision:** Build a zero-dependency HTML5 Canvas particle bar chart (`ParticleSpendChart`, `ParticleBarChart`, `particleChartLayout`) rather than installing a paid React Bits Pro registry dependency or shadcn/ui.
- **Bugs fixed:**
  - `oxlint` warning `react(set-state-in-effect)` in `usePrefersReducedMotion.ts` -> rewritten using `useSyncExternalStore`.
  - Added smooth staggered entrance animations to standard Recharts bars while disabling animations under `prefers-reduced-motion`.
- **Status:** Implemented & tested (`particleChartLayout.test.ts`, `ParticleSpendChart.test.tsx`).

## 7. Hybrid Usage Intelligence, Security Hardening & Official Connectors

- **Decision:** Strictly separate `provider_cost_buckets` (actual reported USD; non-USD preserved verbatim without guessed FX rates), `provider_usage_buckets` (estimated tokens/cost), standalone manual/AI workloads (overlapping scopes automatically excluded as `shadow_linked`), and `verifiedRealizedSavingsUsd` (requires positive volume in two comparable actual-cost periods).
- **Bugs caught & fixed:**
  1. **Inverted catalog lookup arguments:** `server/connectors/openai.ts` and `server/connectors/anthropic.ts` called `getCatalogEntryByModelId(rawModelId, provider)` instead of `(provider, rawModelId)`, which would have caused every connected model to miss the catalog. Caught by `tsc -b` and fixed.
  2. **Secret hygiene:** `.env.example` previously contained a live-looking `SUPABASE_SERVICE_ROLE_KEY`; sanitized to empty placeholders and flagged for rotation.
  3. **`react(set-state-in-effect)` lint warnings:** `ProviderConnectionsView.tsx` triggered 2 warnings; moved async fetches directly into `useEffect` with cancellation flags.
  4. **Mobile table clipping (`390×844`):** `ProviderConnectionsView.tsx` clipped `ACTUAL COST` on narrow viewports; added stacked mobile cards below `md:`.
  5. **Persistent AI budget guard not wired (`Task 11`):** `tryReservePersistentAiBudget` existed in `server/persistentGuards.ts` but `server/workloadExtractHandler.ts` still instantiated in-memory `DailyBudgetGuard`, and RPC errors were swallowed as `exhausted`. Fixed by hardening `002_hybrid_usage_intelligence.sql` RPCs (`SET search_path = public, pg_temp`, positive-argument validation), returning `'reserved' | 'exhausted' | 'unavailable'`, wiring `AI_DAILY_BUDGET_USD`, making `settleAsync`/`releaseAsync` awaitable, forwarding `supabaseClient` from `server/app.ts`, and failing closed with `503 AI_BUDGET_UNAVAILABLE` in production without a persistent store.
  6. **Missing space typo:** Fixed `002_hybrid_usage_intelligence.sql.TokenTrim` in `AccountSecurityView.tsx`.
- **Status:** Implemented & verified via unit/contract/security tests, `oxlint`, `tsc -b && vite build`, and Playwright headless Chromium checks.

## 8. Planned / Unverified Items (Honest Status)

- **Live provider API syncs:** Contract-tested with mocked official responses; NOT verified against live OpenAI, Anthropic, Mistral Enterprise, or DeepSeek Admin keys.
- **Google Gemini BigQuery billing import:** Rejects raw AI Studio keys honestly and validates GCP service-account JSON shape; live BigQuery SQL execution is NOT yet implemented/verified.
- **Fireworks AI connector:** Covered in the pricing catalog (`MODEL_CATALOG`), manual/AI intake only (no usage/billing connector built).
- **External deployment & Lighthouse:** `Dockerfile`, `.dockerignore`, and `.github/workflows/ci.yml` exist; Cloud Run deployment, live `/api/ready` (`databaseReachable: true`), and Lighthouse CLI run are NOT verified from this container.
- **Git history:** No `.git` directory is present inside this container environment.
