# Build Log — TokenTrim

> **AI Coding Assistance Disclosure:** Development of TokenTrim used AI coding assistance (Google AI Studio Build / coding agent) for architecture planning, TypeScript/React/Express implementation, Zod schema validation, automated test authoring, security auditing, and documentation drafts. All final runtime decisions, Supabase configuration, live provider keys, real clock hours, customer interviews, and personal retrospective reflections require human verification and ownership.

---

## Day 1 — 2026-12-16

**Hours worked:** 2

**Shipped today:**
- Created the TokenTrim project using React, TypeScript, and Vite.
- Installed the initial project dependencies.
- Configured Tailwind CSS.
- Created the initial dashboard interface.
- Organized the source code into project folders.
- Initialized Git and pushed the first commit to GitHub.
- Added `.gitignore` to exclude dependencies, build output, and environment files.

**Learned:**
- How to initialize and configure a React + TypeScript project with Vite.
- How to prepare a project for version control.
- Why environment files and dependencies should be excluded from Git commits.

**Stuck on:**
- Encountered Windows PowerShell execution-policy issues when running npm commands.
- Had difficulty starting the local development server.
- Worked through the initial project setup and Git configuration.

**Tomorrow:**
- Build the workload input system.
- Define the workload data structure.
- Start implementing the deterministic LLM cost calculation engine.

---

## Day 2 — 2026-12-17

**Hours worked:** [TODO: Confirm actual clock hours worked — not tracked in workspace]

**Shipped today:**
- **Structured workload CRUD (`src/types/workload.ts`, `src/lib/workloadValidation.ts`, `src/lib/workloadStorage.ts`):** Built the workload domain model with stable unique IDs and all 10 required workload fields, Zod validation schemas, pure CRUD helpers, and resilient browser `localStorage` persistence.
- **Accessible workload management UI (`src/components/WorkloadModal.tsx`, `src/components/WorkloadsTable.tsx`, `src/App.tsx`):** Implemented Add/Edit modals with accessible labels, row-level Edit and confirmation-guarded Delete dialogs, and empty-state handling.
- **Verified model catalog & pricing foundation (`src/types/modelCatalog.ts`, `src/data/modelCatalog.ts`):** Built the 26-entry provenance-backed model catalog covering 6 primary providers (OpenAI, Anthropic, Google Gemini, Mistral, DeepSeek, Fireworks AI) plus Together AI legacy compatibility, using explicit discriminated pricing statuses (`priced`, `zero_price`, `not_supported`, `not_documented`, `not_verified`).
- **Pricing & tier documentation (`PRICING_SOURCES.md`, `MODEL_TIERS.md`):** Documented pricing source URLs, effective schedules, lifecycle blocks, and isolated benchmark attribution.
- **Milestone 1 & 2 verification:** 33 tests passing at Milestone 2 close (`16` workload CRUD/validation + `17` catalog integrity), clean `tsc -b && vite build`, and clean `oxlint`.

**Learned:**
- Separating `TaskType`, `CatalogTaskCategory`, lifecycle status, and uncalibrated benchmark evidence prevents silent category drift and unsafe substitutions.
- Discriminated unions prevent unknown or undocumented pricing values from being silently coerced to `$0`.
- Provider pricing varies across context cliffs, UTC peak/off-peak schedules, cache storage billing, and regional multipliers.

**Stuck on:**
- Cost engine calculations and optimization levers were not yet implemented at Milestone 2 close.
- No `.git` metadata exists inside this AI Studio container, so commits and pushes cannot be verified from inside the workspace.

**Tomorrow:**
- Implement the deterministic LLM cost calculation engine, pricing status propagation, execution-mode rules, and portfolio breakdown.

---

## Day 3 — [TODO: Confirm exact date if different from 2026-12-18]

**Hours worked:** [TODO: Confirm actual clock hours worked — not tracked in workspace]

