# TokenTrim — Official API Pricing & Source Provenance (`PRICING_SOURCES.md`)

**Catalog Research & Verification Date:** `2026-12-17`  
**Currency & Unit:** All verified rates are expressed in `USD` per `1,000,000` tokens (`per_1m_tokens`). Cache storage fees are expressed in `USD` per `1,000,000` tokens per hour where explicitly documented.

---

## 1. Zero-Price & Missing-Data Policy

Every pricing field in `src/data/modelCatalog.ts` uses explicit discriminated statuses so unknown, unsupported, or unverified pricing is **never** coerced to `$0`:

- `priced`: Directly documented numeric USD rate.
- `zero_price`: Documented explicitly as `$0` (used **only** for Anthropic cache storage and Gemini 4 upfront durable implicit cache storage).
- `not_supported`: Provider explicitly does not support the capability on that model (e.g., `mistral-small-2603` caching; Gemini 4 explicit `caches.create`; DeepSeek Batch API).
- `not_documented`: Provider pricing page omits a separate rate (e.g., OpenAI, Mistral `mistral-large-4-0`, DeepSeek, Fireworks, Together AI passive cache storage; Fireworks Flex on `kimi-k3p1-pro` & `deepseek-v4p1-flash`).
- `not_verified`: Secondary mention or snapshot variance exists without canonical official confirmation (e.g., `gpt-4.1` legacy cached read `$0.50–$0.75`; `gemini-3.1-pro-preview` `>200K` cached read; rumored Gemini 4 `2027-01-12` `1.25x` cache-write notice).

Automatic prefix caching (`billed_at_standard_input`) bills cache misses/fills at **1.0x standard input**, never `$0`.

---

## 2. Provider-by-Provider Pricing Schedules & Official Sources

### 2.1 OpenAI (`openai`)
- **Platform:** OpenAI API
- **Canonical Sources:**
  - Pricing: <https://developers.openai.com/api/docs/pricing>
  - Deprecations: <https://developers.openai.com/api/docs/deprecations>
  - GPT-6.3 Astra Release: <https://openai.com/index/introducing-gpt-6-3-astra>
- **Models & Verified Rates (`<=272K` / `>272K` whole-request input tokens):**
  - `gpt-6.3-astra` (Flagship, Active): `$8.00 / $40.00` (cached `$0.40`, write 30m `$10.00`, write 12h `$20.00`) -> `>272K`: `$16.00 / $60.00` (cached `$0.80`, write 30m `$20.00`, write 12h `$40.00`).
  - `gpt-6.2-sol` (Mid-Tier, Active): `$2.00 / $10.00` (cached `$0.10`, write 30m `$2.50`, write 12h `$5.00`) -> `>272K`: `$4.00 / $15.00` (cached `$0.20`, write 30m `$5.00`, write 12h `$10.00`).
  - `gpt-6.1-terra` (Mid-Tier, Active): `$1.00 / $5.00` (cached `$0.05`, write 30m `$1.25`, write 12h `$2.50`) -> `>272K`: `$2.00 / $7.50` (cached `$0.10`, write 30m `$2.50`, write 12h `$5.00`).
  - `gpt-6-luna` (Small/Low-Cost, Active): `$0.10 / $0.50` (cached `$0.01`, write 30m `$0.125`, write 12h `$0.25`) -> `>272K`: `$0.20 / $0.75` (cached `$0.02`, write 30m `$0.25`, write 12h `$0.50`).
  - `gpt-4.1` (Legacy Baseline, **Deprecated**): Notice `2026-10-14`, Shutdown **`2027-01-14`**, migration target `gpt-6-luna`. Rate `$2.00 / $8.00`, cached read `not_verified` (`$0.50–$0.75` variance), `eligibleForActiveRecommendations: false`.
- **Conditions:** Whole-request `>272K` cliff scales `2x` input/cached/write and `1.5x` output; Batch API `-50%`; Background async `-30%` (2h) / `-40%` (8h); Fast mode `2x`; Regional data residency `+10%`; passive cache storage `not_documented`.
- **Excluded Retired Models:** `gpt-5`, `gpt-5-mini`, `o3` (shut down `2026-12-11` prior to `2026-12-17`).

---

### 2.2 Anthropic (`anthropic`)
- **Platform:** Claude Developer Platform
- **Canonical Sources:**
  - Pricing: <https://platform.claude.com/docs/pricing>
  - Opus 5.5 Release: <https://www.anthropic.com/news/claude-opus-5-5>
  - Sonnet 5.5 Release: <https://www.anthropic.com/news/claude-sonnet-5-5>
- **Models & Verified Rates:**
  - `claude-opus-5-5` (Flagship, Active): `$4.00 / $20.00`, cache read `$0.20`, 5m write `$5.00`, 1h write `$8.00`, storage `zero_price` (`$0`). Fast mode `$8.00 / $40.00` (cached `$0.40`).
  - `claude-sonnet-5-5` (Mid-Tier, Active): `$2.00 / $10.00`, cache read `$0.10`, 5m write `$2.50`, 1h write `$4.00`, storage `zero_price` (`$0`).
  - `claude-haiku-5-5` (Small/Low-Cost, Active):
    - `<=100K` (whole request incl. cache): `$0.10 / $0.50`, cache read `$0.01`, 5m write `$0.125`, 1h write `$0.20`, storage `zero_price`.
    - `>100K` (whole request `5x`): `$0.50 / $2.50`, cache read `$0.05`, 5m write `$0.625`, 1h write `$1.00`, storage `zero_price`.
