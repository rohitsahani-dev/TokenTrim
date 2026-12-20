# AI Prompts & Extraction Specification — TokenTrim

This document defines the server-side prompt, structured output schema, validation guardrails, catalog matching rules, and failure handling used by TokenTrim's natural-language workload intake (`POST /api/workloads/extract`).

---

## 1. Model & SDK Configuration

- **SDK:** `@google/genai` (`ai.interactions.create`)
- **Model:** `gemini-helium`
- **Persistence:** `store: false` (single-turn stateless extraction; user prompts are not retained server-side)
- **Generation Bounds:** `automatic_continuation: false`, `generation_config: { thinking_level: "low", max_output_tokens: 4096 }` (caps single-request output/reasoning spend and prevents multi-hop input re-prefill billing; supports conservative `$0.05` upfront budget reservations covering `$0.046632` worst-case uncached input + output)
- **Output Format:** `response_format: { type: "text", mime_type: "application/json", schema: WORKLOAD_EXTRACTION_RESPONSE_SCHEMA }`
- **Abuse & Budget Controls:** `server/abuseProtection.ts` + `server/persistentGuards.ts` (`15 req/min/IP` on `POST /api/workloads/extract` with `Retry-After`, plus an `AI_DAILY_BUDGET_USD` daily UTC reservation-and-settlement guard defaulting to `$5.00/day` using documented `gemini-helium` rates; backed by atomic PostgreSQL RPCs when Supabase is configured, failing closed with `503 AI_BUDGET_UNAVAILABLE` in production or on RPC error, with process-local fallback strictly in non-production dev/test without Supabase).
- **Source of truth:** `src/lib/workloadIntake.ts`, `server/workloadExtractHandler.ts`, `server/abuseProtection.ts`, and `server/persistentGuards.ts`

---

## 2. System Instruction

```text
You extract structured LLM workload configuration fields from a user's plain-English description for TokenTrim.

STRICT ANTI-FABRICATION RULES:
1. Extract ONLY facts explicitly stated or unambiguously implied by the user text.
2. NEVER invent, guess, or default missing numbers. If monthlyRequests, avgInputTokens, avgOutputTokens, cacheablePrefixShare, or batchEligibleShare are not explicitly mentioned, omit them or set them to null and list them in missingFields.
3. NEVER substitute or upgrade a model name (for example, keep "GPT-4.1" as "GPT-4.1" or "Claude Sonnet 4" as "Claude Sonnet 4" — never invent a newer version). If no model is mentioned, leave currentModel null.
4. For provider, use one of: "openai", "anthropic", "google", "mistral", "deepseek", "together" ONLY when explicitly stated or unambiguously implied by the named model; if an unsupported provider (such as AWS Bedrock or Azure OpenAI) is named, set provider to null and explain in uncertainties.
5. For taskType, use one of: "chat_support", "summarization", "classification", "code_generation", "extraction", "reasoning", "other" only when supported by the text; otherwise null.
6. For qualityRequirement, use "economy", "balanced", "high", or "frontier" ONLY when explicitly requested or clearly signaled; otherwise leave null.
7. If the user provides daily/weekly traffic (e.g., "10k requests/day") rather than monthly, convert cleanly using a 30-day month and record that conversion assumption in uncertainties.
8. Return valid JSON matching the requested schema.
```

---

## 3. Expected JSON Schema & Untrusted Output Validation

The model returns JSON with nullable/optional workload attributes plus `missingFields` and `uncertainties`:

| Field | Allowed Type / Enum | Null / Missing Behavior |
|---|---|---|
| `name` | `string` (1–120 chars) | `null` if unclear |
| `provider` | `'openai' \| 'anthropic' \| 'google' \| 'mistral' \| 'deepseek' \| 'together'` | `null` if omitted or unsupported |
| `currentModel` | `string` (1–120 chars) | `null` if omitted; preserved verbatim if unknown |
| `monthlyRequests` | integer `>= 0` | `null` if omitted (never guessed) |
| `avgInputTokens` | integer `>= 0` | `null` if omitted (never guessed) |
| `avgOutputTokens` | integer `>= 0` | `null` if omitted (never guessed) |
| `taskType` | `'chat_support' \| 'summarization' \| 'classification' \| 'code_generation' \| 'extraction' \| 'reasoning' \| 'other'` | `null` if unclear |
| `qualityRequirement` | `'economy' \| 'balanced' \| 'high' \| 'frontier'` | `null` if omitted (never guessed) |
| `cacheablePrefixShare` | number `0–100` | `null` if omitted (never guessed) |
| `batchEligibleShare` | number `0–100` | `null` if omitted (never guessed) |
| `missingFields` | array of workload field names | Required array |
| `uncertainties` | array of strings (max 12, <= 300 chars each) | Required array |