**Shipped today:**
- **Deterministic cost engine (`src/lib/costEngine.ts`, `src/lib/costEngine.test.ts`):** Implemented monthly baseline calculations, prefix caching break-even checks, batch discounts, execution-mode isolation (Batch vs. Spot vs. Flex), context/output limit checks, and cost-only alternative comparisons with 25 unit tests.
- **Dashboard views (`Optimization`, `Cost Simulator`, `Token Inspector`, `Model Catalog`, `Reports`, `Audit Report`, `API Gateways`, `Settings`):** Wired interactive portfolio visualizations and deterministic simulator controls to the cost engine.

**Learned:**
- Keeping Spot and Flex discounts isolated from `batchEligibleShare` avoids silently inflating savings claims on providers without dedicated batch APIs.
- Propagating missing pricing/assumption states explicitly keeps partial portfolios honest.

**Stuck on:**
- Needed safe plain-English workload intake without letting LLM responses overwrite deterministic calculations or invent missing numbers.

**Tomorrow:**
- Build server-side AI workload extraction, abuse protection, lead capture, and public shareable report links.

---

## Day 4 — [TODO: Confirm exact date if different from 2026-12-19]

**Hours worked:** [TODO: Confirm actual clock hours worked — not tracked in workspace]

**Shipped today:**
- **AI-assisted workload intake (`POST /api/workloads/extract`, `src/lib/workloadIntake.ts`, `server/workloadExtractHandler.ts`):** Added `gemini-helium` extraction with strict anti-fabrication system prompt, JSON schema enforcement, Zod validation, catalog model matching, and guaranteed manual fallback.
- **Abuse protection (`server/abuseProtection.ts`):** Implemented 15 req/min/IP rate limiting (`AI_RATE_LIMITED`) and a `$5.00/day` UTC spending cap with `$0.05` upfront worst-case reservations (auditing worst-case UTF-8 input + 4,096 output tokens at `$0.046632 > $0.04`).
- **Lead capture & public shareable reports (`server/leadsHandler.ts`, `server/reportsHandler.ts`, `server/persistence.ts`, `supabase/schema.sql`):** Added duplicate-protected lead storage, unguessable 128-bit `/r/:reportId` public snapshots, strict allowlist projection excluding private lead fields, and SSR Open Graph / Twitter metadata injection.

**Learned:**
- A `$0.04` per-request budget reservation was insufficient for worst-case 3-byte UTF-8 input plus `4,096` output/thinking tokens; increasing the upfront reserve to `$0.05` guarantees bounded spend.
- Server-side allowlist projection (`projectPublicReportRecord`) prevents private lead metadata from leaking into public report JSON or HTML metadata.

**Stuck on:**
- Multi-instance horizontal deployments require shared PostgreSQL state instead of per-process in-memory rate limits and budget counters.

**Tomorrow:**
- Polish bar-chart visualizations and extend TokenTrim with Hybrid Usage Intelligence architecture and official provider connectors.

---

## Day 5 — [TODO: Confirm exact date if different from 2026-12-19/20]

**Hours worked:** [TODO: Confirm actual clock hours worked — not tracked in workspace]

**Shipped today:**
- **Custom Canvas Particle Charts (`src/components/ParticleSpendChart.tsx`, `src/components/ParticleBarChart.tsx`, `src/components/particleChartLayout.ts`, `src/components/usePrefersReducedMotion.ts`):** Implemented zero-dependency canvas particle bar charts and smooth animated Recharts standard bars across Overview, Token Inspector, and Reports with keyboard accessibility and `prefers-reduced-motion` support.
- **Hybrid Usage Intelligence architecture & connectors (`src/types/usageIntelligence.ts`, `src/lib/usageReconciliation.ts`, `server/crypto.ts`, `server/connectors/*`, `server/syncEngine.ts`, `server/auth.ts`, `server/connectionsHandler.ts`):** Built normalized actual-vs-estimated reconciliation, AES-256-GCM envelope encryption with DEK rotation, SSRF-safe official connectors (OpenAI, Anthropic, Mistral Enterprise, DeepSeek balance-only, Google Gemini BigQuery spec), 401/403 circuit breaker, Supabase Auth JWT middleware, security headers, strict non-wildcard CORS, `/api/health`, `/api/ready`, and graceful shutdown.
- **Provider Connections & Account & Security UI:** Added responsive desktop/mobile views (`ProviderConnectionsView.tsx`, `AccountSecurityView.tsx`) with stacked mobile capability cards and zero fake login/connection states.

