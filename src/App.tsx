import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Boxes,
  CheckCircle2,
  Cpu,
  Database,
  FileBarChart2,
  Gauge,
  Layers,
  LayoutDashboard,
  Link2,
  Menu,
  Pencil,
  Plus,
  ScanSearch,
  Search,
  Server,
  Settings,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  TrendingDown,
  Wallet,
  X,
  Zap,
} from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { ParticleBarChart } from './components/ParticleBarChart'
import { PARTICLE_SERIES_COLORS } from './components/particleChartLayout'
import { ParticleSpendChart } from './components/ParticleSpendChart'
import { usePrefersReducedMotion } from './components/usePrefersReducedMotion'
import { WorkloadModal } from './components/WorkloadModal'
import { WorkloadsTable } from './components/WorkloadsTable'
import { AccountSecurityView } from './components/views/AccountSecurityView'
import { ApiGatewaysView } from './components/views/ApiGatewaysView'
import { AuditReportView } from './components/views/AuditReportView'
import { CostSimulatorView } from './components/views/CostSimulatorView'
import { ModelCatalogView } from './components/views/ModelCatalogView'
import { OptimizationView } from './components/views/OptimizationView'
import { ProviderConnectionsView } from './components/views/ProviderConnectionsView'
import { PublicReportView } from './components/views/PublicReportView'
import { ReportsView } from './components/views/ReportsView'
import { SettingsView } from './components/views/SettingsView'
import { TokenInspectorView } from './components/views/TokenInspectorView'
import {
  loadSavedReports,
  saveReports,
  type ReportRecord,
} from './components/views/reportsHelpers'
import {
  compactFormatter,
  formatEngineStatusLabel,
  formatUsd,
  numberFormatter,
  sumLeverSavings,
  summarizePortfolioDisplay,
} from './components/views/sharedHelpers'
import { KpiCard, ProviderBadge } from './components/views/sharedMetrics'
import {
  DEFAULT_SIMULATOR_CONFIG,
  buildCostOptionsFromConfig,
  type GlobalSimulatorConfig,
} from './components/views/simulatorHelpers'
import { CATALOG_RESEARCH_DATE, MODEL_CATALOG } from './data/modelCatalog'
import { assessPortfolioCosts } from './lib/costEngine'
import { DEFAULT_SEED_WORKLOADS, loadWorkloads, saveWorkloads } from './lib/workloadStorage'
import {
  createWorkloadRecord,
  deleteWorkloadRecord,
  updateWorkloadRecord,
} from './lib/workloadValidation'
import type { WorkloadCostAssessment, WorkloadCostOptions } from './types/costEngine'
import type { CatalogProviderId } from './types/modelCatalog'
import {
  loadWorkspacePreferences,
  saveWorkspacePreferences,
  type PageId,
  type WorkspacePreferences,
} from './types/navigation'
import {
  PROVIDER_META,
  TASK_TYPES,
  TASK_TYPE_LABELS,
  WORKLOAD_PROVIDERS,
  type TaskType,
  type Workload,
  type WorkloadInput,
  type WorkloadProvider,
} from './types/workload'

type OverviewChartMode = 'cost_comparison' | 'particle_bars' | 'configured_tokens'
type SnapshotFilter = 'all' | 'cache_ready' | 'batch_ready'

interface NavGroup {
  heading: string
  items: Array<{ label: Exclude<PageId, 'Audit Report'>; icon: typeof LayoutDashboard }>
}

const navigationGroups: NavGroup[] = [
  {
    heading: 'Monitoring',
    items: [
      { label: 'Overview', icon: LayoutDashboard },
      { label: 'Workloads', icon: Activity },
      { label: 'Optimization', icon: Zap },
      { label: 'Model Catalog', icon: Boxes },
    ],
  },
  {
    heading: 'Analytics',
    items: [
      { label: 'Reports', icon: FileBarChart2 },
      { label: 'Cost Simulator', icon: SlidersHorizontal },
      { label: 'Token Inspector', icon: ScanSearch },
    ],
  },
  {
    heading: 'Management',
    items: [
      { label: 'Provider Connections', icon: Link2 },
      { label: 'API Gateways', icon: Server },
      { label: 'Account & Security', icon: ShieldCheck },
      { label: 'Settings', icon: Settings },
    ],
  },
]

function TokenTrimLogoMark() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M4 6.5C4 5.12 5.12 4 6.5 4H17.5C18.88 4 20 5.12 20 6.5V9.5L13.5 16H4V6.5Z"
        fill="#b7f357"
      />
      <path
        d="M11.5 20H17.5C18.88 20 20 18.88 20 17.5V12.5L12.5 20H11.5Z"
        fill="#8b7cf6"
      />
    </svg>
  )
}

function NodeDiagramGraphic() {
  return (
    <svg
      width="92"
      height="54"
      viewBox="0 0 92 54"
      fill="none"
      aria-hidden="true"
      className="hidden shrink-0 sm:block"
    >
      <path
        d="M14 27H40M40 27C47 27 49 11 58 11H76M40 27H76M40 27C47 27 49 43 58 43H76"
        stroke="rgba(255,255,255,0.16)"
        strokeWidth="1.5"
      />
      <circle cx="14" cy="27" r="4" fill="#171b24" stroke="#9ca3af" strokeWidth="1.5" />
      <circle cx="40" cy="27" r="4" fill="#171b24" stroke="#8b7cf6" strokeWidth="1.5" />
      <circle cx="76" cy="11" r="4" fill="#b7f357" />
      <circle cx="76" cy="27" r="4" fill="#8b7cf6" />
      <circle cx="76" cy="43" r="4" fill="#65c9a6" />
    </svg>
  )
}

function readPublicReportIdFromLocation(): string | null {
  if (typeof window === 'undefined') return null
  const match = window.location.pathname.match(/^\/r\/([^/]+)\/?$/)
  return match?.[1] ? decodeURIComponent(match[1]) : null
}

