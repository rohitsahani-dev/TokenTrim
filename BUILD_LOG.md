\# Build Log — TokenTrim



\## Day 1 — 2026-12-16



\*\*Hours worked:\*\* 2.



\*\*Shipped today:\*\*

\- Created the TokenTrim project using React, TypeScript, and Vite.

\- Installed the initial project dependencies.

\- Configured Tailwind CSS.

\- Created the initial dashboard interface.

\- Organized the source code into project folders.

\- Initialized Git and pushed the first commit to GitHub.

\- Added `.gitignore` to exclude dependencies, build output, and environment files.



\*\*Learned:\*\*

\- How to initialize and configure a React + TypeScript project with Vite.

\- How to prepare a project for version control.

\- Why environment files and dependencies should be excluded from Git commits.



\*\*Stuck on:\*\*

\- Encountered Windows PowerShell execution-policy issues when running npm commands.

\- Had difficulty starting the local development server.

\- Worked through the initial project setup and Git configuration.



\*\*Tomorrow:\*\*

\- Build the workload input system.

\- Define the workload data structure.

\- Start implementing the deterministic LLM cost calculation engine.

## Day 2 — 2026-12-17 (Milestones 1 & 2)

**Hours worked:** [TODO: Fill in actual hours worked on Day 2 — exact clock hours not tracked in workspace]

**Shipped today:**

- **Structured workload CRUD (`src/types/workload.ts`, `src/lib/workloadValidation.ts`, `src/lib/workloadStorage.ts`):** Built the workload domain model with stable unique IDs and all 10 required workload fields (`name`, `provider`, `currentModel`, `monthlyRequests`, `avgInputTokens`, `avgOutputTokens`, `taskType`, `qualityRequirement`, `cacheablePrefixShare`, `batchEligibleShare`), backed by Zod validation schemas, pure CRUD helpers, and resilient browser `localStorage` persistence/restoration.
- **Accessible workload management UI (`src/components/WorkloadModal.tsx`, `src/components/WorkloadsTable.tsx`, `src/App.tsx`):** Implemented Add and Edit modals with accessible labels and validation feedback, row-level Edit and confirmation-guarded Delete actions, empty-state handling, and wired navigation in `App.tsx` so changes persist across reloads.
- **Verified model catalog & pricing foundation (`src/types/modelCatalog.ts`, `src/data/modelCatalog.ts`):** Built a deterministic, provenance-backed catalog and pricing schema covering the six primary providers (OpenAI, Anthropic, Google Gemini, Mistral, DeepSeek, and Fireworks AI as the hosted open-weight provider, plus Together AI legacy/compatibility coverage), explicitly separating pricing statuses (`priced`, `zero_price`, `not_supported`, `not_documented`, `not_verified`), execution modes (Batch, Background, Spot, Flex), context-window cliffs, schedule transitions, lifecycle blocks, and isolated task/evidence calibration metadata (`other_unclassified` and narrow `terminal_agentic_coding`).
- **Pricing research & model quality evidence documentation (`PRICING_SOURCES.md`, `MODEL_TIERS.md`):** Documented verified provider pricing URLs, effective schedules, unverified forward notices, lifecycle deprecations, independent vs. provider-reported benchmark attribution, and the conservative fallback protocol.
- **Automated testing & build verification:** Reported **33 automated tests passing total across Milestones 1 and 2** (`16` Milestone 1 tests across `src/lib/workloadValidation.test.ts` and `src/components/WorkloadCrud.test.tsx`, plus `17` Milestone 2 catalog integrity tests in `src/data/modelCatalog.test.ts`), alongside a clean TypeScript production build (`tsc -b && vite build`) and clean `oxlint` run (`0` warnings, `0` errors) reported in the milestone completion reports.

**Learned:**

- **Domain modeling:** Separating workload schemas (`TaskType`), catalog task categories (`CatalogTaskCategory`), lifecycle eligibility, and uncalibrated benchmark evidence prevents silent category drift or invalid cross-model substitutions.
- **Validation:** Enforcing runtime Zod boundaries at both workload entry and catalog verification catches out-of-range shares, invalid dates, and undocumented/unverified pricing states early.
- **Deterministic data structures:** Using discriminated unions for pricing fields (`priced` vs. `not_documented` vs. `not_verified`) and isolated execution-mode records ensures unknown values are never coerced to zero.
- **Pricing research:** Provider pricing pages vary across context thresholds, UTC peak/off-peak schedules, cache write/storage billing models, and regional residency multipliers, requiring traceable source URLs per schedule.
- **Testing:** Combining Vitest unit tests, DOM/accessibility CRUD tests, and catalog-invariant tests enforces contract integrity as the domain model grows.

**Blockers / Stuck on:**

- **Cost engine not yet implemented (as of Milestone 2 close):** Deterministic monthly cost calculation, caching break-even math, execution-mode discounting, and portfolio aggregation remain to be built on top of the verified catalog.
- **No Git metadata in AI Studio workspace:** The workspace container has no `.git` directory (`git status` returns no repository), so commits and pushes cannot be verified from inside this workspace.

**Tomorrow (Day 3):**

- Implement and verify the deterministic LLM cost calculation engine, pricing status propagation, execution-mode rules, and portfolio breakdown.