- **Conditions:** Message Batches API `-50%` stacks with prompt caching; US-only inference (`inference_geo: "us"`) adds `1.1x` multiplier across all token rates.

---

### 2.3 Google Gemini Developer API (`google` — Strictly Distinct from Vertex AI)
- **Platform:** Gemini Developer API (<https://ai.google.dev/gemini-api/docs/pricing>, <https://ai.google.dev/gemini-api/docs/models>)
- **Vertex AI Distinction:** All rates below reflect Gemini Developer API (`ai.google.dev`), kept separate from Google Cloud Vertex AI enterprise/regional billing.
- **Models & Verified Rates:**
  - `gemini-4-carbon` (Flagship, Active, Paid API only): `$4.00 / $20.00` (intro rate ended `2026-11-30`), implicit read `$0.20` (`>=4,096` tokens), explicit `caches.create` `not_supported`, cache write `billed_at_standard_input`, upfront storage `zero_price` (up to 12h SSD fallback), Batch `-50%`. Output includes thinking tokens.
  - `gemini-4-neon` (Mid-Tier, Active, Paid API only): `$3.00 / $15.00`, implicit read `$0.15`, explicit `caches.create` `not_supported`, write `billed_at_standard_input`, upfront storage `zero_price`, Batch `-50%`.
  - `gemini-4-hydrogen` (Mid-Tier, Active, Free & Paid): `$1.50 / $7.50`, implicit read `$0.075`, explicit `caches.create` `not_supported`, write `billed_at_standard_input`, upfront storage `zero_price`, Batch `-50%`.
  - `gemini-3.8-flash` (Mid-Tier, Active):
    - Introductory schedule (through `2026-12-31`): `$0.75 / $3.75`, cached read `$0.075`, storage `$0.50 / 1M / hr`, Batch `-50%`.
    - Scheduled standard rate (effective `2027-01-01`): `$1.50 / $7.50`, cached read `$0.15`, storage `$1.00 / 1M / hr`, Batch `-50%`.
  - `gemini-3.5-flash-lite` (Small/Low-Cost, Active, Free & Paid): `$0.30 / $2.50`, cached read `$0.03`, storage `$1.00 / 1M / hr`, Batch `-50%`.
  - `gemini-3.1-pro-preview` (Legacy Baseline, **Preview**, excluded from active recommendations): Paid only; `<=200K` `$2.00 / $12.00` (cached `$0.20`), `>200K` `$4.00 / $18.00` (cached `not_verified`), storage `not_verified`, Batch `-50%`.
  - `gemini-2.5-flash-lite` (Legacy Baseline, **Restricted** to prior 2.5 users, excluded from active recommendations): `$0.10` text/image/video (`$0.30` audio note) / `$0.40` output, cached read `$0.01`, storage `$1.00 / 1M / hr`, Batch `-50%`.
- **Unverified Notice Caveat (`unverifiedScheduleLimitations`):**
  - Secondary sources reference a `1.25x` explicit cache-write surcharge effective `2027-01-12` on Gemini 4 models. Because this was not confirmed directly on canonical `ai.google.dev/gemini-api/docs/pricing` on `2026-12-17`, it is **excluded from `pricingSchedules` and deterministic calculations** (`verificationStatus: 'not_verified'`, `excludedFromDeterministicCalculations: true`).
- **Excluded Deprecated Model:** `gemini-2.5-pro`.

---

### 2.4 Mistral AI (`mistral`)
- **Platform:** Mistral La Plateforme API
- **Canonical Sources:**
  - Pricing: <https://mistral.ai/pricing>
  - Models Overview: <https://docs.mistral.ai/getting-started/models/models_overview/>
  - Deprecations: <https://docs.mistral.ai/getting-started/models/deprecations/>
- **Canonical IDs vs. Separated Aliases & Verified Rates:**
  - `mistral-large-4-0` (`v26.10`; aliases `mistral-large`, `mistral-large-4`, `mistral-large-latest`): `$0.70 / $2.10`, auto cache read `$0.07`, cache write `billed_at_standard_input`, cache storage `not_documented`.
  - `mistral-small-2603` (`v26.03`; aliases `mistral-small-4-0-26-03`, `mistral-small-latest`): `$0.15 / $0.60`, caching `not_supported`.
  - `ministral-8b-2512` (`2512`; aliases `ministral-3-8b-2512`, `ministral-3-8b-25-12`, `ministral-8b-latest`): `$0.15 / $0.15`, caching `not_documented`.
  - `ministral-3b-2512` (`2512`; aliases `ministral-3-3b-2512`, `ministral-3-3b-25-12`, `ministral-3b-latest`): `$0.10 / $0.10`, caching `not_documented`.
- **Conditions:** Batch API `-50%`; EU regional endpoints `+10%`.
- **Excluded Retired / Deprecated Models:**
  - `codestral-2508` / `codestral-latest`: deprecated `2026-11-30`, retiring **`2026-12-31`** (within 14 days of `2026-12-17` — excluded).
  - `mistral-large-2512` and `mistral-medium-3-5`: deprecated `2026-10-31`, retiring `2027-04-30` (excluded).

---

### 2.5 DeepSeek (`deepseek`) — Documented 2-Tier Gap
- **Platform:** DeepSeek Official API
- **Canonical Source:** <https://api-docs.deepseek.com/quick_start/pricing>
- **Models & Verified Rates:**
  - `deepseek-v4-pro` (`DeepSeek-V4-Pro-0813`, Flagship, text-only):
    - Peak UTC (`Mon–Fri 01:00–04:00 & 06:00–10:00 UTC` excl. Chinese public holidays): `$1.32 / $3.96`, cache hit `$0.044`.
    - Off-Peak UTC (`50% off` — all other UTC hours, weekends, Chinese public holidays): `$0.66 / $1.98`, cache hit `$0.022`.
  - `deepseek-flash` (`DeepSeek-V4.1-Flash-1214`, alias `deepseek-v4-flash`, Small/Low-Cost, vision-capable):
    - Peak UTC: `$0.30 / $1.20`, cache hit `$0.006`.
    - Off-Peak UTC (`50% off`): `$0.15 / $0.60`, cache hit `$0.003`.
- **Conditions:** Automatic context caching bills misses at standard input (`billed_at_standard_input`); passive storage `not_documented`; dedicated Batch API `not_supported`.
- **Unresolved Requirement:** DeepSeek official documentation lists **only 2 active endpoints** (legacy `deepseek-chat` and `deepseek-reasoner` are retired). DeepSeek has **no mid-tier model**, recorded explicitly as `incomplete_documented_gap`.

---

### 2.6 Hosted Open-Weight Provider #6: Fireworks AI (`fireworks`)
- **Platform:** Fireworks AI Serverless API (<https://fireworks.ai/pricing>, <https://docs.fireworks.ai/guides/ondemand-deployments>)
- **Provider Selection Rationale:**
  - **Fireworks AI** satisfies all 3 tiers (`flagship`, `mid_tier`, `small_low_cost`) with exact serverless IDs and public pricing.
  - **Groq** was rejected because Llama 3.1/3.3 models require "Contact Sales" with no active flagship tier.
  - **Together AI** lacks an active verified flagship and has unverified canonical pricing for `Qwen/Qwen3.5-9B`.
- **Models & Verified Rates (Standard / Priority / Spot / Flex):**
  - `accounts/fireworks/models/kimi-k3p1-pro` (Flagship): Standard `$2.00 / $10.00` (cached `$0.20`), Priority `$3.00 / $15.00` (cached `$0.30`), **Spot** `$1.00 / $5.00` (cached `$0.10`, preemptible), **Flex** `not_documented`.
  - `accounts/fireworks/models/glm-5p3` (Mid-Tier): Standard `$1.40 / $4.40` (cached `$0.26`), Priority `$1.75 / $5.50` (cached `$0.325`), **Spot** `$0.70 / $2.20` (cached `$0.13`), **Flex** `$0.70 / $2.20` (cached `$0.13`).
  - `accounts/fireworks/models/deepseek-v4p1-flash` (Mid-Tier; alias `-1017`): Standard `$0.30 / $1.20` (cached `$0.006`), Priority `$0.375 / $1.50` (cached `$0.0075`), **Spot** `$0.15 / $0.60` (cached `$0.003`), **Flex** `not_documented`.
  - `accounts/fireworks/models/glm-5p3-flash` (Small/Low-Cost): Standard `$0.15 / $0.50` (cached `$0.03`), Priority `$0.1875 / $0.625` (cached `$0.0375`), **Spot** `$0.075 / $0.25` (cached `$0.015`), **Flex** `$0.075 / $0.25` (cached `$0.015`).
- **Execution-Mode Isolation:** Dedicated Fireworks Batch API is `deprecated`. `spot` (`preemptible_spot`, `appliesToBatchEligibleShare: false`) and `flex` (`queued_slower_flex`) are modeled in separate fields and **never** automatically applied to Milestone 1 `batchEligibleShare`.

---

### 2.7 Together AI (`together` — Legacy Milestone 1 Compatibility)
- **Platform:** Together AI Serverless API (<https://www.together.ai/pricing>)
- **Retained Entry:** `deepseek-ai/DeepSeek-V4.1-Flash` (aliases `-1017`, `-1214`): Standard `$0.30 / $1.20` (cached `$0.006`), Fast `2x` (`$0.60 / $2.40`, cached `$0.012`), Batch `not_documented`, storage `not_documented`.
- **Excluded Entry:** `Qwen/Qwen3.5-9B` excluded because secondary `$0.17 / $0.25` quotes (vs. stale `$1.00 / $1.50` Portkey figures) could not be directly verified on canonical `together.ai/pricing`.
