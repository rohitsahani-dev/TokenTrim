# Metrics & Instrumentation Plan — TokenTrim

> **Status:** Proposed measurement framework — **no external analytics SDK is currently installed and 0 live production metrics have been measured yet**. Do not treat targets below as realized performance.

## North-Star Metric (Proposed)

**Monthly Workspaces With Verified Savings Opportunity or Realized Savings (`MWVS`):** Count of unique workspaces per calendar month that either (a) model `≥1` catalog-resolved workload with a documented, assumption-complete optimization opportunity **or** (b) record positive `verifiedRealizedSavingsUsd` across two comparable actual-cost periods from connected provider APIs.

## Funnel & Lifecycle Metrics (Proposed vs. Measured)

| Category | Metric | Definition | Measured Value |
|---|---|---|---|
| **Activation** | Workload Activation Rate | `%` of sessions creating/editing `≥1` catalog-resolved workload (manual or AI-confirmed) | *Not measured yet* |
| **Activation** | AI Intake Completion Rate | `%` of AI intake drafts explicitly confirmed & saved (vs. abandoned or switched to manual) | *Not measured yet* |
| **Conversion** | Report Share Rate | `%` of activated sessions creating a `/r/:reportId` snapshot | *Not measured yet* |
| **Conversion** | Lead Submission Rate | Verified `POST /api/leads` submissions ÷ report generators | *Not measured yet* |
| **Conversion** | Provider Connection Rate | Authenticated workspaces adding `≥1` verified `active` provider connection | *Not measured yet* |
| **Retention** | 30-Day Return Rate | `%` of activated workspaces returning to inspect spend or re-sync within 30 days | *Not measured yet* |

## Operational Guardrail Metrics

- **Availability & Readiness:** `GET /api/health` (`200 OK`) and `GET /api/ready` (`databaseReachable === true`).
- **AI Extraction Safety:** `AI_BUDGET_EXHAUSTED`, `AI_BUDGET_UNAVAILABLE`, `AI_RATE_LIMITED`, and `INVALID_AI_SCHEMA` counts (alert if schema rejection exceeds `5%` or budget hits `80%` before `18:00 UTC`).
- **Sync Reliability:** `provider_sync_runs.status` distribution (`succeeded` / `partial` / `failed`) and `401`/`403` auth circuit-breaker trips per provider.
- **Privacy Guarantee:** Zero lead emails, credentials, or fingerprints appearing in `/api/reports/:id` responses or server logs.

## Instrumentation Events & Storage Strategy (Proposed)

- **Proposed server-side events (never store raw prompts or API keys):** `workload_saved`, `ai_extract_succeeded`, `ai_extract_failed`, `report_created`, `lead_submitted`, `connection_verified`, `connection_synced`, `budget_guard_rejected`.
- **Storage strategy:** Write operational counts directly into existing Supabase PostgreSQL tables (`public.provider_sync_runs`, `public.ai_daily_budget_ledger`, `public.leads`, `public.public_reports`) plus structured JSON request logs ingested by Cloud Run / platform log storage. Avoid third-party browser tracking cookies by default to keep privacy guarantees simple and transparent.
