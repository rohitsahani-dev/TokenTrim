import type { WorkloadProvider } from './workload.ts'

export const USAGE_DATA_SOURCES = [
  'provider_usage_api',
  'provider_cost_api',
  'provider_balance_only',
  'manual_workload',
  'ai_extracted_workload',
] as const

export type UsageDataSource = (typeof USAGE_DATA_SOURCES)[number]

export const USAGE_COMPLETENESS_STATUSES = [
  'complete_actual',
  'tokens_only_estimated',
  'cost_only_unattributed',
  'balance_snapshot_only',
  'user_projected',
  'partial_or_unmapped',
] as const

export type UsageCompleteness = (typeof USAGE_COMPLETENESS_STATUSES)[number]

export const RECONCILIATION_MODES = [
  'active_standalone',
  'shadow_linked',
  'manual_override',
] as const

export type ReconciliationMode = (typeof RECONCILIATION_MODES)[number]

export const CONNECTION_STATUSES = [
  'pending_verification',
  'active',
  'auth_error',
  'rate_limited',
  'disconnected',
  'revoked',
] as const

export type ConnectionStatus = (typeof CONNECTION_STATUSES)[number]

export const CONNECTION_AUTH_TYPES = [
  'admin_api_key',
  'gcp_service_account_json',
  'api_key_balance_only',
] as const

export type ConnectionAuthType = (typeof CONNECTION_AUTH_TYPES)[number]

export type SupportedConnectionProvider = Exclude<WorkloadProvider, 'together'>

export interface ProviderCapabilities {
  usageApi: boolean
  costApi: boolean
  balanceOnly: boolean
  requiresEnterprisePlan: boolean
  requiresGcpBillingExport: boolean
}

export interface ProviderCapabilitySpec {
  provider: SupportedConnectionProvider
  label: string
  priority: 1 | 2 | 3 | 4 | 5
  authType: ConnectionAuthType
  credentialLabel: string
  usageEndpoint: string | null
  costEndpoint: string | null
  balanceEndpoint: string | null
  requiredPermissions: string
  paginationSupport: string
  dateLimits: string
  historicalAvailable: string
  actualCostAvailable: 'yes' | 'via_gcp_bigquery' | 'enterprise_monthly_only' | 'no'
  restrictions: string[]
  revocationUrl: string
  capabilities: ProviderCapabilities
}

