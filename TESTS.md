# Tests — TokenTrim

## Test Runner

- **Framework**: Vitest (`vitest.config.ts`, `jsdom` environment, `@testing-library/react`, `@testing-library/jest-dom`)
- **Commands**:
  - `npm run test:run` — Run full test suite once
  - `npm run test` — Run tests in watch mode
  - `npm run build` — Run TypeScript checks (`tsc -b`) and Vite production build
  - `npm run lint` — Run Oxlint checks

## Covered Suites (Milestone 1)

### `src/lib/workloadValidation.test.ts` (Unit & Persistence Logic)
- Valid workload creation and stable unique ID assignment
- Rejection of missing required fields
- Rejection of invalid provider, task type, and quality requirement values
- Rejection of negative monthly request counts
- Rejection of negative input and output token counts
- Rejection of cacheable prefix share and batch-eligible share outside 0–100
- Successful workload editing preserving `id` and `createdAt`
- Successful workload deletion by ID
- `localStorage` seeding, persistence, restoration, empty-array preservation (`[]`), and corrupted-JSON fallback

### `src/components/WorkloadCrud.test.tsx` (Component & Integration CRUD)
- Switching to the `Workloads` navigation view
- Form validation feedback on missing fields, negative numbers, and out-of-range percentages
- Creating a workload with all 10 required fields and restoring it after remount
- Editing an existing workload and persisting changes
- Deletion confirmation dialog (cancel vs confirm) and empty state persistence
