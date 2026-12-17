# TokenTrim — Model Tiers, Benchmark Evidence & Recommendation Safety (`MODEL_TIERS.md`)

**Verification Date:** `2026-12-17`

---

## 1. Core Architectural Separation

Milestone 2 strictly separates four independent concepts that must never be conflated:

1. **`ProviderCatalogPosition`** (`flagship | mid_tier | small_low_cost | legacy_baseline`): Provider pricing/lineup positioning only. **Never** implies capability, output quality, or workload suitability.
2. **`EvidenceStatus`** (`independent_evidence | provider_reported_evidence | missing_evidence | blocked_lifecycle`): Provenance of task-specific benchmark observations, evaluated independently for each of the **8** `CatalogTaskCategory` buckets.
3. **`CalibrationStatus`** (`uncalibrated_raw_scores_only | calibrated_verified`): Whether raw benchmark scores have been calibrated through a task-specific Milestone 3+ validation rubric. Currently **all** catalog entries are `uncalibrated_raw_scores_only`.
4. **`CrossModelRecommendationEligibility`** (`verified_calibrated_eligible | not_approved_uncalibrated | not_approved_provider_only_uncalibrated | blocked_missing_evidence | blocked_lifecycle`): Whether TokenTrim may automatically approve cross-model substitution for a given model + task category. **No model is `verified_calibrated_eligible` in Milestone 2.**

---

## 2. Eight Catalog Task Categories & Milestone 1 Mapping

Milestone 1 `/src/types/workload.ts` (`TASK_TYPES`) is preserved unchanged. Mapping uses `WORKLOAD_TASK_TO_CATALOG_CATEGORY`:

| Milestone 1 `TaskType` | `CatalogTaskCategory` | Scope & Evidence Rule |
| :--- | :--- | :--- |
| `chat_support` | `chat` | Conversational / support quality (strictly `chat_support` only). |
| `summarization` | `summarization` | Document summarization quality. |
| `classification`, `extraction` | `classification_extraction` | Structured extraction & routing/classification. |
| `code_generation` | `code_generation` | Software engineering & coding benchmarks (SWE, FrontierCode, CursorBench, Codeforces). |
| *(Catalog-only)* | `rag_qa` | Retrieval-augmented QA & grounded retrieval. |
| `reasoning` | `reasoning` | Graduate/frontier scientific & math reasoning (GPQA Diamond, HLE-Diamond). |
| *(Catalog-only)* | `terminal_agentic_coding` | **Strictly narrow terminal/CLI agentic coding** (Terminal-Bench 4.0/4.1 only — **never** used as proof of general multi-step agent workflow suitability). |
| `other` | `other_unclassified` | **Explicitly isolated from `chat`.** Never receives benchmark evidence and is always `blocked_missing_evidence` or `blocked_lifecycle` for automatic recommendations. |

---

## 3. Evidence Status & Recommendation Eligibility Definitions

| `evidenceStatus` | `recommendationEligibility` (Milestone 2) | Meaning |
| :--- | :--- | :--- |
| `independent_evidence` | `not_approved_uncalibrated` | At least one verified third-party/independent benchmark exists for that exact task category, stored in `independentBenchmarks`, but raw scores lack cross-model calibration (`uncalibrated_raw_scores_only`). |
| `provider_reported_evidence` | `not_approved_provider_only_uncalibrated` | Only provider-reported benchmarks exist for that exact task category, stored separately in `providerReportedBenchmarks`; uncalibrated. |
| `missing_evidence` | `blocked_missing_evidence` | No verified relevant benchmark evidence exists for that model and task category (always applies to active models on `other_unclassified`). |
| `blocked_lifecycle` | `blocked_lifecycle` | Model is `deprecated`, `preview`, or `restricted`; excluded from active recommendations across all 8 categories. |

---

## 4. Eight-Category Evidence Matrix

> Legend: `IND` = `independent_evidence` (`not_approved_uncalibrated`), `PROV` = `provider_reported_evidence` (`not_approved_provider_only_uncalibrated`), `MISS` = `missing_evidence` (`blocked_missing_evidence`), `BLK` = `blocked_lifecycle`.

