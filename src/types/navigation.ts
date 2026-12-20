export type PageId =
  | 'Overview'
  | 'Workloads'
  | 'Optimization'
  | 'Model Catalog'
  | 'Reports'
  | 'Audit Report'
  | 'Cost Simulator'
  | 'Token Inspector'
  | 'API Gateways'
  | 'Provider Connections'
  | 'Account & Security'
  | 'Settings'

export interface WorkspacePreferences {
  workspaceName: string
  currency: 'USD'
  density: 'high' | 'comfortable'
  timezone: string
  retainRawSnapshotsDays: '30' | '90' | 'local_session'
  requireReportPreviewDisclaimer: boolean
  notifyPriceChanges: boolean
  notifyDeprecations: boolean
  notifyIncompleteAssumptions: boolean
}

export const PREFERENCES_STORAGE_KEY = 'tokentrim.preferences.v1'

export const DEFAULT_PREFERENCES: WorkspacePreferences = {
  workspaceName: 'Local Workspace',
  currency: 'USD',
  density: 'high',
  timezone: 'UTC',
  retainRawSnapshotsDays: '30',
  requireReportPreviewDisclaimer: true,
  notifyPriceChanges: true,
  notifyDeprecations: true,
  notifyIncompleteAssumptions: false,
}

export function loadWorkspacePreferences(): WorkspacePreferences {
  if (typeof window === 'undefined') {
    return DEFAULT_PREFERENCES
  }

  try {
    const raw = window.localStorage.getItem(PREFERENCES_STORAGE_KEY)
    if (!raw) return DEFAULT_PREFERENCES
    const parsed = JSON.parse(raw) as Partial<WorkspacePreferences>
    return {
      ...DEFAULT_PREFERENCES,
      ...parsed,
      workspaceName:
        typeof parsed.workspaceName === 'string' && parsed.workspaceName.trim().length > 0
          ? parsed.workspaceName.trim()
          : DEFAULT_PREFERENCES.workspaceName,
      currency: 'USD',
    }
  } catch {
    return DEFAULT_PREFERENCES
  }
}

export function saveWorkspacePreferences(prefs: WorkspacePreferences): boolean {
  if (typeof window === 'undefined') return false
  try {
    window.localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(prefs))
    return true
  } catch {
    return false
  }
}
