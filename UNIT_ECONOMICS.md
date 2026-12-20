# Unit Economics — TokenTrim

> **Status:** Illustrative financial model using **explicitly labelled hypothetical assumptions**. TokenTrim currently has **0 paying customers and $0 realized revenue**. Validate all conversion, retention, and pricing assumptions through real customer interviews (`CUSTOMER_CONVERSATIONS.md`) and post-launch data.

## Monthly Variable Cost Assumptions (Per Active Workspace)

All rates below assume a single small Node 22 container plus shared Supabase PostgreSQL instance at early SaaS scale (100 active free/trial workspaces, ~10 paying teams):

| Cost Component | Basis (Assumption) | Est. / Workspace / mo | Notes |
|---|---|---|---|
| Compute (Cloud Run) | Scale-to-zero / shared small Node 22 instance (`$15–$40/mo` baseline split across 100 workspaces) | `$0.25` | Scales smoothly with HTTP traffic |
| Database & Auth (Supabase) | Shared PostgreSQL Pro-tier baseline (`$25/mo` split across 100 workspaces) | `$0.25` | Covers workspaces, RLS, sync buckets, rate limits |
| AI Workload Intake (Gemini) | `gemini-helium` bounded by `AI_DAILY_BUDGET_USD` (default `$5.00/day` UTC = max `$150/mo` global cap; actual avg ~`$0.003–$0.01` per extraction × ~5 calls/workspace) | `$0.05` *(hard global cap enforced via PostgreSQL RPC)* | `$0.05` worst-case upfront reserve per call |
| Provider Usage Sync APIs | Outbound HTTPS reads to OpenAI, Anthropic, Mistral, DeepSeek | `$0.00` | Billed against customer org quotas |
| **Total variable cost (free/trial)** | Sum above | **`$0.55 / mo`** | Low enough to keep free tier generous |
| **Total variable cost (paid Team)** | Assumes heavier syncs + storage (`~$1.50/mo` est.) + payment fees (`2.9% + $0.30` on `$79` = `$2.59`) | **`$4.09 / mo`** | Excludes founder support time |

## Revenue, Gross Margin & Pricing Hypothesis

- **Free Optimizer tier:** `$0/mo` (acquires users via calculator + `/r/:reportId` share links).
- **Team tier (hypothesis):** **`$79/mo`** (multi-tenant workspaces, encrypted provider sync, actual-vs-estimated reconciliation, sync history).
- **Hypothetical Gross Profit per Paid Team:** `$79.00 - $4.09 = $74.91 / mo`.
- **Hypothetical Gross Margin:** `$74.91 / $79.00 = 94.8%` (software-only; before fixed tooling, founder support, and acquisition effort).

## Lead Conversion, CAC, LTV & Break-Even (Hypothetical)

*(Every rate below is an unvalidated planning assumption.)*

- **Lead-to-paid conversion:** From `GTM.md`, `1,000` visitors → `250` activated → `5` leads (`0.5%` visitor-to-lead) → `1` paid Team customer (`20%` lead-to-paid).
- **Illustrative Blended Acquisition Cost (CAC):** With `$0` paid ad spend, assume 10 hours of founder content/outreach per month valued at an illustrative `$50/hr` (`$500/mo`) yielding 1–2 paid teams → **`$250–$500` implied CAC**. (Direct cash CAC is near `$0`, excluding labor.)
- **Illustrative Monthly Churn & LTV:** At an assumed `5%/mo` churn (`20`-month average lifetime):
  `LTV = $74.91 × 20 = $1,498.20`.
- **Hypothetical LTV : CAC:** `$1,498 / $500 = 3.0×` (or `6.0×` if 2 customers close per month from the same effort).
- **Fixed Cost Break-Even Calculation:** Assuming lean fixed operating costs of **`$190/mo`** (Cloud Run base `$15` + Supabase Pro `$25` + worst-case global `AI_DAILY_BUDGET_USD` ceiling `$150`):
  `Break-even paid teams = ceil($190 / $74.91) = 3 paying teams`.
  *(If you include `$500/mo` founder acquisition effort as fixed cost: `ceil($690 / $74.91) = 10 paying teams`.)*

## Built-In Economic Guardrail

`AI_DAILY_BUDGET_USD` (default `$5.00/day` UTC, capped safely at `$1,000/day` max in `server/persistentGuards.ts`) is enforced **atomically via PostgreSQL RPC `reserve_ai_budget`** when Supabase is configured, and fails closed (`503 AI_BUDGET_UNAVAILABLE`) in production without a persistent store.
