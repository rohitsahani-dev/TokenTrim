# TokenTrim — Free LLM Cost Optimizer by Meterline

TokenTrim is a deterministic LLM cost-modeling and workload optimization dashboard built with React, TypeScript, Vite, Tailwind CSS, Zod, and an Express API backend for AI-assisted natural-language workload intake.

---

## Features

- **Deterministic Cost Engine (`src/lib/costEngine.ts`):** Computes monthly baseline spend, prompt caching break-even economics, batch discounts, execution-mode adjustments, context/output limit checks, and cost-only alternative model comparisons against a provenance-backed model catalog (`src/data/modelCatalog.ts`).
- **Workload CRUD & Local Persistence:** Create, edit, filter, inspect, and delete LLM workloads with Zod validation and `localStorage` persistence.
- **AI-Assisted Workload Intake (`POST /api/workloads/extract`):** Converts plain-English workload descriptions into an editable draft using Gemini (`gemini-helium` via `@google/genai`), validates untrusted AI JSON with Zod, matches models deterministically against `MODEL_CATALOG`, flags missing or uncertain fields without guessing values, and requires explicit user confirmation before saving.
- **Manual Fallback Guarantee:** Manual workload creation works independently at all times, even when `GEMINI_API_KEY` is unconfigured or the AI provider fails.

---

## Hosting Architecture & Requirements

### Target Hosting Environment
TokenTrim runs as a **persistent Node.js full-stack application** (`server.ts` using Express 5 + Vite middleware in development and static `dist/` serving + SPA fallback in production), matching Node.js 22+ container platforms such as **Google Cloud Run** / **AI Studio runtime**, Railway, Render, or Fly.io.

- **Important:** Do **not** deploy TokenTrim as a static-only site (e.g., plain GitHub Pages or static S3) if you want `/api/workloads/extract` active—static hosts cannot execute `POST /api/workloads/extract` or protect `GEMINI_API_KEY`. On serverless-only platforms (such as Vercel), `/api/workloads/extract` would need to be adapted into a platform serverless function (`api/workloads/extract.ts`) invoking `createWorkloadExtractHandler`.
- **Node.js Version:** Node.js `>= 22.0.0` (verified on `v22.24.0`).

---

## Environment Variables

See `.env.example`:

| Variable | Scope | Required | Description |
|---|---|---|---|
| `GEMINI_API_KEY` | **Server-only** | Optional (required for AI intake) | Google Gemini API key read exclusively on the server via `process.env.GEMINI_API_KEY`. **Never** expose it via `VITE_*` variables or client bundles. |
| `PORT` | **Server-only** | Optional | Listening port for standalone Node hosts. Defaults to `3000` (and avoids colliding with `NGINX_PORT` in container reverse-proxy setups). |

---

## API Limitations & Guardrails

- **Endpoint:** `POST /api/workloads/extract`
- **Model:** `gemini-helium` via `@google/genai` (`ai.interactions.create`, `store: false`, `automatic_continuation: false`, `generation_config: { thinking_level: 'low', max_output_tokens: 4096 }`)
- **Input Limits:** Request body max `32kb`; plain-English `description` must be `10–2,000` characters.
- **Per-IP Rate Limit:** Enforces up to **15 requests per 60-second sliding window per client IP** exclusively on `POST /api/workloads/extract` (other routes are unaffected). Exceeding the limit returns HTTP `429` (`AI_RATE_LIMITED`) with a JSON error and `Retry-After` header.
- **Daily AI Budget Guard (`$5.00/day` UTC):**
  - Uses documented `gemini-helium` paid-tier rates (`$1.50/1M` uncached input, `$0.075/1M` cached input, `$7.50/1M` output including thinking/reasoning tokens).
  - Reserves **`$0.05` (`50,000` microdollars)** atomically before each Gemini request—covering worst-case uncached input (`1,547` system prompt bytes + `2,561` JSON schema bytes + `6,000` max 3-byte UTF-8 user bytes + `500` framing tokens = `10,608` tokens -> `$0.015912`) plus `4,096` combined output/thinking tokens (`$0.030720`), totaling **`$0.046632`** (verified to show `$0.04` was insufficient)—so neither concurrent requests nor bounded settlement can exceed the `$5.00` cap.
  - Settles using `interaction.usage` metadata when returned; if usage metadata is missing or incomplete, charges the full `$0.05` reservation (never assuming a call was free). Releases the reservation if the upstream Gemini request errors or times out.
  - Rejects new extraction requests with HTTP `503` (`AI_BUDGET_EXHAUSTED`) once the cap is reached, and resets automatically at `00:00:00 UTC`.
- **Timeout:** Upstream Gemini requests time out after `25s` and return `502 AI_PROVIDER_ERROR` so callers can switch immediately to manual entry.
- **Anti-Fabrication Policy:** Omitted metrics (`monthlyRequests`, `avgInputTokens`, `avgOutputTokens`, `cacheablePrefixShare`, `batchEligibleShare`, `qualityRequirement`, etc.) are left `null`/empty rather than guessed, and unknown/deprecated models are flagged rather than silently replaced.
- **Prompt & Schema Details:** See [`PROMPTS.md`](./PROMPTS.md).

### Production Enforcement Caveat (Per-Instance vs. Global Cap)
Because TokenTrim currently runs without an external database or shared cache, both the per-IP rate limiter and the `$5.00/day` budget guard are stored **in-memory per Node.js process**. That means:
- They reliably protect a **single-instance deployment** while the process stays warm.
- They are **not globally shared across multiple horizontal Cloud Run replicas** and **reset on container restart/redeploy**.

For strict **global multi-instance enforcement** in production, combine:
1. A shared atomic store (**Cloud Memorystore / Redis** or **Cloud SQL / Firestore** transactional ledger) backing `createIpRateLimiter` and `DailyBudgetGuard`.
2. **Google Cloud Billing Budgets & Alerts** plus **Gemini API Quota / Spend Limits** in Google Cloud Console / AI Studio as the authoritative provider-side hard cap.

---

## Scripts & Verification

```bash
# Development (Express API + Vite SPA on port 3000)
npm run dev

# Type-check & production frontend bundle
npm run build

# Start production Node server (serves dist/ + /api/workloads/extract)
NODE_ENV=production npm run start

# Run test suite (unit, API, UI, and env-gated Gemini integration)
npm run test:run

# Run Oxlint checks
npm run lint
```