export const PROVIDER_CAPABILITY_MATRIX: readonly ProviderCapabilitySpec[] = [
  {
    provider: 'openai',
    label: 'OpenAI',
    priority: 1,
    authType: 'admin_api_key',
    credentialLabel: 'Organization Admin API Key (read-only usage scope)',
    usageEndpoint: 'GET https://api.openai.com/v1/organization/usage/completions',
    costEndpoint: 'GET https://api.openai.com/v1/organization/costs',
    balanceEndpoint: null,
    requiredPermissions:
      'Organization Admin Key with api.usage.read permission. Standard project inference keys are rejected.',
    paginationSupport: 'Cursor via next_page -> page query parameter.',
    dateLimits: 'Usage: 1m (max 1440), 1h (max 168), 1d (max 31). Costs: 1d (limit 1–180).',
    historicalAvailable: 'Yes (bounded by OpenAI retention; TokenTrim stores synced buckets).',
    actualCostAvailable: 'yes',
    restrictions: [
      'Shared organization admin rate limits (429); exponential backoff required.',
      'amount.value in /costs may serialize as number or decimal string.',
      'Requires organization-level admin key rather than a project key.',
    ],
    revocationUrl: 'https://platform.openai.com/settings/organization/admin-keys',
    capabilities: {
      usageApi: true,
      costApi: true,
      balanceOnly: false,
      requiresEnterprisePlan: false,
      requiresGcpBillingExport: false,
    },
  },
  {
    provider: 'anthropic',
    label: 'Anthropic',
    priority: 2,
    authType: 'admin_api_key',
    credentialLabel: 'Console Admin API Key (sk-ant-admin...)',
    usageEndpoint:
      'GET https://api.anthropic.com/v1/organizations/analytics/usage (legacy: /v1/organizations/usage_report/messages)',
    costEndpoint:
      'GET https://api.anthropic.com/v1/organizations/analytics/cost (legacy: /v1/organizations/cost_report)',
    balanceEndpoint: null,
    requiredPermissions:
      'Claude Console Organization or Enterprise Admin API key with Usage and cost reports permission. Workspace keys and consumer/Team plans are unsupported.',
    paginationSupport: 'Cursor via has_more + next_page -> page query parameter.',
    dateLimits: 'RFC 3339 starting_at / ending_at; legacy cost_report returns 1d buckets.',
    historicalAvailable: 'Yes (subject to Anthropic organization retention).',
    actualCostAvailable: 'yes',
    restrictions: [
      'Analytics endpoints require beta header anthropic-beta: analytics-usage-cost-2026-08-24 and may evolve.',
      'Legacy /cost_report reports USD amounts in cents (converted deterministically to USD).',
      'Unavailable on individual consumer accounts or claude.ai Team plans.',
    ],
    revocationUrl: 'https://console.anthropic.com/settings/admin-keys',
    capabilities: {
      usageApi: true,
      costApi: true,
      balanceOnly: false,
      requiresEnterprisePlan: false,
      requiresGcpBillingExport: false,
    },
  },
  {
    provider: 'google',
    label: 'Google Gemini (Cloud Billing)',
    priority: 3,
    authType: 'gcp_service_account_json',
    credentialLabel: 'GCP Service Account JSON (BigQuery Data Viewer + Job User)',
    usageEndpoint:
      'BigQuery Detailed Cloud Billing Export (operational metrics only via Cloud Monitoring)',
    costEndpoint: 'BigQuery SQL over gcp_billing_export_v1_* (linked GCP Cloud Billing)',
    balanceEndpoint: null,
    requiredPermissions:
      'AI Studio or Vertex AI project linked to GCP Cloud Billing with Detailed usage cost export enabled. Read-only service account limited to the billing dataset.',
    paginationSupport: 'BigQuery query job pagination (pageToken / maxResults).',
    dateLimits: 'Bounded to <= 92 days per sync chunk with mandatory maximumBytesBilled cap.',
    historicalAvailable: 'Only from the date BigQuery billing export was enabled.',
    actualCostAvailable: 'via_gcp_bigquery',
    restrictions: [
      'Direct Google AI Studio API keys do NOT expose billing or historical spend endpoints.',
      'Cloud Monitoring reports token/request telemetry, not currency dollars.',
      'Live BigQuery import requires external GCP project IAM + billing export setup.',
    ],
    revocationUrl: 'https://console.cloud.google.com/iam-admin/serviceaccounts',
    capabilities: {
      usageApi: false,
      costApi: true,
      balanceOnly: false,
      requiresEnterprisePlan: false,
      requiresGcpBillingExport: true,
    },
  },
  {
    provider: 'mistral',
    label: 'Mistral (Enterprise)',
    priority: 4,
    authType: 'admin_api_key',
    credentialLabel: 'Enterprise Admin API Key (x-api-key)',
    usageEndpoint: 'POST https://api.mistral.ai/v1/admin/usage/query',
    costEndpoint: 'GET https://api.mistral.ai/v1/admin/usage',
    balanceEndpoint: null,
    requiredPermissions:
      'Mistral Enterprise plan with Admin API key. Standard inference keys are rejected.',
    paginationSupport: 'Native pagination on POST /v1/admin/usage/query; monthly payload on GET /usage.',
    dateLimits: 'ISO-8601 start (inclusive) / end (exclusive) for query; month/year for GET /usage.',
    historicalAvailable: 'Enterprise plan retention window.',
    actualCostAvailable: 'enterprise_monthly_only',
    restrictions: [
      'POST /v1/admin/usage/query returns raw quantities ONLY — never prices or currency.',
      'Non-USD billing currencies (e.g. EUR) are preserved verbatim and never converted using guessed FX rates.',
      'Non-Enterprise Mistral accounts should use manual workload entry or AI intake.',
    ],
    revocationUrl: 'https://console.mistral.ai/admin',
    capabilities: {
      usageApi: true,
      costApi: true,
      balanceOnly: false,
      requiresEnterprisePlan: true,
      requiresGcpBillingExport: false,
    },
  },
  {
    provider: 'deepseek',
    label: 'DeepSeek (Balance Only)',
    priority: 5,
    authType: 'api_key_balance_only',
    credentialLabel: 'DeepSeek API Key (balance readout only)',
    usageEndpoint: null,
    costEndpoint: null,
    balanceEndpoint: 'GET https://api.deepseek.com/user/balance',
    requiredPermissions: 'Standard API key. DeepSeek does NOT expose historical usage or billing endpoints.',
    paginationSupport: 'Not applicable (point-in-time balance snapshot only).',
    dateLimits: 'Current account balance only; no historical range queries.',
    historicalAvailable: 'No. Only point-in-time balance snapshots can be captured going forward.',
    actualCostAvailable: 'no',
    restrictions: [
      'Cannot retrieve per-model tokens, request counts, or historical invoices.',
      'Balance snapshots are NEVER summed as AI spend or substituted for itemized costs.',
      'Use manual workloads, AI intake, or app-side response usage logging for model-level math.',
    ],
    revocationUrl: 'https://platform.deepseek.com/api_keys',
    capabilities: {
      usageApi: false,
      costApi: false,
      balanceOnly: true,
      requiresEnterprisePlan: false,
      requiresGcpBillingExport: false,
    },
  },
] as const