### Independent Server & Client Guardrails

1. **Input validation (`workloadIntakeRequestSchema`):** Rejects empty or non-string descriptions, `< 10` characters, `> 2,000` characters, or payloads over `32kb` (`HTTP 400`).
2. **Untrusted AI parsing (`parseAndValidateAiExtractionPayload`):** Strips optional markdown code fences, parses JSON safely, rejects non-object JSON, and validates all fields with `rawWorkloadExtractionSchema` (rejecting negative token/request counts, fractional token/request counts, out-of-range percentages, or unknown enums with `HTTP 502`).
3. **Deterministic catalog matching (`matchWorkloadModelInCatalog`):** Matches `provider` + `currentModel` against `MODEL_CATALOG` by exact `apiModelId`, case-insensitive `apiModelId`, `apiAliases`, or `displayName`.
   - Active exact/alias match -> canonical `apiModelId` populated with match badge.
   - Deprecated match (e.g., `GPT-4.1` -> `gpt-4.1`) -> flagged as deprecated with its catalog `replacementModelId` (`gpt-6-luna`), without silently swapping the user's model.
   - Cross-provider match -> flagged as `provider_mismatch` for user review.
   - Unsupported/unknown model (e.g., `gpt-99-unreleased` or `Claude Sonnet 4`) -> preserved verbatim as `unsupported_or_unknown` with closest catalog suggestions; never substituted automatically.
4. **No auto-save / no auto-optimization:** AI drafts pre-fill the editable `WorkloadModal` form with missing fields left blank (`''`) and marked `Missing`. Persistence happens only after explicit user confirmation and `validateWorkloadForm` validation.

---

## 4. Prompt Behavior Examples

### Example A — Complete Core Traffic + Legacy Model
- **Input:** `"I operate a customer support chatbot with 100,000 requests per month, averaging 1,500 input tokens and 300 output tokens per request. It currently uses GPT-4.1."`
- **Extracted:** `name: "Customer support chatbot"`, `provider: "openai"`, `currentModel: "gpt-4.1"`, `monthlyRequests: 100000`, `avgInputTokens: 1500`, `avgOutputTokens: 300`, `taskType: "chat_support"`.
- **Left missing for user confirmation:** `qualityRequirement`, `cacheablePrefixShare`, `batchEligibleShare`.
- **Review notice:** Legacy model `gpt-4.1` flagged as deprecated (migration target `gpt-6-luna`).

### Example B — Partial & Ambiguous Description
- **Input:** `"Nightly document summarization pipeline on Claude Sonnet 4 handling about 25,000 requests per month with 80% batch-eligible traffic."`
- **Extracted:** `provider: "anthropic"`, `currentModel: "Claude Sonnet 4"`, `monthlyRequests: 25000`, `taskType: "summarization"`, `batchEligibleShare: 80`.
- **Left missing for user confirmation:** `avgInputTokens`, `avgOutputTokens`, `qualityRequirement`, `cacheablePrefixShare`.
- **Review notice:** `Claude Sonnet 4` is flagged as `unsupported_or_unknown` (not substituted automatically).

---

## 5. Error & Fallback Matrix

| Condition | HTTP Status | Error Code | UI Behavior |
|---|---|---|---|
| Short / oversized / invalid JSON body | `400` / `413` | `INVALID_INPUT` | Inline validation message; manual form remains active |
| Missing `GEMINI_API_KEY` on server | `503` | `AI_NOT_CONFIGURED` | Clear fallback alert + `Continue manually` focus shortcut |
| Daily AI budget cap reached (`AI_DAILY_BUDGET_USD`, default `$5.00/day` UTC) | `503` | `AI_BUDGET_EXHAUSTED` | Clear budget-cap alert + `Continue manually` fallback |
| Persistent budget RPC unavailable or unconfigured in production | `503` | `AI_BUDGET_UNAVAILABLE` | Fail-closed notice + `Continue manually` fallback |
| Inbound per-IP rate limit (`>15 req/min`) or Gemini `429` | `429` | `AI_RATE_LIMITED` | `Retry-After` header + retry/fallback guidance + manual form |
| Malformed JSON or invalid schema from AI | `502` | `MALFORMED_AI_RESPONSE` / `INVALID_AI_SCHEMA` | Extraction rejected cleanly + manual form remains usable |
| Upstream API timeout or failure | `502` | `AI_PROVIDER_ERROR` | Sanitized error message (never leaks API key) + manual form |
