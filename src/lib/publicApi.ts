import type {
  CreatePublicReportSuccess,
  GetPublicReportSuccess,
  LeadOrReportApiError,
  LeadSubmissionInput,
  LeadSubmissionSuccess,
  PublicReportPayload,
  StorageMode,
} from './leadAndReportSchemas.ts'

export interface StorageStatusSuccess {
  ok: true
  storageMode: StorageMode
}

export async function fetchStorageStatus(): Promise<StorageStatusSuccess | null> {
  try {
    const response = await fetch('/api/storage-status', { method: 'GET' })
    if (!response.ok) return null
    const data = (await response.json()) as Partial<StorageStatusSuccess>
    if (data.ok && data.storageMode) {
      return { ok: true, storageMode: data.storageMode }
    }
    return null
  } catch {
    return null
  }
}

export type SubmitLeadResponse =
  | LeadSubmissionSuccess
  | (LeadOrReportApiError & { status?: number })

export async function submitLead(
  input: Omit<LeadSubmissionInput, 'reportId'> & { reportId?: string | null },
): Promise<SubmitLeadResponse> {
  try {
    const response = await fetch('/api/leads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    })

    const data = (await response.json().catch(() => null)) as
      | LeadSubmissionSuccess
      | LeadOrReportApiError
      | null

    if (!data) {
      return {
        ok: false,
        code: 'DB_ERROR',
        error: 'Received an empty or invalid response from the server.',
        status: response.status,
      }
    }

    if (!data.ok) {
      return { ...data, status: response.status }
    }

    return data
  } catch {
    return {
      ok: false,
      code: 'DB_ERROR',
      error: 'Unable to reach the server right now. Check your connection and retry.',
    }
  }
}

export type CreatePublicReportResponse =
  | CreatePublicReportSuccess
  | (LeadOrReportApiError & { status?: number })

export async function createShareablePublicReport(
  payload: PublicReportPayload,
): Promise<CreatePublicReportResponse> {
  try {
    const response = await fetch('/api/reports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })

    const data = (await response.json().catch(() => null)) as
      | CreatePublicReportSuccess
      | LeadOrReportApiError
      | null

    if (!data) {
      return {
        ok: false,
        code: 'DB_ERROR',
        error: 'Unable to create shareable report due to an unexpected server response.',
        status: response.status,
      }
    }

    if (!data.ok) {
      return { ...data, status: response.status }
    }

    return data
  } catch {
    return {
      ok: false,
      code: 'DB_ERROR',
      error: 'Network error while creating shareable report.',
    }
  }
}

export type GetPublicReportResponse =
  | GetPublicReportSuccess
  | (LeadOrReportApiError & { status?: number })

export async function fetchPublicReport(
  reportId: string,
): Promise<GetPublicReportResponse> {
  try {
    const response = await fetch(`/api/reports/${encodeURIComponent(reportId)}`, {
      method: 'GET',
    })

    const data = (await response.json().catch(() => null)) as
      | GetPublicReportSuccess
      | LeadOrReportApiError
      | null

    if (!data) {
      return {
        ok: false,
        code: 'DB_ERROR',
        error: 'Unable to load this report right now.',
        status: response.status,
      }
    }

    if (!data.ok) {
      return { ...data, status: response.status }
    }

    return data
  } catch {
    return {
      ok: false,
      code: 'DB_ERROR',
      error: 'Network error while loading this shared report.',
    }
  }
}