| Model (`provider:apiModelId`) | Position | Lifecycle | `chat` | `class_ext` | `summ` | `code_gen` | `rag_qa` | `reasoning` | `term_coding` | `other_unclass` |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `openai:gpt-6.3-astra` | `flagship` | `active` | MISS | MISS | MISS | MISS | MISS | MISS | **PROV** | MISS |
| `openai:gpt-6.2-sol` | `mid_tier` | `active` | MISS | MISS | MISS | MISS | MISS | **PROV** | MISS | MISS |
| `openai:gpt-6.1-terra` | `mid_tier` | `active` | MISS | MISS | MISS | MISS | MISS | MISS | MISS | MISS |
| `openai:gpt-6-luna` | `small_low_cost` | `active` | MISS | MISS | MISS | MISS | MISS | MISS | MISS | MISS |
| `openai:gpt-4.1` | `legacy_baseline` | `deprecated` | BLK | BLK | BLK | BLK | BLK | BLK | BLK | BLK |
| `anthropic:claude-opus-5-5` | `flagship` | `active` | MISS | MISS | MISS | MISS | MISS | MISS | **PROV** | MISS |
| `anthropic:claude-sonnet-5-5` | `mid_tier` | `active` | MISS | MISS | MISS | MISS | MISS | MISS | **PROV** | MISS |
| `anthropic:claude-haiku-5-5` | `small_low_cost` | `active` | MISS | MISS | MISS | MISS | MISS | MISS | MISS | MISS |
| `google:gemini-4-carbon` | `flagship` | `active` | MISS | MISS | MISS | **IND** | MISS | MISS | **IND** | MISS |
| `google:gemini-4-neon` | `mid_tier` | `active` | MISS | MISS | MISS | **PROV** | MISS | MISS | **PROV** | MISS |
| `google:gemini-4-hydrogen` | `mid_tier` | `active` | MISS | MISS | MISS | **PROV** | MISS | **PROV** | **PROV** | MISS |
| `google:gemini-3.8-flash` | `mid_tier` | `active` | MISS | MISS | MISS | MISS | MISS | MISS | MISS | MISS |
| `google:gemini-3.5-flash-lite` | `small_low_cost` | `active` | MISS | MISS | MISS | MISS | MISS | MISS | MISS | MISS |
| `google:gemini-3.1-pro-preview` | `legacy_baseline` | `preview` | BLK | BLK | BLK | BLK | BLK | BLK | BLK | BLK |
| `google:gemini-2.5-flash-lite` | `legacy_baseline` | `restricted` | BLK | BLK | BLK | BLK | BLK | BLK | BLK | BLK |
| `mistral:mistral-large-4-0` | `flagship` | `active` | MISS | MISS | MISS | MISS | MISS | MISS | MISS | MISS |
| `mistral:mistral-small-2603` | `mid_tier` | `active` | MISS | MISS | MISS | MISS | MISS | MISS | MISS | MISS |
| `mistral:ministral-8b-2512` | `small_low_cost` | `active` | MISS | MISS | MISS | MISS | MISS | MISS | MISS | MISS |
| `mistral:ministral-3b-2512` | `small_low_cost` | `active` | MISS | MISS | MISS | MISS | MISS | MISS | MISS | MISS |
| `deepseek:deepseek-v4-pro` | `flagship` | `active` | MISS | MISS | MISS | MISS | MISS | MISS | MISS | MISS |
| `deepseek:deepseek-flash` | `small_low_cost` | `active` | MISS | MISS | MISS | **PROV** | MISS | **PROV** | MISS | MISS |
| `fireworks:kimi-k3p1-pro` | `flagship` | `active` | MISS | MISS | MISS | MISS | MISS | MISS | MISS | MISS |
| `fireworks:glm-5p3` | `mid_tier` | `active` | MISS | MISS | MISS | MISS | MISS | MISS | MISS | MISS |
| `fireworks:deepseek-v4p1-flash` | `mid_tier` | `active` | MISS | MISS | MISS | MISS | MISS | MISS | MISS | MISS |
| `fireworks:glm-5p3-flash` | `small_low_cost` | `active` | MISS | MISS | MISS | MISS | MISS | MISS | MISS | MISS |
| `together:DeepSeek-V4.1-Flash` | `small_low_cost` | `active` | MISS | MISS | MISS | MISS | MISS | MISS | MISS | MISS |

---

## 5. Verified Task-Specific Benchmarks

### 5.1 Independent Benchmarks (`independentBenchmarks`)

