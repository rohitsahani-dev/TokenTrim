import type {
  BalanceSnapshot,
  ProviderCapabilities,
  ProviderCostBucket,
  ProviderUsageBucket,
  SupportedConnectionProvider,
} from '../../src/types/usageIntelligence.ts'

export type ConnectorErrorCode =
  | 'INVALID_CREDENTIAL'
  | 'INSUFFICIENT_PERMISSIONS'
  | 'RATE_LIMITED'
  | 'UNSUPPORTED_CAPABILITY'
  | 'PROVIDER_ERROR'
  | 'TIMEOUT'
  | 'INVALID_RESPONSE'

export class ConnectorError extends Error {
  readonly code: ConnectorErrorCode
  readonly retryable: boolean
  readonly retryAfterSeconds: number | null
  readonly status: number | null

  constructor(options: {
    code: ConnectorErrorCode
    message: string
    retryable: boolean
    retryAfterSeconds?: number | null
    status?: number | null
  }) {
    super(options.message)
    this.name = 'ConnectorError'
    this.code = options.code
    this.retryable = options.retryable
    this.retryAfterSeconds = options.retryAfterSeconds ?? null
    this.status = options.status ?? null
  }
}

export interface ConnectorVerifyResult {
  ok: true
  capabilities: ProviderCapabilities
  externalAccountRef: string | null
  note: string
}

export interface PaginatedFetchResult<T> {
  items: T[]
  nextCursor: string | null
}

export interface ProviderFetchWindow {
  connectionId: string
  periodStart: string // ISO-8601 UTC inclusive
  periodEnd: string // ISO-8601 UTC exclusive
  pageCursor?: string | null
  limit?: number
}

export interface ProviderConnector {
  readonly provider: SupportedConnectionProvider
  verify(credential: string): Promise<ConnectorVerifyResult>
  fetchUsagePage?(
    credential: string,
    window: ProviderFetchWindow,
  ): Promise<PaginatedFetchResult<Omit<ProviderUsageBucket, 'id' | 'syncedAt'>>>
  fetchCostPage?(
    credential: string,
    window: ProviderFetchWindow,
  ): Promise<PaginatedFetchResult<Omit<ProviderCostBucket, 'id' | 'syncedAt'>>>
  fetchBalance?(
    credential: string,
    connectionId: string,
  ): Promise<Omit<BalanceSnapshot, 'id'>>
}

export type FetchLike = typeof fetch

export async function fetchOfficialJson(
  url: URL,
  allowedHosts: ReadonlySet<string>,
  init: RequestInit,
  options: { fetchImpl?: FetchLike; timeoutMs?: number } = {},
): Promise<unknown> {
  // SSRF defense: enforce official HTTPS origins only
  if (url.protocol !== 'https:' || !allowedHosts.has(url.hostname)) {
    throw new ConnectorError({
      code: 'PROVIDER_ERROR',
      message: 'Blocked outbound request to an unapproved host.',
      retryable: false,
    })
  }

  const fetchImpl = options.fetchImpl ?? fetch
  const timeoutMs = options.timeoutMs ?? 20_000
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const response = await fetchImpl(url.toString(), {
      ...init,
      signal: controller.signal,
    })

    if (response.status === 401) {
      throw new ConnectorError({
        code: 'INVALID_CREDENTIAL',
        message: 'Provider rejected credentials (401 Unauthorized). Check that an active key was supplied.',
        retryable: false,
        status: 401,
      })
    }

    if (response.status === 403) {
      throw new ConnectorError({
        code: 'INSUFFICIENT_PERMISSIONS',
        message:
          'Provider denied access (403 Forbidden). Verify that the credential has organization-level read-only usage/billing permissions.',
        retryable: false,
        status: 403,
      })
    }

    if (response.status === 429) {
      const retryHeader = response.headers.get('retry-after')
      const parsedRetry = retryHeader ? Number(retryHeader) : NaN
      throw new ConnectorError({
        code: 'RATE_LIMITED',
        message: 'Provider rate limit reached (429 Too Many Requests). Sync will back off and retry.',
        retryable: true,
        retryAfterSeconds: Number.isFinite(parsedRetry) && parsedRetry > 0 ? parsedRetry : 30,
        status: 429,
      })
    }

    if (response.status >= 500) {
      throw new ConnectorError({
        code: 'PROVIDER_ERROR',
        message: `Provider returned temporary server error (${response.status}).`,
        retryable: true,
        status: response.status,
      })
    }

    if (!response.ok) {
      throw new ConnectorError({
        code: 'PROVIDER_ERROR',
        message: `Provider request failed with status ${response.status}.`,
        retryable: false,
        status: response.status,
      })
    }

    try {
      return await response.json()
    } catch {
      throw new ConnectorError({
        code: 'INVALID_RESPONSE',
        message: 'Provider returned invalid JSON.',
        retryable: false,
        status: response.status,
      })
    }
  } catch (error) {
    if (error instanceof ConnectorError) throw error
    if (error instanceof Error && error.name === 'AbortError') {
      throw new ConnectorError({
        code: 'TIMEOUT',
        message: 'Provider API request timed out.',
        retryable: true,
      })
    }
    throw new ConnectorError({
      code: 'PROVIDER_ERROR',
      message: 'Network failure while contacting official provider endpoint.',
      retryable: true,
    })
  } finally {
    clearTimeout(timer)
  }
}

export function parseFlexibleDecimal(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value.trim())
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

export function safeNonNegativeInt(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return Math.round(value)
  }
  return null
}