function App() {
  const [publicReportId, setPublicReportId] = useState<string | null>(() =>
    readPublicReportIdFromLocation(),
  )
  const [activePage, setActivePage] = useState<PageId>('Overview')
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [editingWorkload, setEditingWorkload] = useState<Workload | null>(null)
  const [workloads, setWorkloads] = useState<Workload[]>(() => loadWorkloads())
  const [savedReports, setSavedReports] = useState<ReportRecord[]>(() => loadSavedReports())
  const [storageWarning, setStorageWarning] = useState<string | null>(null)

  const [preferences, setPreferences] = useState<WorkspacePreferences>(() =>
    loadWorkspacePreferences(),
  )
  const [simulatorConfig, setSimulatorConfig] = useState<GlobalSimulatorConfig>(
    DEFAULT_SIMULATOR_CONFIG,
  )
  const [catalogProviderFilter, setCatalogProviderFilter] = useState<
    CatalogProviderId | 'all'
  >('all')
  const [selectedCatalogId, setSelectedCatalogId] = useState<string | null>(null)
  const [activeAuditReport, setActiveAuditReport] = useState<ReportRecord | null>(null)

  const [searchQuery, setSearchQuery] = useState('')
  const [providerFilter, setProviderFilter] = useState<WorkloadProvider | 'all'>('all')
  const [taskFilter, setTaskFilter] = useState<TaskType | 'all'>('all')
  const [chartMode, setChartMode] = useState<OverviewChartMode>('cost_comparison')
  const [tokenChartStyle, setTokenChartStyle] = useState<'particle' | 'standard'>('particle')
  const [snapshotFilter, setSnapshotFilter] = useState<SnapshotFilter>('all')
  const prefersReducedMotion = usePrefersReducedMotion()

  const globalSearchRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        globalSearchRef.current?.focus()
      }
    }
    window.addEventListener('keydown', handleShortcut)
    return () => window.removeEventListener('keydown', handleShortcut)
  }, [])

  useEffect(() => {
    const handlePopState = () => {
      setPublicReportId(readPublicReportIdFromLocation())
    }
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  useEffect(() => {
    if (!mobileNavOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileNavOpen(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [mobileNavOpen])

  const openPublicReportRoute = (reportId: string) => {
    if (typeof window !== 'undefined') {
      window.history.pushState({}, '', `/r/${encodeURIComponent(reportId)}`)
    }
    setPublicReportId(reportId)
  }

  const returnToWorkspaceFromPublicReport = () => {
    if (typeof window !== 'undefined') {
      window.history.pushState({}, '', '/')
    }
    setPublicReportId(null)
  }

  const openCreateModal = () => {
    setEditingWorkload(null)
    setModalOpen(true)
  }

  const openEditModal = (workload: Workload) => {
    setEditingWorkload(workload)
    setModalOpen(true)
  }

  const closeModal = () => {
    setModalOpen(false)
    setEditingWorkload(null)
  }

  const persistWorkloads = (nextWorkloads: Workload[]) => {
    const saved = saveWorkloads(nextWorkloads)
    setStorageWarning(
      saved
        ? null
        : 'Unable to save workloads to browser storage. Changes apply to this session only.',
    )
  }

  const handleSaveWorkload = (input: WorkloadInput, existingId?: string) => {
    if (existingId) {
      const result = updateWorkloadRecord(workloads, existingId, input)
      if (!result.ok) return
      setWorkloads(result.workloads)
      persistWorkloads(result.workloads)
      closeModal()
      return
    }

    const result = createWorkloadRecord(workloads, input)
    if (!result.ok) return
    setWorkloads(result.workloads)
    persistWorkloads(result.workloads)
    closeModal()
    setActivePage('Workloads')
  }

  const handleDeleteWorkload = (id: string) => {
    const nextWorkloads = deleteWorkloadRecord(workloads, id)
    setWorkloads(nextWorkloads)
    persistWorkloads(nextWorkloads)
  }

  const handleSelectPage = (page: PageId) => {
    setActivePage(page)
    setMobileNavOpen(false)
  }

  const handleSavePreferences = (next: WorkspacePreferences) => {
    setPreferences(next)
    saveWorkspacePreferences(next)
  }

  const handleResetWorkloadsToDemo = () => {
    const restored = [...DEFAULT_SEED_WORKLOADS]
    setWorkloads(restored)
    persistWorkloads(restored)
  }

  const handleClearAllWorkloads = () => {
    setWorkloads([])
    persistWorkloads([])
  }

  const handleInspectCatalogModel = (catalogId: string) => {
    setSelectedCatalogId(catalogId)
    setCatalogProviderFilter('all')
    setActivePage('Model Catalog')
  }

  const handleInspectProvider = (provider: CatalogProviderId) => {
    setCatalogProviderFilter(provider)
    setSelectedCatalogId(null)
    setActivePage('Model Catalog')
  }

  const handleSaveReportSnapshot = (snapshot: ReportRecord) => {
    const next = [snapshot, ...savedReports].slice(0, 12)
    setSavedReports(next)
    saveReports(next)
  }

  const handleDeleteReportSnapshot = (id: string) => {
    const next = savedReports.filter((r) => r.id !== id)
    setSavedReports(next)
    saveReports(next)
  }

  const resetFilters = () => {
    setSearchQuery('')
    setProviderFilter('all')
    setTaskFilter('all')
  }

  const portfolio = useMemo(() => {
    const sharedOptions = buildCostOptionsFromConfig(simulatorConfig)
    const optionsMap: Record<string, WorkloadCostOptions> = {}
    for (const w of workloads) {
      optionsMap[w.id] = sharedOptions
    }
    return assessPortfolioCosts(workloads, optionsMap)
  }, [workloads, simulatorConfig])

  const portfolioSummary = useMemo(
    () => summarizePortfolioDisplay(portfolio),
    [portfolio],
  )

  const assessmentsByWorkloadId = useMemo(() => {
    const map: Record<string, WorkloadCostAssessment> = {}
    for (const assessment of portfolio.workloadAssessments) {
      map[assessment.workloadId] = assessment
    }
    return map
  }, [portfolio.workloadAssessments])

  const totalMonthlyRequests = useMemo(
    () => workloads.reduce((sum, item) => sum + item.monthlyRequests, 0),
    [workloads],
  )

  const totalMonthlyTokens = useMemo(
    () =>
      workloads.reduce(
        (sum, item) =>
          sum + item.monthlyRequests * (item.avgInputTokens + item.avgOutputTokens),
        0,
      ),
    [workloads],
  )

  const activeProviders = useMemo(
    () => Array.from(new Set(workloads.map((w) => w.provider))),
    [workloads],
  )

  const providerSummaryText =
    activeProviders.length > 0
      ? activeProviders.map((p) => PROVIDER_META[p]?.label ?? p).join(' · ')
      : 'No providers configured'

  const cacheReadyCount = useMemo(
    () => workloads.filter((w) => w.cacheablePrefixShare > 0).length,
    [workloads],
  )

  const batchReadyCount = useMemo(
    () => workloads.filter((w) => w.batchEligibleShare > 0).length,
    [workloads],
  )

  const normalizedQuery = searchQuery.trim().toLowerCase()
  const hasActiveFilters =
    normalizedQuery.length > 0 || providerFilter !== 'all' || taskFilter !== 'all'

  const filteredWorkloads = useMemo(() => {
    return workloads.filter((item) => {
      if (providerFilter !== 'all' && item.provider !== providerFilter) {
        return false
      }
      if (taskFilter !== 'all' && item.taskType !== taskFilter) {
        return false
      }
      if (normalizedQuery) {
        const providerLabel = PROVIDER_META[item.provider]?.label.toLowerCase() ?? ''
        const taskLabel = TASK_TYPE_LABELS[item.taskType].toLowerCase()
        const haystack =
          `${item.name} ${item.currentModel} ${providerLabel} ${taskLabel}`.toLowerCase()
        if (!haystack.includes(normalizedQuery)) {
          return false
        }
      }
      return true
    })
  }, [workloads, providerFilter, taskFilter, normalizedQuery])

  const snapshotWorkloads = useMemo(() => {
    return workloads.filter((item) => {
      if (snapshotFilter === 'cache_ready') return item.cacheablePrefixShare > 0
      if (snapshotFilter === 'batch_ready') return item.batchEligibleShare > 0
      return true
    })
  }, [workloads, snapshotFilter])

  const overviewCostChartData = useMemo(
    () =>
      portfolio.workloadAssessments
        .filter((a) => a.unoptimizedBaselineMonthlyUsd !== null)
        .map((a) => {
          const baseline = Number((a.unoptimizedBaselineMonthlyUsd ?? 0).toFixed(2))
          const optimized = Number(
            (
              a.optimizedCompleteMonthlyUsd ??
              a.unoptimizedBaselineMonthlyUsd ??
              0
            ).toFixed(2),
          )
          return {
            name:
              a.workloadName.length > 22
                ? `${a.workloadName.slice(0, 21)}…`
                : a.workloadName,
            fullName: a.workloadName,
            baselineUsd: baseline,
            optimizedUsd: optimized,
          }
        }),
    [portfolio.workloadAssessments],
  )

  const configuredTokenChartData = useMemo(
    () =>
      workloads.map((w) => ({
        name: w.name.length > 22 ? `${w.name.slice(0, 21)}…` : w.name,
        fullName: w.name,
        inputMillions: Number(
          ((w.monthlyRequests * w.avgInputTokens) / 1_000_000).toFixed(2),
        ),
        outputMillions: Number(
          ((w.monthlyRequests * w.avgOutputTokens) / 1_000_000).toFixed(2),
        ),
      })),
    [workloads],
  )

  const substitutionOpportunity = useMemo(() => {
    let candidatesFound = 0
    let bestDeltaUsd: number | null = null
    let bestLabel = ''

    for (const assessment of portfolio.workloadAssessments) {
      const lower = assessment.costOnlyAlternativeComparisons.filter(
        (c) =>
          c.costDeltaVsCurrentBaselineUsd !== null &&
          c.costDeltaVsCurrentBaselineUsd < 0,
      )
      if (lower.length > 0) {
        candidatesFound += 1
        for (const item of lower) {
          const delta = item.costDeltaVsCurrentBaselineUsd ?? 0
          if (bestDeltaUsd === null || delta < bestDeltaUsd) {
            bestDeltaUsd = delta
            bestLabel = `${assessment.workloadName} -> ${item.displayName}`
          }
        }
      }
    }

    return { candidatesFound, bestDeltaUsd, bestLabel }
  }, [portfolio.workloadAssessments])

  const cachingSavings = useMemo(
    () => sumLeverSavings(portfolio, ['prefix_caching']),
    [portfolio],
  )
  const batchSavings = useMemo(
    () => sumLeverSavings(portfolio, ['batch_api']),
    [portfolio],
  )
  const contextLimitErrorsCount = useMemo(
    () =>
      portfolio.workloadAssessments.filter(
        (a) => a.optimizedStatus === 'invalid_workload_context_limit',
      ).length,
    [portfolio.workloadAssessments],
  )

  const mainPaddingClass =
    preferences.density === 'comfortable'
      ? 'space-y-7 p-5 sm:p-9'
      : 'space-y-6 p-4 sm:p-7'

  const renderSidebarInner = () => (
    <div className="flex h-full flex-col px-4 py-5">
      {/* Brand Lockup */}
      <div className="mb-5 flex items-center justify-between px-2">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/[0.1] bg-[#141820]">
            <TokenTrimLogoMark />
          </div>
          <div>
            <span className="font-display block text-base font-bold tracking-tight text-[#f3f5f8]">
              TokenTrim
            </span>
            <span className="block text-[11px] text-[#6b7280]">By Meterline</span>
          </div>
        </div>

        {mobileNavOpen && (
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close navigation menu"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/[0.1] bg-[#171b24] text-[#9ca3af] hover:text-white lg:hidden"
          >
            <X size={16} aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Workspace context button matching Reference 1–7 */}
      <button
        type="button"
        onClick={() => handleSelectPage('Settings')}
        className="mb-5 flex w-full items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#12151c] px-3 py-2.5 text-left transition-colors hover:border-white/[0.16]"
      >
        <div className="min-w-0">
          <p className="truncate text-xs font-medium text-[#e5e7eb]">
            {preferences.workspaceName}
          </p>
          <p className="mt-0.5 text-[11px] text-[#6b7280]">Local browser workspace</p>
        </div>
        <SlidersHorizontal size={13} className="shrink-0 text-[#6b7280]" aria-hidden="true" />
      </button>

      <nav aria-label="Primary navigation" className="space-y-5">
        {navigationGroups.map((group) => (
          <div key={group.heading}>
            <p className="mb-2 px-2.5 text-[11px] font-medium uppercase tracking-wider text-[#6b7280]">
              {group.heading}
            </p>
            <div className="space-y-1">
              {group.items.map(({ label, icon: Icon }) => {
                const isActive =
                  activePage === label ||
                  (label === 'Reports' && activePage === 'Audit Report')
                const countBadge =
                  label === 'Workloads'
                    ? workloads.length
                    : label === 'Model Catalog'
                      ? MODEL_CATALOG.length
                      : label === 'Reports'
                        ? savedReports.length + 1
                        : null

                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => handleSelectPage(label)}
                    aria-label={label}
                    aria-current={isActive ? 'page' : undefined}
                    className={`flex min-h-9 w-full items-center gap-3 rounded-lg px-3 py-1.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7f357] ${
                      isActive
                        ? 'border border-[#b7f357]/25 bg-[#b7f357]/10 font-medium text-[#b7f357]'
                        : 'border border-transparent text-[#9ca3af] hover:bg-white/[0.04] hover:text-[#f3f5f8]'
                    }`}
                  >
                    <Icon size={16} aria-hidden="true" />
                    <span className="truncate whitespace-nowrap">{label}</span>
                    {countBadge !== null && (
                      <span
                        aria-hidden="true"
                        className={`ml-auto rounded px-1.5 py-0.5 font-mono text-[11px] tabular-nums ${
                          isActive
                            ? 'bg-[#b7f357]/20 text-[#b7f357]'
                            : 'bg-white/[0.06] text-[#9ca3af]'
                        }`}
                      >
                        {countBadge}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Meterline attribution footer card */}
      <div className="mt-auto rounded-xl border border-white/[0.08] bg-[#12151c] p-4">
        <p className="font-display text-xs font-semibold text-[#f3f5f8]">
          Cut AI costs. Keep performance.
        </p>
        <p className="mt-1.5 text-xs leading-5 text-[#9ca3af]">
          Free LLM Cost Optimizer by Meterline. Deterministic pricing, caching, and batch
          modeling.
        </p>
      </div>
    </div>
  )

  if (publicReportId) {
    return (
      <PublicReportView
        reportId={publicReportId}
        onOpenWorkspace={returnToWorkspaceFromPublicReport}
      />
    )
  }

  return (
    <div className="min-h-screen bg-[#0b0d12] text-[#f3f5f8]">
      <div className="flex min-h-screen">
        {/* Desktop Sidebar */}
        <aside className="hidden w-[252px] shrink-0 flex-col border-r border-white/[0.07] bg-[#0d1016] lg:sticky lg:top-0 lg:flex lg:h-screen lg:overflow-y-auto">
          {renderSidebarInner()}
        </aside>

        {/* Mobile / Tablet Navigation Drawer */}
        {mobileNavOpen && (
          <div
            className="fixed inset-0 z-50 flex lg:hidden"
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
          >
            <div
              className="fixed inset-0 bg-[#06080c]/75 backdrop-blur-sm"
              onClick={() => setMobileNavOpen(false)}
              aria-hidden="true"
            />
            <aside className="relative z-10 flex h-full w-[272px] max-w-[85vw] flex-col border-r border-white/[0.08] bg-[#0d1016] shadow-2xl">
              {renderSidebarInner()}
            </aside>
          </div>
        )}

        {/* Main Viewport */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Top Bar */}
          <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-white/[0.07] bg-[#0b0d12]/95 px-4 backdrop-blur-sm sm:gap-6 sm:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                aria-label="Open navigation menu"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-[#12151c] text-[#9ca3af] transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7f357] lg:hidden"
              >
                <Menu size={18} aria-hidden="true" />
              </button>

              <nav
                aria-label="Breadcrumb"
                className="flex min-w-0 items-center gap-2 text-xs sm:text-sm"
              >
                <span className="hidden truncate text-[#6b7280] sm:inline">
                  {preferences.workspaceName}
                </span>
                <span aria-hidden="true" className="hidden text-[#4b5563] sm:inline">
                  /
                </span>
                <span className="truncate font-medium text-[#f3f5f8]">{activePage}</span>
              </nav>
            </div>

            <div className="hidden max-w-sm flex-1 md:block">
              <label htmlFor="global-workload-search" className="sr-only">
                Search workloads or models
              </label>
              <div className="relative">
                <Search
                  size={15}
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#6b7280]"
                />
                <input
                  ref={globalSearchRef}
                  id="global-workload-search"
                  type="search"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value)
                    if (
                      activePage !== 'Workloads' &&
                      activePage !== 'Model Catalog' &&
                      e.target.value.trim().length > 0
                    ) {
                      setActivePage('Workloads')
                    }
                  }}
                  placeholder="Search workloads or models..."
                  className="h-9 w-full rounded-lg border border-white/[0.08] bg-[#12151c] pl-9 pr-11 text-xs text-[#f3f5f8] outline-none transition-colors placeholder:text-[#6b7280] focus-visible:border-[#b7f357]"
                />
                <kbd
                  aria-hidden="true"
                  className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-white/[0.08] bg-[#171b24] px-1.5 py-0.5 font-mono text-[10px] text-[#6b7280]"
                >
                  ⌘K
                </kbd>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-3">
              <button
                type="button"
                onClick={() => handleSelectPage('Model Catalog')}
                className="hidden items-center gap-2 rounded-lg border border-white/[0.08] bg-[#12151c] px-3 py-1.5 text-xs text-[#9ca3af] transition-colors hover:border-white/[0.16] hover:text-[#f3f5f8] xl:inline-flex whitespace-nowrap"
              >
                <span className="tabular-nums">
                  {portfolioSummary.resolvedCount}/{workloads.length} resolved
                </span>
                <span aria-hidden="true" className="text-[#4b5563]">
                  ·
                </span>
                <span>Catalog {CATALOG_RESEARCH_DATE}</span>
              </button>

              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#b7f357] px-4 py-2 text-xs font-semibold text-[#0b0e11] transition-colors hover:bg-[#c6f874] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7f357] whitespace-nowrap shrink-0 sm:text-sm"
              >
                <Plus size={16} aria-hidden="true" />
                <span>Add workload</span>
              </button>
            </div>
          </header>

          <main className={`mx-auto w-full max-w-[1440px] flex-1 ${mainPaddingClass}`}>
            {storageWarning && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
              >
                <ShieldAlert
                  size={16}
                  className="mt-0.5 shrink-0 text-rose-400"
                  aria-hidden="true"
                />
                <span>{storageWarning}</span>
              </div>
            )}

            {activePage === 'Optimization' ? (
              <OptimizationView
                workloads={workloads}
                portfolio={portfolio}
                onNavigate={handleSelectPage}
                onEditWorkload={openEditModal}
                onInspectCatalogModel={handleInspectCatalogModel}
              />
            ) : activePage === 'Model Catalog' ? (
              <ModelCatalogView
                initialProviderFilter={catalogProviderFilter}
                initialSelectedCatalogId={selectedCatalogId}
                initialSearchQuery={searchQuery}
              />
            ) : activePage === 'Reports' ? (
              <ReportsView
                workloads={workloads}
                portfolio={portfolio}
                savedReports={savedReports}
                onSaveSnapshot={handleSaveReportSnapshot}
                onDeleteSnapshot={handleDeleteReportSnapshot}
                onOpenAuditReport={(report) => {
                  setActiveAuditReport(report)
                  setActivePage('Audit Report')
                }}
                onOpenPublicReport={openPublicReportRoute}
                onNavigate={handleSelectPage}
              />
            ) : activePage === 'Audit Report' && activeAuditReport ? (
              <AuditReportView
                report={activeAuditReport}
                portfolio={activeAuditReport.portfolioSnapshot ?? portfolio}
                onBackToReports={() => setActivePage('Reports')}
                onOpenPublicReport={openPublicReportRoute}
                onNavigate={handleSelectPage}
              />
            ) : activePage === 'Cost Simulator' ? (
              <CostSimulatorView
                workloads={workloads}
                portfolio={portfolio}
                config={simulatorConfig}
                onChangeConfig={setSimulatorConfig}
                onResetConfig={() => setSimulatorConfig(DEFAULT_SIMULATOR_CONFIG)}
              />
            ) : activePage === 'Token Inspector' ? (
              <TokenInspectorView workloads={workloads} portfolio={portfolio} />
            ) : activePage === 'Provider Connections' ? (
              <ProviderConnectionsView onNavigate={handleSelectPage} />
            ) : activePage === 'Account & Security' ? (
              <AccountSecurityView />
            ) : activePage === 'API Gateways' ? (
              <ApiGatewaysView
                workloads={workloads}
                onInspectProvider={handleInspectProvider}
                onOpenConnections={() => handleSelectPage('Provider Connections')}
              />
            ) : activePage === 'Settings' ? (
              <SettingsView
                preferences={preferences}
                onSavePreferences={handleSavePreferences}
                onResetWorkloadsToDemo={handleResetWorkloadsToDemo}
                onClearAllWorkloads={handleClearAllWorkloads}
                onInspectProvider={handleInspectProvider}
              />
            ) : activePage === 'Workloads' ? (
              <>
                <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
                  <div>
                    <h1 className="font-display text-2xl font-bold tracking-tight text-[#f3f5f8] text-balance sm:text-3xl">
                      Manage your AI workloads.
                    </h1>
                    <p className="mt-1.5 max-w-2xl text-sm leading-6 text-[#9ca3af]">
                      Every AI workload in one place. Track providers, models, token
                      volumes, and deterministic monthly baseline spend.
                    </p>
                  </div>
                </section>

                {/* Search and Filter Controls */}
                <section
                  aria-label="Filter workloads"
                  className="flex flex-col gap-3 rounded-xl border border-white/[0.08] bg-[#12151c] p-4 sm:flex-row sm:flex-wrap sm:items-center"
                >
                  <div className="relative min-w-[200px] flex-1">
                    <label htmlFor="workloads-filter-search" className="sr-only">
                      Filter workloads by name or model
                    </label>
                    <Search
                      size={15}
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#6b7280]"
                    />
                    <input
                      id="workloads-filter-search"
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter by workload name or model..."
                      className="h-10 w-full rounded-lg border border-white/[0.08] bg-[#0b0d12] pl-9 pr-3 text-sm text-[#f3f5f8] outline-none placeholder:text-[#6b7280] focus-visible:border-[#b7f357]"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <div>
                      <label htmlFor="provider-filter" className="sr-only">
                        Filter by provider
                      </label>
                      <select
                        id="provider-filter"
                        value={providerFilter}
                        onChange={(e) =>
                          setProviderFilter(e.target.value as WorkloadProvider | 'all')
                        }
                        className="h-10 rounded-lg border border-white/[0.08] bg-[#0b0d12] px-3 text-xs font-medium text-[#e5e7eb] outline-none focus-visible:border-[#b7f357]"
                      >
                        <option value="all">Provider: All ({workloads.length})</option>
                        {WORKLOAD_PROVIDERS.map((p) => (
                          <option key={p} value={p}>
                            Provider: {PROVIDER_META[p].label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label htmlFor="task-filter" className="sr-only">
                        Filter by task type
                      </label>
                      <select
                        id="task-filter"
                        value={taskFilter}
                        onChange={(e) => setTaskFilter(e.target.value as TaskType | 'all')}
                        className="h-10 rounded-lg border border-white/[0.08] bg-[#0b0d12] px-3 text-xs font-medium text-[#e5e7eb] outline-none focus-visible:border-[#b7f357]"
                      >
                        <option value="all">Task type: All</option>
                        {TASK_TYPES.map((t) => (
                          <option key={t} value={t}>
                            Task: {TASK_TYPE_LABELS[t]}
                          </option>
                        ))}
                      </select>
                    </div>

                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={resetFilters}
                        className="h-10 rounded-lg border border-white/[0.1] bg-[#171b24] px-3 text-xs font-medium text-[#d1d5db] transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7f357] whitespace-nowrap shrink-0"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </section>

                {/* 3 KPI Strip matching Reference 2 */}
                <section className="grid gap-4 sm:grid-cols-3">
                  <KpiCard
                    title="Total workloads"
                    value={String(workloads.length)}
                    detail={
                      hasActiveFilters
                        ? `${filteredWorkloads.length} shown with active filters`
                        : `${portfolioSummary.resolvedCount} resolved in catalog`
                    }
                    icon={Cpu}
                  />
                  <KpiCard
                    title="Monthly requests"
                    value={compactFormatter.format(totalMonthlyRequests)}
                    detail={`${numberFormatter.format(totalMonthlyRequests)} exact requests / 30d`}
                    icon={Activity}
                  />
                  <KpiCard
                    title="Assessed monthly spend"
                    value={formatUsd(portfolioSummary.resolvedBaselineUsd, 2)}
                    detail={
                      portfolioSummary.resolvedCount === 0
                        ? 'Map model names to catalog IDs to compute'
                        : portfolioSummary.unresolvedCount > 0
                          ? `${portfolioSummary.resolvedCount} of ${workloads.length} resolved · ${portfolioSummary.unresolvedCount} unresolved`
                          : 'Verified baseline across all workloads'
                    }
                    icon={Wallet}
                  />
                </section>

                <WorkloadsTable
                  workloads={filteredWorkloads}
                  assessmentsByWorkloadId={assessmentsByWorkloadId}
                  density={preferences.density}
                  onAddClick={openCreateModal}
                  onEditClick={openEditModal}
                  onDeleteConfirm={handleDeleteWorkload}
                  title="Workload inventory"
                  subtitle="Review, edit, or remove configured LLM pipelines"
                  hasActiveFilters={hasActiveFilters}
                  onResetFilters={resetFilters}
                />

                {/* Bottom CTA Card matching Reference 2 */}
                <section className="flex flex-col items-start justify-between gap-4 rounded-xl border border-white/[0.08] bg-[#12151c] p-5 sm:flex-row sm:items-center sm:p-6">
                  <div className="flex items-center gap-5">
                    <NodeDiagramGraphic />
                    <div>
                      <h2 className="font-display text-sm font-semibold text-[#f3f5f8]">
                        Connect additional AI workloads
                      </h2>
                      <p className="mt-1 max-w-xl text-xs leading-5 text-[#9ca3af]">
                        Model OpenAI, Anthropic, Google Gemini, Mistral, DeepSeek, or Together
                        AI endpoints to capture complete token spend across environments.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={openCreateModal}
                    className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-white/[0.12] bg-[#171b24] px-4 py-2 text-xs font-medium text-[#f3f5f8] transition-colors hover:border-[#b7f357]/40 hover:text-[#b7f357] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7f357] whitespace-nowrap shrink-0"
                  >
                    <Plus size={14} aria-hidden="true" />
                    <span>Connect new workload</span>
                  </button>
                </section>
              </>
            ) : (
              <>
                {/* Overview Hero matching Reference 3 */}
                <section className="space-y-2">
                  <p className="text-xs font-medium uppercase tracking-wider text-[#b7f357]">
                    Free LLM Cost Optimizer by Meterline
                  </p>
                  <h1 className="font-display text-2xl font-bold tracking-tight text-[#f3f5f8] text-balance sm:text-3xl">
                    Your AI spending. Under control.
                  </h1>
                  <p className="max-w-2xl text-sm leading-6 text-[#9ca3af]">
                    Cut AI costs. Keep performance. Deterministic pricing calculations across
                    prompt caching, batch queues, execution modes, and catalog model
                    comparisons.
                  </p>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-1 text-xs text-[#6b7280] tabular-nums">
                    <span>
                      {workloads.length}{' '}
                      {workloads.length === 1 ? 'workload configured' : 'workloads configured'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{portfolioSummary.resolvedCount} catalog resolved</span>
                    <span aria-hidden="true">·</span>
                    <span>{numberFormatter.format(totalMonthlyRequests)} requests/mo</span>
                    <span aria-hidden="true">·</span>
                    <span>{activeProviders.length} active providers</span>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => handleSelectPage('Provider Connections')}
                      className="text-[#8b7cf6] underline-offset-2 hover:underline"
                    >
                      Estimated locally · Connect provider APIs for actual spend
                    </button>
                  </div>
                </section>

                {/* 4 KPI Strip */}
                <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  <KpiCard
                    title="Monthly Spend"
                    value={formatUsd(portfolioSummary.resolvedBaselineUsd, 2)}
                    detail={
                      portfolioSummary.resolvedCount === 0
                        ? 'Resolve model IDs to compute baseline'
                        : portfolioSummary.unresolvedCount > 0
                          ? `${portfolioSummary.resolvedCount} resolved · ${portfolioSummary.unresolvedCount} unresolved`
                          : 'Verified baseline across all workloads'
                    }
                    icon={Wallet}
                  />
                  <KpiCard
                    title="Verified Savings"
                    value={formatUsd(portfolioSummary.verifiedSavingsUsd, 2)}
                    badge={
                      portfolioSummary.verifiedSavingsPct !== null &&
                      portfolioSummary.verifiedSavingsPct > 0
                        ? `${portfolioSummary.verifiedSavingsPct}% saved`
                        : undefined
                    }
                    accentTone={
                      portfolioSummary.verifiedSavingsUsd !== null &&
                      portfolioSummary.verifiedSavingsUsd > 0
                        ? 'lime'
                        : 'default'
                    }
                    detail={
                      portfolioSummary.completeVerifiedCount > 0
                        ? 'Caching, batch & execution levers'
                        : portfolio.incompletePricingWorkloads.workloadsCount > 0 ||
                            portfolio.missingAssumptionBlockedWorkloads.workloadsCount > 0
                          ? 'Partial or blocked — check Simulator'
                          : portfolioSummary.resolvedCount === 0
                            ? 'Resolve catalog models first'
                            : 'Enable caching or batch in Simulator'
                    }
                    icon={TrendingDown}
                  />
                  <KpiCard
                    title="Tracked Workloads"
                    value={String(workloads.length)}
                    detail={providerSummaryText}
                    icon={Layers}
                  />
                  <KpiCard
                    title="Monthly Token Volume"
                    value={compactFormatter.format(totalMonthlyTokens)}
                    detail={`${numberFormatter.format(totalMonthlyRequests)} requests / 30d`}
                    icon={BarChart3}
                  />
                </section>

                {/* Primary Chart Card matching Reference 3 */}
                <section className="rounded-xl border border-white/[0.08] bg-[#12151c] p-5 sm:p-6">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <h2 className="font-display text-base font-semibold tracking-tight text-[#f3f5f8]">
                        {chartMode === 'configured_tokens'
                          ? 'Configured Monthly Token Footprint'
                          : 'Current vs. Optimized Spending'}
                      </h2>
                      <p className="mt-0.5 text-xs text-[#9ca3af]">
                        {chartMode === 'configured_tokens'
                          ? 'Exact monthly input and output tokens (in millions) computed from your workloads'
                          : 'Verified monthly USD baseline vs. optimized cost across catalog-resolved workloads'}
                      </p>
                    </div>

                    <div
                      role="tablist"
                      aria-label="Chart view mode"
                      className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-white/[0.08] bg-[#0b0d12] p-1"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={chartMode === 'cost_comparison'}
                        onClick={() => setChartMode('cost_comparison')}
                        className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          chartMode === 'cost_comparison'
                            ? 'bg-[#171b24] text-[#f3f5f8]'
                            : 'text-[#6b7280] hover:text-[#d1d5db]'
                        }`}
                      >
                        Cost (USD)
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={chartMode === 'particle_bars'}
                        onClick={() => setChartMode('particle_bars')}
                        className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          chartMode === 'particle_bars'
                            ? 'bg-[#171b24] text-[#b7f357]'
                            : 'text-[#6b7280] hover:text-[#d1d5db]'
                        }`}
                      >
                        Particle Bars
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={chartMode === 'configured_tokens'}
                        onClick={() => setChartMode('configured_tokens')}
                        className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          chartMode === 'configured_tokens'
                            ? 'bg-[#171b24] text-[#f3f5f8]'
                            : 'text-[#6b7280] hover:text-[#d1d5db]'
                        }`}
                      >
                        Token Volume
                      </button>
                    </div>
                  </div>

                  {(chartMode === 'cost_comparison' || chartMode === 'particle_bars') &&
                    portfolioSummary.unresolvedCount > 0 && (
                    <div className="mt-4 flex flex-col justify-between gap-2 rounded-lg border border-amber-400/20 bg-amber-500/[0.05] px-3.5 py-2.5 text-xs text-amber-200 sm:flex-row sm:items-center">
                      <span className="flex items-center gap-2">
                        <AlertTriangle
                          size={14}
                          className="shrink-0 text-amber-300"
                          aria-hidden="true"
                        />
                        <span>
                          {portfolioSummary.unresolvedCount} configured{' '}
                          {portfolioSummary.unresolvedCount === 1 ? 'workload is' : 'workloads are'}{' '}
                          omitted from USD bars until mapped to a verified catalog API model ID.
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => handleSelectPage('Optimization')}
                        className="inline-flex items-center gap-1 font-medium text-amber-200 underline-offset-2 hover:underline whitespace-nowrap shrink-0"
                      >
                        <span>Review in Optimization</span>
                        <ArrowRight size={12} aria-hidden="true" />
                      </button>
                    </div>
                  )}

                  {chartMode === 'particle_bars' ? (
                    <ParticleSpendChart
                      data={overviewCostChartData}
                      onInspectWorkloads={() => handleSelectPage('Workloads')}
                    />
                  ) : chartMode === 'cost_comparison' ? (
                    overviewCostChartData.length === 0 ? (
                      <div className="mt-6 flex h-[264px] flex-col items-center justify-center rounded-lg border border-dashed border-white/[0.1] bg-[#0b0d12]/50 px-4 text-center">
                        <p className="text-sm font-medium text-[#f3f5f8]">
                          No resolved workload pricing to chart yet
                        </p>
                        <p className="mt-1 max-w-md text-xs leading-5 text-[#9ca3af]">
                          Map a workload&apos;s current model to a verified catalog API ID (for
                          example <code className="font-mono text-[#d1d5db]">gpt-6.2-sol</code> or{' '}
                          <code className="font-mono text-[#d1d5db]">claude-sonnet-5-5</code>) to plot
                          monthly USD spend.
                        </p>
                        <button
                          type="button"
                          onClick={() => handleSelectPage('Workloads')}
                          className="mt-4 inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#171b24] px-3.5 py-2 text-xs font-medium text-[#f3f5f8] hover:border-[#b7f357]/40 hover:text-[#b7f357]"
                        >
                          <span>Update workload models</span>
                          <ArrowRight size={13} aria-hidden="true" />
                        </button>
                      </div>
                    ) : (
                      <div className="mt-6 h-[264px] w-full min-w-0">
                        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                          <BarChart
                            key={`cost-usd-${overviewCostChartData.length}-${chartMode}`}
                            data={overviewCostChartData}
                            margin={{ top: 8, right: 8, left: -6, bottom: 4 }}
                          >
                            <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                            <XAxis
                              dataKey="name"
                              interval={0}
                              minTickGap={2}
                              stroke="#4b5563"
                              tickLine={false}
                              axisLine={false}
                              tick={{ fill: '#9ca3af', fontSize: 11 }}
                            />
                            <YAxis
                              stroke="#4b5563"
                              tickLine={false}
                              axisLine={false}
                              tick={{ fill: '#6b7280', fontSize: 11 }}
                              tickFormatter={(value) => `$${value}`}
                            />
                            <Tooltip
                              cursor={{ fill: 'rgba(255, 255, 255, 0.04)' }}
                              contentStyle={{
                                backgroundColor: '#12151c',
                                border: '1px solid rgba(255,255,255,0.12)',
                                borderRadius: '8px',
                                color: '#f3f5f8',
                                fontSize: '12px',
                              }}
                              labelFormatter={(_, payload) =>
                                payload?.[0]?.payload?.fullName ?? ''
                              }
                              formatter={(value) => [
                                formatUsd(Number(value), 2),
                                '',
                              ]}
                            />
                            <Bar
                              dataKey="baselineUsd"
                              name="Current Baseline ($/mo)"
                              fill="#8b7cf6"
                              radius={[4, 4, 0, 0]}
                              maxBarSize={44}
                              isAnimationActive={!prefersReducedMotion}
                              animationBegin={0}
                              animationDuration={720}
                              animationEasing="ease-out"
                              activeBar={{
                                fill: '#9f92fa',
                                stroke: '#f3f5f8',
                                strokeOpacity: 0.35,
                                strokeWidth: 1,
                              }}
                            />
                            <Bar
                              dataKey="optimizedUsd"
                              name="Optimized ($/mo)"
                              fill="#b7f357"
                              radius={[4, 4, 0, 0]}
                              maxBarSize={44}
                              isAnimationActive={!prefersReducedMotion}
                              animationBegin={140}
                              animationDuration={720}
                              animationEasing="ease-out"
                              activeBar={{
                                fill: '#c8f878',
                                stroke: '#f3f5f8',
                                strokeOpacity: 0.35,
                                strokeWidth: 1,
                              }}
                            />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    )
                  ) : configuredTokenChartData.length === 0 ? (
                    <div className="mt-6 flex h-[264px] flex-col items-center justify-center rounded-lg border border-dashed border-white/[0.1] bg-[#0b0d12]/50 px-4 text-center">
                      <p className="text-sm font-medium text-[#f3f5f8]">
                        No workload token volume to chart
                      </p>
                      <p className="mt-1 text-xs text-[#9ca3af]">
                        Add a workload using the top-right button to plot real monthly token usage.
                      </p>
                    </div>
                  ) : (
                    <div className="mt-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <div
                          role="group"
                          aria-label="Token volume bar renderer"
                          className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-[#0b0d12] p-1"
                        >
                          <button
                            type="button"
                            aria-pressed={tokenChartStyle === 'particle'}
                            onClick={() => setTokenChartStyle('particle')}
                            className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                              tokenChartStyle === 'particle'
                                ? 'bg-[#171b24] text-[#b7f357]'
                                : 'text-[#6b7280] hover:text-[#d1d5db]'
                            }`}
                          >
                            Particle Bars
                          </button>
                          <button
                            type="button"
                            aria-pressed={tokenChartStyle === 'standard'}
                            onClick={() => setTokenChartStyle('standard')}
                            className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                              tokenChartStyle === 'standard'
                                ? 'bg-[#171b24] text-[#f3f5f8]'
                                : 'text-[#6b7280] hover:text-[#d1d5db]'
                            }`}
                          >
                            Standard Bars
                          </button>
                        </div>
                      </div>

                      {tokenChartStyle === 'particle' ? (
                        <ParticleBarChart
                          data={configuredTokenChartData.map((d) => ({
                            name: d.name,
                            fullName: d.fullName,
                            values: {
                              inputMillions: d.inputMillions,
                              outputMillions: d.outputMillions,
                            },
                            subtitle: `${d.inputMillions.toFixed(2)}M in · ${d.outputMillions.toFixed(2)}M out`,
                          }))}
                          series={[
                            {
                              key: 'inputMillions',
                              label: 'Input tokens',
                              ...PARTICLE_SERIES_COLORS.violet,
                            },
                            {
                              key: 'outputMillions',
                              label: 'Output tokens',
                              ...PARTICLE_SERIES_COLORS.lime,
                            },
                          ]}
                          variant="grouped"
                          heightPx={256}
                          ariaLabel={`Animated particle bar chart comparing monthly input and output token volume in millions across ${configuredTokenChartData.length} workloads`}
                          caption="Configured monthly input and output token volume particle bar chart."
                          formatValue={(v) => `${v.toFixed(2)}M`}
                          formatTick={(v) => `${Number(v.toFixed(2))}M`}
                          valueSuffix=" /mo"
                          selectorGroupAriaLabel="Select workload token bar to inspect"
                          renderReadoutSummary={(item) => {
                            const total =
                              (item.values.inputMillions ?? 0) +
                              (item.values.outputMillions ?? 0)
                            return `Total: ${total.toFixed(2)}M tokens/mo`
                          }}
                          renderCardRight={(item) => {
                            const total =
                              (item.values.inputMillions ?? 0) +
                              (item.values.outputMillions ?? 0)
                            return (
                              <span className="shrink-0 font-mono text-[11px] font-semibold text-[#e5e7eb] tabular-nums">
                                {total.toFixed(2)}M
                              </span>
                            )
                          }}
                        />
                      ) : (
                        <div className="h-[264px] w-full min-w-0 pt-2">
                          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                            <BarChart
                              key={`token-standard-${configuredTokenChartData.length}-${tokenChartStyle}`}
                              data={configuredTokenChartData}
                              margin={{ top: 8, right: 8, left: -12, bottom: 4 }}
                            >
                              <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                              <XAxis
                                dataKey="name"
                                interval={0}
                                minTickGap={2}
                                stroke="#4b5563"
                                tickLine={false}
                                axisLine={false}
                                tick={{ fill: '#9ca3af', fontSize: 10 }}
                              />
                              <YAxis
                                stroke="#4b5563"
                                tickLine={false}
                                axisLine={false}
                                tick={{ fill: '#6b7280', fontSize: 11 }}
                                tickFormatter={(value) => `${value}M`}
                              />
                              <Tooltip
                                cursor={{ fill: 'rgba(255, 255, 255, 0.04)' }}
                                contentStyle={{
                                  backgroundColor: '#12151c',
                                  border: '1px solid rgba(255,255,255,0.12)',
                                  borderRadius: '8px',
                                  color: '#f3f5f8',
                                  fontSize: '12px',
                                }}
                                labelFormatter={(_, payload) =>
                                  payload?.[0]?.payload?.fullName ?? ''
                                }
                                formatter={(value) => [`${value}M tokens / mo`, '']}
                              />
                              <Bar
                                dataKey="inputMillions"
                                name="Monthly input tokens"
                                fill="#8b7cf6"
                                radius={[4, 4, 0, 0]}
                                maxBarSize={48}
                                isAnimationActive={!prefersReducedMotion}
                                animationBegin={0}
                                animationDuration={720}
                                animationEasing="ease-out"
                                activeBar={{
                                  fill: '#9f92fa',
                                  stroke: '#f3f5f8',
                                  strokeOpacity: 0.35,
                                  strokeWidth: 1,
                                }}
                              />
                              <Bar
                                dataKey="outputMillions"
                                name="Monthly output tokens"
                                fill="#b7f357"
                                radius={[4, 4, 0, 0]}
                                maxBarSize={48}
                                isAnimationActive={!prefersReducedMotion}
                                animationBegin={140}
                                animationDuration={720}
                                animationEasing="ease-out"
                                activeBar={{
                                  fill: '#c8f878',
                                  stroke: '#f3f5f8',
                                  strokeOpacity: 0.35,
                                  strokeWidth: 1,
                                }}
                              />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-4 border-t border-white/[0.06] pt-4 text-xs text-[#9ca3af]">
                    <div className="flex flex-wrap items-center gap-5">
                      <span className="flex items-center gap-2">
                        <span className="h-2 w-2 rounded-xs bg-[#8b7cf6]" aria-hidden="true" />
                        {chartMode === 'configured_tokens'
                          ? 'Input tokens (M/mo)'
                          : 'Current baseline ($/mo)'}
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="h-2 w-2 rounded-xs bg-[#b7f357]" aria-hidden="true" />
                        {chartMode === 'configured_tokens'
                          ? 'Output tokens (M/mo)'
                          : 'Optimized ($/mo)'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSelectPage('Cost Simulator')}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#b7f357] hover:text-[#c6f874]"
                    >
                      <span>Tune simulation levers</span>
                      <ArrowRight size={12} aria-hidden="true" />
                    </button>
                  </div>
                </section>

                {/* Bottom 2-Column Split matching Reference 3 */}
                <section className="grid gap-5 xl:grid-cols-[1.05fr_1.45fr]">
                  {/* Left: Optimization Opportunities */}
                  <div className="flex flex-col rounded-xl border border-white/[0.08] bg-[#12151c]">
                    <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-4">
                      <div>
                        <h2 className="font-display text-sm font-semibold text-[#f3f5f8]">
                          Optimization Opportunities
                        </h2>
                        <p className="mt-0.5 text-xs text-[#9ca3af]">
                          Live deterministic checks from the TokenTrim cost engine
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSelectPage('Optimization')}
                        className="text-xs font-medium text-[#b7f357] hover:text-[#c6f874] whitespace-nowrap shrink-0"
                      >
                        Explore all
                      </button>
                    </div>

                    <div className="divide-y divide-white/[0.06] px-5">
                      <OpportunityRow
                        icon={Layers}
                        title="Model Substitution"
                        description={
                          substitutionOpportunity.candidatesFound > 0
                            ? `${substitutionOpportunity.candidatesFound} resolved workload(s) have lower-cost task alternatives (${substitutionOpportunity.bestLabel}).`
                            : 'Map workload models to catalog API IDs to inspect cost-only substitution candidates.'
                        }
                        statusLabel={
                          substitutionOpportunity.bestDeltaUsd !== null
                            ? `${formatUsd(substitutionOpportunity.bestDeltaUsd, 2)}/mo`
                            : 'Needs catalog IDs'
                        }
                        highlight={substitutionOpportunity.bestDeltaUsd !== null}
                      />
                      <OpportunityRow
                        icon={Database}
                        title="Prompt Caching"
                        description={`${cacheReadyCount} of ${workloads.length} workloads report cacheable prefix share (>0%).`}
                        statusLabel={
                          cachingSavings.totalSavingsUsd > 0
                            ? `-${formatUsd(cachingSavings.totalSavingsUsd, 2)}/mo`
                            : cacheReadyCount > 0
                              ? 'Enable in Simulator'
                              : 'None configured'
                        }
                        highlight={cachingSavings.totalSavingsUsd > 0}
                      />
                      <OpportunityRow
                        icon={Gauge}
                        title="Batch Execution"
                        description={`${batchReadyCount} of ${workloads.length} workloads report asynchronous batch-eligible share.`}
                        statusLabel={
                          batchSavings.totalSavingsUsd > 0
                            ? `-${formatUsd(batchSavings.totalSavingsUsd, 2)}/mo`
                            : batchReadyCount > 0
                              ? 'Enable in Simulator'
                              : 'None configured'
                        }
                        highlight={batchSavings.totalSavingsUsd > 0}
                      />
                      <OpportunityRow
                        icon={CheckCircle2}
                        title="Catalog & Context Checks"
                        description={`${portfolioSummary.resolvedCount}/${workloads.length} workloads resolved in catalog; ${contextLimitErrorsCount} context-limit alerts.`}
                        statusLabel={
                          contextLimitErrorsCount > 0
                            ? `${contextLimitErrorsCount} limit alerts`
                            : `${portfolioSummary.resolvedCount} resolved`
                        }
                        highlight={contextLimitErrorsCount === 0 && portfolioSummary.resolvedCount > 0}
                      />
                    </div>
                  </div>

                  {/* Right: Recent Workloads Snapshot */}
                  <div className="flex flex-col rounded-xl border border-white/[0.08] bg-[#12151c]">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] px-5 py-4">
                      <div>
                        <h2 className="font-display text-sm font-semibold text-[#f3f5f8]">
                          Recent Workloads
                        </h2>
                        <p className="mt-0.5 text-xs text-[#9ca3af]">
                          Assessed monthly spend and optimization readiness
                        </p>
                      </div>

                      <div
                        role="tablist"
                        aria-label="Filter workload snapshot"
                        className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-[#0b0d12] p-1"
                      >
                        {(
                          [
                            ['all', `All (${workloads.length})`],
                            ['cache_ready', `Cache (${cacheReadyCount})`],
                            ['batch_ready', `Batch (${batchReadyCount})`],
                          ] as const
                        ).map(([key, label]) => (
                          <button
                            key={key}
                            type="button"
                            role="tab"
                            aria-selected={snapshotFilter === key}
                            onClick={() => setSnapshotFilter(key)}
                            className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                              snapshotFilter === key
                                ? 'bg-[#171b24] text-[#f3f5f8]'
                                : 'text-[#6b7280] hover:text-[#d1d5db]'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {snapshotWorkloads.length === 0 ? (
                      <div className="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center">
                        <p className="text-sm font-medium text-[#f3f5f8]">
                          No workloads in this view
                        </p>
                        <p className="mt-1 text-xs text-[#9ca3af]">
                          {workloads.length === 0
                            ? 'Create your first workload to see it here.'
                            : 'Switch filter tabs or inspect the full inventory.'}
                        </p>
                      </div>
                    ) : (
                      <div className="divide-y divide-white/[0.05] px-5">
                        {snapshotWorkloads.map((item) => {
                          const assessment = assessmentsByWorkloadId[item.id]
                          const isUnresolved =
                            assessment?.resolutionStatus === 'unresolvable_model'

                          return (
                            <div
                              key={item.id}
                              className="flex flex-col gap-2.5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                            >
                              <div className="flex min-w-0 items-center gap-3">
                                <ProviderBadge provider={item.provider} size="sm" />
                                <div className="min-w-0">
                                  <p className="truncate text-sm font-medium text-[#f3f5f8]">
                                    {item.name}
                                  </p>
                                  <p className="mt-0.5 truncate text-xs text-[#9ca3af]">
                                    {PROVIDER_META[item.provider]?.label ?? item.provider} ·{' '}
                                    <span className="font-mono text-[#d1d5db]">
                                      {item.currentModel}
                                    </span>
                                  </p>
                                </div>
                              </div>

                              <div className="flex items-center justify-between gap-3 sm:justify-end">
                                <div className="text-left font-mono text-xs tabular-nums sm:text-right">
                                  <div className="font-semibold text-[#f3f5f8]">
                                    {assessment &&
                                    assessment.unoptimizedBaselineMonthlyUsd !== null
                                      ? `${formatUsd(assessment.unoptimizedBaselineMonthlyUsd, 2)} / mo`
                                      : `${compactFormatter.format(item.monthlyRequests)} req/mo`}
                                  </div>
                                  <div
                                    className={`font-sans text-[11px] ${
                                      isUnresolved ? 'text-amber-300' : 'text-[#6b7280]'
                                    }`}
                                  >
                                    {assessment
                                      ? formatEngineStatusLabel(assessment.optimizedStatus)
                                      : `${item.cacheablePrefixShare}% cache · ${item.batchEligibleShare}% batch`}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => openEditModal(item)}
                                  aria-label={`Quick edit ${item.name}`}
                                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-[#171b24] text-[#9ca3af] transition-colors hover:border-white/[0.2] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7f357]"
                                >
                                  <Pencil size={13} aria-hidden="true" />
                                </button>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    )}

                    <div className="mt-auto flex items-center justify-between border-t border-white/[0.07] px-5 py-3.5">
                      <span className="text-xs text-[#6b7280] tabular-nums">
                        {workloads.length} total entries saved locally
                      </span>
                      <button
                        type="button"
                        onClick={() => setActivePage('Workloads')}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#b7f357] transition-colors hover:text-[#c6f874]"
                      >
                        <span>Open full inventory</span>
                        <ArrowRight size={13} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </section>
              </>
            )}

            {/* Quiet Footer */}
            <footer className="flex flex-col justify-between gap-2 border-t border-white/[0.07] pt-5 text-xs text-[#6b7280] sm:flex-row">
              <p>TokenTrim · Free LLM Cost Optimizer by Meterline.</p>
              <p>Cut AI costs. Keep performance.</p>
            </footer>
          </main>
        </div>
      </div>

      {modalOpen && (
        <WorkloadModal
          key={editingWorkload?.id ?? 'create'}
          isOpen={modalOpen}
          workloadToEdit={editingWorkload}
          onClose={closeModal}
          onSubmit={handleSaveWorkload}
        />
      )}
    </div>
  )
}

function OpportunityRow({
  icon: Icon,
  title,
  description,
  statusLabel,
  highlight = false,
}: {
  icon: typeof Cpu
  title: string
  description: string
  statusLabel: string
  highlight?: boolean
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-4">
      <div className="flex min-w-0 items-start gap-3">
        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-[#171b24] text-[#9ca3af]">
          <Icon size={15} aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-medium text-[#f3f5f8]">{title}</p>
          <p className="mt-0.5 text-xs leading-5 text-[#9ca3af]">{description}</p>
        </div>
      </div>
      <span
        className={`shrink-0 rounded-md border px-2 py-0.5 font-mono text-[11px] whitespace-nowrap tabular-nums ${
          highlight
            ? 'border-[#b7f357]/25 bg-[#b7f357]/10 text-[#b7f357]'
            : 'border-white/[0.08] bg-[#171b24] text-[#9ca3af]'
        }`}
      >
        {statusLabel}
      </span>
    </div>
  )
}

export default App
