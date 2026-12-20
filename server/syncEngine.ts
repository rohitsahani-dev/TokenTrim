import type {
  BalanceSnapshot,
  ProviderCostBucket,
  ProviderUsageBucket,
  SupportedConnectionProvider,
} from '../src/types/usageIntelligence.ts'
import { createAnthropicConnector } from './connectors/anthropic.ts'
import { createOpenAiConnector } from './connectors/openai.ts'
import {
  createDeepSeekConnector,
  createGoogleGeminiConnector,
  createMistralConnector,
} from './connectors/otherProviders.ts'
import {
  ConnectorError,
  type FetchLike,
  type ProviderConnector,
} from './connectors/types.ts'

export function getConnectorForProvider(
  provider: SupportedConnectionProvider,
  fetchImpl?: FetchLike,
): ProviderConnector {
  switch (provider) {
    case 'openai':
      return createOpenAiConnector(fetchImpl)
    case 'anthropic':
      return createAnthropicConnector(fetchImpl)
    case 'google':
      return createGoogleGeminiConnector()
    case 'mistral':
      return createMistralConnector(fetchImpl)
    case 'deepseek':
      return createDeepSeekConnector(fetchImpl)
  }
}

export interface SyncRunOutcome {
  status: 'succeeded' | 'partial' | 'failed'
  usageBuckets: Array<Omit<ProviderUsageBucket, 'id' | 'syncedAt'>>
  costBuckets: Array<Omit<ProviderCostBucket, 'id' | 'syncedAt'>>
  balanceSnapshot: Omit<BalanceSnapshot, 'id'> | null
  recordsFetched: number
  errorCode: string | null
  errorSummary: string | null
  nextCursor: string | null
  disableConnectionAsAuthError: boolean
}

async function withBackoff<T>(
  operation: () => Promise<T>,
  maxAttempts = 3,
  sleepFn: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<T> {
  let attempt = 0
  while (true) {
    attempt += 1
    try {
      return await operation()
    } catch (error) {
      if (
        !(error instanceof ConnectorError) ||
        !error.retryable ||
        attempt >= maxAttempts
      ) {
        throw error
      }
      const baseMs = error.retryAfterSeconds
        ? Math.min(error.retryAfterSeconds * 1000, 30_000)
        : 500 * Math.pow(2, attempt - 1)
      const jitterMs = Math.floor(Math.random() * 250)
      await sleepFn(baseMs + jitterMs)
    }
  }
}

/**
 * Executes a bounded, paginated provider sync across usage/cost/balance streams.
 * Stops immediately on 401/403 so callers transition connection status to `auth_error`
 * instead of retrying revoked credentials in a loop.
 */
export async function runProviderSync(options: {
  connector: ProviderConnector
  credential: string
  connectionId: string
  periodStart: string
  periodEnd: string
  maxPagesPerStream?: number
  sleepFn?: (ms: number) => Promise<void>
}): Promise<SyncRunOutcome> {
  const maxPages = options.maxPagesPerStream ?? 10
  const usageBuckets: Array<Omit<ProviderUsageBucket, 'id' | 'syncedAt'>> = []
  const costBuckets: Array<Omit<ProviderCostBucket, 'id' | 'syncedAt'>> = []
  let balanceSnapshot: Omit<BalanceSnapshot, 'id'> | null = null
  let lastErrorCode: string | null = null
  let lastErrorSummary: string | null = null
  let nextCursor: string | null = null
  let disableConnectionAsAuthError = false

  try {
    if (options.connector.fetchUsagePage) {
      let cursor: string | null = null
      for (let page = 0; page < maxPages; page++) {
        const result = await withBackoff(
          () =>
            options.connector.fetchUsagePage!(options.credential, {
              connectionId: options.connectionId,
              periodStart: options.periodStart,
              periodEnd: options.periodEnd,
              pageCursor: cursor,
            }),
          3,
          options.sleepFn,
        )
        usageBuckets.push(...result.items)
        cursor = result.nextCursor
        nextCursor = cursor
        if (!cursor) break
      }
    }

    if (options.connector.fetchCostPage) {
      let cursor: string | null = null
      for (let page = 0; page < maxPages; page++) {
        const result = await withBackoff(
          () =>
            options.connector.fetchCostPage!(options.credential, {
              connectionId: options.connectionId,
              periodStart: options.periodStart,
              periodEnd: options.periodEnd,
              pageCursor: cursor,
            }),
          3,
          options.sleepFn,
        )
        costBuckets.push(...result.items)
        cursor = result.nextCursor
        if (!cursor) break
      }
    }

    if (options.connector.fetchBalance) {
      balanceSnapshot = await withBackoff(
        () => options.connector.fetchBalance!(options.credential, options.connectionId),
        2,
        options.sleepFn,
      )
    }
  } catch (error) {
    if (error instanceof ConnectorError) {
      lastErrorCode = error.code
      lastErrorSummary = error.message
      disableConnectionAsAuthError =
        error.code === 'INVALID_CREDENTIAL' || error.code === 'INSUFFICIENT_PERMISSIONS'
    } else {
      lastErrorCode = 'PROVIDER_ERROR'
      lastErrorSummary = 'Unexpected failure while synchronizing provider data.'
    }
  }

  const recordsFetched =
    usageBuckets.length + costBuckets.length + (balanceSnapshot ? 1 : 0)

  const status: SyncRunOutcome['status'] = lastErrorCode
    ? recordsFetched > 0
      ? 'partial'
      : 'failed'
    : 'succeeded'

  return {
    status,
    usageBuckets,
    costBuckets,
    balanceSnapshot,
    recordsFetched,
    errorCode: lastErrorCode,
    errorSummary: lastErrorSummary,
    nextCursor,
    disableConnectionAsAuthError,
  }
}

/**
 * Returns default incremental sync window with a 72-hour overlap rewind to capture
 * delayed provider usage buckets and billing adjustments safely via idempotent upsert.
 */
export function computeIncrementalSyncWindow(
  lastSyncedAt: string | null,
  now: Date = new Date(),
  backfillDays = 30,
): { periodStart: string; periodEnd: string; runType: 'initial_backfill' | 'incremental' } {
  const periodEnd = now.toISOString()
  if (!lastSyncedAt) {
    const start = new Date(now.getTime() - backfillDays * 86_400_000)
    return { periodStart: start.toISOString(), periodEnd, runType: 'initial_backfill' }
  }
  const lastMs = new Date(lastSyncedAt).getTime()
  const overlapStart = new Date(lastMs - 72 * 3_600_000)
  return { periodStart: overlapStart.toISOString(), periodEnd, runType: 'incremental' }
}