export interface NormalizedUsageRecord {
  id: string
  workspaceId: string
  connectionId: string | null
  workloadId: string | null
  source: UsageDataSource
  completeness: UsageCompleteness
  provider: WorkloadProvider
  accountRef: string | null
  rawModelId: string | null
  resolvedCatalogId: string | null
  externalScopeKey: string
  periodStart: string
  periodEnd: string
  granularity: '1m' | '1h' | '1d' | 'month' | 'snapshot'
  requests: number | null
  inputTokens: number | null
  uncachedInputTokens: number | null
  cachedInputTokens: number | null
  cacheWriteTokens: number | null
  outputTokens: number | null
  currency: string
  providerReportedCost: number | null
  providerReportedCostUsd: number | null
  calculatedEstimatedCostUsd: number | null
  serviceTier: string
  isBatch: boolean | null
  syncRunId: string | null
  syncedAt: string | null
  idempotencyKey: string
  provenanceNote: string
}

export interface ProviderUsageBucket {
  id: string
  connectionId: string
  provider: SupportedConnectionProvider
  periodStart: string
  periodEnd: string
  granularity: '1m' | '1h' | '1d' | 'month'
  rawModelId: string | null
  resolvedCatalogId: string | null
  externalScopeKey: string
  serviceTier: string
  isBatch: boolean | null
  requests: number | null
  inputTokens: number | null
  uncachedInputTokens: number | null
  cachedInputTokens: number | null
  cacheWriteTokens: number | null
  outputTokens: number | null
  calculatedEstimatedCostUsd: number | null
  completeness: Extract<UsageCompleteness, 'tokens_only_estimated' | 'partial_or_unmapped'>
  idempotencyKey: string
  syncedAt: string
}

export interface ProviderCostBucket {
  id: string
  connectionId: string
  provider: SupportedConnectionProvider
  periodStart: string
  periodEnd: string
  lineItem: string
  rawModelId: string | null
  externalScopeKey: string
  currency: string
  reportedAmount: number
  reportedAmountUsd: number | null
  completeness: Extract<UsageCompleteness, 'complete_actual' | 'cost_only_unattributed'>
  idempotencyKey: string
  syncedAt: string
}

export interface BalanceSnapshot {
  id: string
  connectionId: string
  provider: SupportedConnectionProvider
  currency: string
  isAvailable: boolean
  totalBalance: number
  grantedBalance: number | null
  toppedUpBalance: number | null
  capturedAt: string
}

export interface ProviderConnectionSummary {
  id: string
  workspaceId: string
  provider: SupportedConnectionProvider
  displayLabel: string
  authType: ConnectionAuthType
  keyFingerprint: string
  externalAccountRef: string | null
  capabilities: ProviderCapabilities
  status: ConnectionStatus
  lastVerifiedAt: string | null
  lastSyncedAt: string | null
  lastErrorCode: string | null
  createdAt: string
  updatedAt: string
}

export interface SyncRunRecord {
  id: string
  connectionId: string
  workspaceId: string
  runType: 'initial_backfill' | 'incremental' | 'manual_retry' | 'reconciliation'
  stream: 'usage' | 'cost' | 'balance'
  windowStart: string
  windowEnd: string
  status: 'queued' | 'running' | 'succeeded' | 'partial' | 'failed' | 'cancelled'
  pageCursor: string | null
  recordsFetched: number
  recordsUpserted: number
  attemptCount: number
  errorCode: string | null
  errorSummary: string | null
  startedAt: string | null
  finishedAt: string | null
  createdAt: string
}

export interface HybridSpendSummary {
  periodStart: string
  periodEnd: string
  actualSpendUsd: number | null
  nonUsdActualTotals: Record<string, number>
  calculatedBaselineSpendUsd: number | null
  estimatedStandaloneSpendUsd: number | null
  hypotheticalOptimizedSpendUsd: number | null
  verifiedRealizedSavingsUsd: number | null
  varianceActualVsEstimatedUsd: number | null
  includedManualWorkloadIds: string[]
  excludedShadowWorkloadIds: string[]
  unmappedUsageBucketCount: number
  lastSyncedAt: string | null
  dataSourcesPresent: UsageDataSource[]
}