**Learned:**
- Official AI provider billing APIs vary wildly: OpenAI/Anthropic return usage & USD costs (cents vs. string/number dollars), Mistral Enterprise preserves EUR monthly totals, Google AI Studio keys have no billing REST API (BigQuery export required), and DeepSeek exposes balance only.
- Caught and fixed an inverted `(provider, rawModelId)` argument order in `getCatalogEntryByModelId` inside the OpenAI and Anthropic connectors during TypeScript compilation.

**Stuck on:**
- Live provider API syncs, live GCP BigQuery SQL queries, and live Supabase Auth sign-in remain unverified in this container without customer credentials.

**Tomorrow:**
- Remediate documentation audit findings, wire the persistent PostgreSQL AI budget guard directly into `/api/workloads/extract`, and run full verification.

---

## Day 6 — 2026-12-20

**Hours worked:** [TODO: Confirm actual clock hours worked — not tracked in workspace]

**Shipped today:**
- **Secret sanitization (`.env.example`):** Removed a live-looking `SUPABASE_SERVICE_ROLE_KEY` placeholder (rotation required in Supabase Dashboard) and sanitized all docs.
- **Persistent PostgreSQL AI budget-guard wiring (`server/persistentGuards.ts`, `server/workloadExtractHandler.ts`, `server/app.ts`, `supabase/migrations/002_hybrid_usage_intelligence.sql`):**
  - Hardened all four `SECURITY DEFINER` RPCs with `SET search_path = public, pg_temp` and positive-parameter checks.
  - Upgraded `tryReservePersistentAiBudget` to distinguish `'reserved' | 'exhausted' | 'unavailable'` instead of swallowing DB errors as budget exhaustion, made `settleAsync`/`releaseAsync` awaitable, and wired `AI_DAILY_BUDGET_USD` env parsing with safe defaults.
  - Wired persistent reservation directly into `POST /api/workloads/extract`, failing closed with HTTP `503 AI_BUDGET_UNAVAILABLE` in production whenever no persistent Supabase client or RPC is available (never silently falling back to in-memory counters in production).
  - Added `server/persistentBudgetGuard.test.ts` covering concurrent reservations, settlement, missing-usage conservative charging, failure release, UTC day rollover, RPC failure handling, and fail-closed production mode.
- **Credex documentation audit remediation:** Created `DEVLOG.md`, separated `BUILD_LOG.md` entries, fixed code-vs-docs contradictions across `README.md`, `ARCHITECTURE.md`, `TESTS.md`, and `UNIT_ECONOMICS.md`, expanded `GTM.md`, `LANDING_COPY.md`, and `METRICS.md`, and converted `RETRO.md` into an honest outline marking where personal reflections are required.
- **Deployment & CI artifacts:** Maintained `Dockerfile`, `.dockerignore`, `.github/workflows/ci.yml`, and `DEPLOYMENT.md`.

**Learned:**
- Returning `reservation: null` on RPC errors masks infrastructure/migration outages as `AI_BUDGET_EXHAUSTED`; explicit discriminated statuses prevent silent failure modes.
- Documented env vars (`AI_DAILY_BUDGET_USD`) must be wired in code and tested immediately so docs and runtime never drift.

**Stuck on:**
- External items requiring user action: rotating the previously exposed `SUPABASE_SERVICE_ROLE_KEY`, applying `supabase/migrations/002_hybrid_usage_intelligence.sql`, supplying real clock hours, conducting 3 real customer interviews (`CUSTOMER_CONVERSATIONS.md`), writing personal `RETRO.md` answers, and verifying live deployment + Lighthouse externally.

**Tomorrow:**
- Complete remaining user inputs (hours, customer interviews, personal retro answers), apply migration 002 to Supabase, verify live `/api/ready`, run Lighthouse on the deployed HTTPS URL, and finalize submission.