| Model | Category | Benchmark | Snapshot | Score | Eval Date | Harness / Source URL |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `gemini-4-carbon` | `code_generation` | FrontierSWE v2 | `gemini-4-carbon` | `61.2%` | `2026-10-30` | FrontierSWE v2 20h harness (<https://www.frontierswe.com/>) |
| `gemini-4-carbon` | `code_generation` | SWE-sweep | `gemini-4-carbon` | `9.6%` | `2026-10-30` | Standard SWE-sweep harness (<https://deepmind.google/models/gemini/>) |
| `gemini-4-carbon` | `terminal_agentic_coding` | Terminal-Bench 4.0 | `gemini-4-carbon` | `65.2%` | `2026-10-30` | Artificial Analysis harness via model card (<https://deepmind.google/models/gemini/>) |

### 5.2 Provider-Reported Benchmarks (`providerReportedBenchmarks`)

| Model | Category | Benchmark | Snapshot | Score | Eval Date | Source URL |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `gpt-6.3-astra` | `terminal_agentic_coding` | Terminal-Bench 4.1 | `gpt-6.3-astra` | `67.3%` | `2026-12-11` | <https://openai.com/index/introducing-gpt-6-3-astra> |
| `gpt-6.2-sol` | `reasoning` | GPQA Diamond (no tools) | `gpt-6.2-sol` | `96.0%` | `2026-11-17` | <https://openai.com/index/introducing-gpt-6-2-astra-and-sol> |
| `claude-opus-5-5` | `terminal_agentic_coding` | Terminal-Bench 4.0 | `claude-opus-5-5` | `66.4%` | `2026-11-24` | <https://www.anthropic.com/news/claude-opus-5-5> |
| `claude-sonnet-5-5` | `terminal_agentic_coding` | Terminal-Bench 4.0 | `claude-sonnet-5-5` | `70.6%` | `2026-12-03` | <https://www.anthropic.com/news/claude-sonnet-5-5> |
| `gemini-4-neon` | `code_generation` | CursorBench 4.1 | `gemini-4-neon` | `65.4%` | `2026-11-18` | <https://deepmind.google/models/gemini/> |
| `gemini-4-neon` | `code_generation` | FrontierCode 2.0 | `gemini-4-neon` | `46.2%` | `2026-11-18` | <https://deepmind.google/models/gemini/> |
| `gemini-4-neon` | `terminal_agentic_coding` | Terminal-Bench 4.1 (adj.) | `gemini-4-neon` | `65.2%` | `2026-11-18` | <https://deepmind.google/models/gemini/> |
| `gemini-4-hydrogen` | `code_generation` | SWE-sweep | `gemini-4-hydrogen` | `13.5%` | `2026-11-18` | <https://deepmind.google/models/gemini/> |
| `gemini-4-hydrogen` | `reasoning` | HLE-Diamond | `gemini-4-hydrogen` | `58.8%` | `2026-11-18` | <https://deepmind.google/models/gemini/> |
| `gemini-4-hydrogen` | `terminal_agentic_coding` | Terminal-Bench 4.1 (adj.) | `gemini-4-hydrogen` | `57.0%` | `2026-11-18` | <https://deepmind.google/models/gemini/> |
| `deepseek-flash` | `reasoning` | GPQA Diamond (Pass@1) | `DeepSeek-V4.1-Flash` | `90.9%` | `2026-12-14` | <https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash> |
| `deepseek-flash` | `code_generation` | DeepSWE v1.1 (Resolved) | `DeepSeek-V4.1-Flash` | `74.2%` | `2026-12-14` | <https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash> |
| `deepseek-flash` | `code_generation` | Codeforces Rating | `DeepSeek-V4.1-Flash` | `3471` | `2026-12-14` | <https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash> |

### 5.3 Isolated Composite Benchmarks (`compositeBenchmarks`)

- **`openai:gpt-6.3-astra` — Vals Index (`71.74%`, `2026-12-15`, <https://www.vals.ai/models/openai_gpt-6.3-astra>):** Multi-domain enterprise index (`canProofIndividualTaskCategory: false`). Isolated outside `taskEvidence`; **never** proves `terminal_agentic_coding`, general agent workflows, or any individual workload task category.

---

## 6. Conservative Fallback Protocol (For Future Milestone 3+ Engine)

1. Never recommend `deprecated`, `preview`, or `restricted` models (`gpt-4.1`, `gemini-3.1-pro-preview`, `gemini-2.5-flash-lite`).
2. Never substitute across models when `calibrationStatus === 'uncalibrated_raw_scores_only'` or when `evidenceStatus === 'missing_evidence'` (including all `chat`, `classification_extraction`, `summarization`, `rag_qa`, and `other_unclassified` workloads).
3. Prioritize same-model optimization levers first (explicit/implicit prompt caching where supported, Batch API `-50%` discounts, DeepSeek Off-Peak UTC scheduling) rather than unverified cross-model downgrades.
