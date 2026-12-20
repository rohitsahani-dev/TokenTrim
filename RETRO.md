# Retrospective — TokenTrim (`RETRO.md`)

> **Status: Outline Prepared — Personal Reflection Input Required.**
> Per anti-fabrication rules, **no personal experiences, feelings, or opinions have been invented on your behalf.** Each of the five assignment reflection questions below requires a **150–400-word** answer written in your own voice before final submission. Verified technical facts from the repository are provided purely as starting prompts.

---

## AI Coding Assistance Disclosure

TokenTrim was built with AI coding assistance (Google AI Studio Build / coding agent) used for scaffolding, TypeScript/React/Express implementation, Zod schema design, test authoring, security auditing, and documentation drafts. *[USER INPUT: Expand briefly in your own words on how you reviewed, edited, questioned, or rejected AI-generated suggestions, and what you learned by inspecting the generated code.]*

---

## Question 1 — What went well, and what decisions paid off most? (Target: 150–400 words)

**Verified factual anchors you can draw from:**
- Building the pure deterministic cost engine (`src/lib/costEngine.ts`) and provenance-backed catalog (`src/data/modelCatalog.ts`) before AI extraction or provider connectors prevented silent `$0` coercion and unverified downgrades.
- Keeping public reports strictly allowlisted (`projectPublicReportRecord`) and separating actual provider-reported USD from estimates prevented privacy leaks and double counting.
- Building zero-dependency canvas particle charts avoided paid registry licenses and kept bundle/dependency vulnerabilities at zero.

**[USER INPUT REQUIRED: Write 150–400 words reflecting on which decisions felt most valuable to you personally and why.]**

---

## Question 2 — What broke, surprised you, or took longer than expected? (Target: 150–400 words)

**Verified factual anchors you can draw from:**
- Day 1 Windows PowerShell execution-policy friction and initial dev-server setup hurdles.
- Discovering `$0.04` per-request AI budget reservation was too small for worst-case UTF-8 input + `4,096` output tokens (`$0.046632`), forcing an increase to `$0.05`.
- Catching the inverted argument order in `getCatalogEntryByModelId` inside the OpenAI and Anthropic connectors via strict TypeScript compilation.
- Catching that `tryReservePersistentAiBudget` existed in `server/persistentGuards.ts` without being wired into `server/workloadExtractHandler.ts` (fixed in Phase 1 remediation).
- Discovering an exposed-looking key in an earlier `.env.example` and sanitizing it immediately.
- Provider billing API fragmentation (DeepSeek balance-only, Google AI Studio requiring BigQuery export, Mistral Enterprise monthly EUR totals).

**[USER INPUT REQUIRED: Write 150–400 words describing what personally surprised or challenged you most and how you worked through it.]**

---

## Question 3 — What did you learn about shipping an AI-powered product? (Target: 150–400 words)

**Verified factual anchors you can draw from:**
- Treating LLM output strictly as untrusted input validated by Zod and deterministic catalog matching, rather than letting an LLM perform cost math.
- Designing hard economic boundaries (`15 req/min/IP`, `$5.00/day` UTC cap, upfront worst-case reservations, conservative missing-usage charging, manual fallback).
- Being honest about unverified provider capabilities and incomplete benchmarks instead of inventing answers.

**[USER INPUT REQUIRED: Write 150–400 words in your own voice on what changed in how you think about building AI products.]**

---

## Question 4 — What would you do differently if you started over? (Target: 150–400 words)

**Verified factual anchors you can draw from:**
- Running secret-scanning and `.env.example` hygiene checks from Day 1.
- Wiring persistent database guards (`check_and_increment_rate_limit`, `reserve_ai_budget`) and env-var tests directly at creation time rather than leaving exported helpers unwired.
- Scheduling real customer discovery interviews earlier in the build cycle (currently 0/3 recorded in `CUSTOMER_CONVERSATIONS.md`).
- Maintaining `DEVLOG.md` and `BUILD_LOG.md` daily alongside commits with exact clock hours.

**[USER INPUT REQUIRED: Write 150–400 words on the specific trade-offs and habits you would change on your next project.]**

---

## Question 5 — What would you build or validate next with 30 more days? (Target: 150–400 words)

**Verified factual anchors you can draw from:**
- Rotate `SUPABASE_SERVICE_ROLE_KEY`, apply `supabase/migrations/002_hybrid_usage_intelligence.sql`, and verify live `/api/ready` in production Cloud Run.
- Run live sync verification with real OpenAI/Anthropic/Mistral/DeepSeek read-only keys and implement the live GCP BigQuery SQL runner for Google Gemini.
- Conduct 5–10 real customer interviews and calibrate task-specific model quality rubrics so safe cross-model recommendations can move beyond `uncalibrated_raw_scores_only`.
- Add Playwright E2E coverage for authenticated flows and run Lighthouse against the deployed HTTPS URL.

**[USER INPUT REQUIRED: Write 150–400 words prioritizing what you would actually tackle first and why.]**
