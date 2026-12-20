# Tests — TokenTrim

## Test Runner & Commands

- **Framework:** Vitest 5 (`vitest.config.ts`, `jsdom` environment, `@testing-library/react`, `@testing-library/jest-dom`)
- **Commands:**
  - `npm run test:run` — Run full test suite once
  - `npm run test` — Run tests in watch mode
  - `npm run build` — Run TypeScript checks (`tsc -b`) and Vite production build
  - `npm run lint` — Run Oxlint checks

## Latest Verified Suite Snapshot

- **Test files:** `17` total (`16` passed, `1` skipped env-gated live Gemini test)
- **Test cases:** `126` total (`125` passed, `1` skipped)

| Suite File | Tests | Focus |
|---|---:|---|
| `src/lib/costEngine.test.ts` | 25 | Deterministic cost math, caching break-even, batch discounts, execution modes, no double-counting of overlapping optimizations, context limits, and alternative comparisons |
| `src/data/modelCatalog.test.ts` | 17 | Model catalog schema (`26` entries), pricing provenance, lifecycle blocks, and tier invariants |
| `src/lib/workloadValidation.test.ts` | 12 | Valid/invalid workload schemas, negative/out-of-range rejections, edit/delete invariants, and `localStorage` persistence/empty-array/corrupted-JSON handling |
| `server/hybridSecurityAndConnectors.test.ts` | 9 | AES-256-GCM envelope encrypt/decrypt/rotate, constant-time secret comparison, SSRF host allowlist, 5 provider connectors (OpenAI, Anthropic, Mistral, DeepSeek, Google Gemini), sync engine 429 retry / 401 circuit breaker, `/api/health`, `/api/ready`, strict CORS, security headers, auth gates, and internal sync secret guard |
| `server/abuseProtection.test.ts` | 8 | Per-IP sliding-window rate limiter (`AI_RATE_LIMITED`), `$0.05` upfront worst-case budget reservation (`$0.046632` verified math), concurrent budget cap serialization, conservative missing-usage settlement, UTC midnight rollover, and error release |
| `server/persistentBudgetGuard.test.ts` | 7 | `AI_DAILY_BUDGET_USD` env parsing and ceiling, atomic concurrent RPC reservations, actual vs conservative missing-usage settlement, idempotent release, UTC day separation, RPC error -> `unavailable`, production fail-closed `503 AI_BUDGET_UNAVAILABLE`, and end-to-end `POST /api/workloads/extract` RPC calls |
| `server/workloadExtractHandler.test.ts` | 7 | AI intake request validation, malformed/invalid AI JSON rejection, model catalog matching, timeout handling, rate limits, daily budget cap, and manual fallback |
| `src/components/particleChartLayout.test.ts` | 7 | Shared particle chart layout geometry, bar height normalization, empty/zero-value safety, and responsive scaling |
| `server/leadsAndReports.test.ts` | 6 | Lead duplicate prevention (`409 DUPLICATE_LEAD`), public report `.strict()` allowlist sanitization, 128-bit ID entropy, and SSR Open Graph / Twitter metadata escaping |
| `src/components/ParticleSpendChart.test.tsx` | 6 | Overview/Reports/Token Inspector/Optimization particle chart modes, Standard bar animation, reduced-motion compliance, keyboard accessibility, and empty/unresolved handling |
| `src/lib/usageReconciliation.test.ts` | 6 | Idempotency seeds, duplicate bucket deduplication, shadow-linked overlap exclusion, non-USD isolation, realized savings prerequisites, and null/partial field preservation |
| `src/components/WorkloadCrud.test.tsx` | 5 | Workloads view navigation, form validation feedback, 10-field create/restore, edit persistence, and delete confirmation/empty state |
| `src/lib/workloadIntake.test.ts` | 4 | Client-side AI extraction Zod validation, anti-fabrication null preservation, model matching notices, and typed API error handling |
| `src/components/LeadAndShareFlow.test.tsx` | 2 | Primary Optimization lead capture with privacy notice and public report share workflow |
| `src/components/WorkloadAiIntake.test.tsx` | 2 | Editable AI draft review (explicit submit required) and manual creation fallback when AI fails or key is missing |
| `src/lib/leadAndReportSchemas.test.ts` | 2 | Lead and public report Zod schemas and strict allowlist field enforcement |
| `server/geminiIntegration.test.ts` | 1 (skipped) | Optional env-gated live Gemini API integration test (skipped automatically when `GEMINI_API_KEY` is unset) |

## What Is Still Missing / Not Verified in Automation

These checks require live credentials, external accounts, or manual browser audits outside Vitest:

- **Live Gemini API extraction (`server/geminiIntegration.test.ts`):** Skipped here because `GEMINI_API_KEY` is unset in this environment.
- **Live Supabase PostgreSQL execution:** Migration `002_hybrid_usage_intelligence.sql` RPC behavior (`reserve_ai_budget`, `settle_ai_budget`, `release_ai_budget`, `check_and_increment_rate_limit`) and RLS policies have unit/mock coverage in Vitest, not yet live end-to-end tests against a running Supabase instance.
- **Live provider API connectors:** OpenAI Admin, Anthropic Admin, Mistral Enterprise, DeepSeek balance, and Google Gemini BigQuery billing endpoints are tested with mocked responses only (no live customer keys stored in repo).
- **Multi-replica load & concurrency tests:** No automated multi-container stress test against a shared PostgreSQL instance has been run yet.
- **Penetration / security testing & Lighthouse audit:** No automated DAST scan, formal Lighthouse CI score report, or full screen-reader audit is committed.
