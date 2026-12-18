import { useMemo, useState } from 'react'
import { Check, Copy, ExternalLink, Search } from 'lucide-react'
import { CATALOG_RESEARCH_DATE, MODEL_CATALOG } from '../../data/modelCatalog'
import {
  CATALOG_PROVIDERS,
  type CatalogProviderId,
  type ModelCatalogEntry,
} from '../../types/modelCatalog'
import {
  CATALOG_PROVIDER_LABELS,
  formatUsd,
  getPrimarySchedule,
  numberFormatter,
} from './sharedHelpers'
import { ProviderBadge } from './sharedMetrics'

interface ModelCatalogViewProps {
  initialProviderFilter?: CatalogProviderId | 'all'
  initialSelectedCatalogId?: string | null
  initialSearchQuery?: string
}

type CapabilityFilter = 'all' | 'caching' | 'batch' | 'spot' | 'active_only'
type CatalogSort = 'price_asc' | 'price_desc' | 'context_desc'

export function ModelCatalogView({
  initialProviderFilter = 'all',
  initialSelectedCatalogId = null,
  initialSearchQuery = '',
}: ModelCatalogViewProps) {
  const [search, setSearch] = useState(initialSearchQuery)
  const [providerFilter, setProviderFilter] = useState<CatalogProviderId | 'all'>(
    initialProviderFilter,
  )
  const [capabilityFilter, setCapabilityFilter] = useState<CapabilityFilter>('all')
  const [sortBy, setSortBy] = useState<CatalogSort>('price_asc')
  const [selectedCatalogId, setSelectedCatalogId] = useState<string>(
    initialSelectedCatalogId ?? '',
  )
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [prevInitialProvider, setPrevInitialProvider] = useState(initialProviderFilter)
  const [prevInitialSelectedId, setPrevInitialSelectedId] = useState(initialSelectedCatalogId)
  const [prevInitialSearch, setPrevInitialSearch] = useState(initialSearchQuery)

  if (initialProviderFilter !== prevInitialProvider) {
    setPrevInitialProvider(initialProviderFilter)
    if (initialProviderFilter !== 'all') {
      setProviderFilter(initialProviderFilter)
    }
  }

  if (initialSelectedCatalogId !== prevInitialSelectedId) {
    setPrevInitialSelectedId(initialSelectedCatalogId)
    if (initialSelectedCatalogId) {
      setSelectedCatalogId(initialSelectedCatalogId)
    }
  }

  if (initialSearchQuery !== prevInitialSearch) {
    setPrevInitialSearch(initialSearchQuery)
    if (initialSearchQuery) {
      setSearch(initialSearchQuery)
    }
  }

  const filteredModels = useMemo(() => {
    const q = search.trim().toLowerCase()
    const matches = MODEL_CATALOG.filter((entry) => {
      if (providerFilter !== 'all' && entry.provider !== providerFilter) {
        return false
      }

      const schedule = getPrimarySchedule(entry)
      const supportsCaching =
        entry.cachingPolicy.implicitCaching.supported === true ||
        entry.cachingPolicy.explicitCaching.supported === true
      const supportsBatch = schedule?.executionModes.batchApi.status === 'available'
      const supportsSpot = schedule?.executionModes.spot?.status === 'available'

      if (capabilityFilter === 'caching' && !supportsCaching) return false
      if (capabilityFilter === 'batch' && !supportsBatch) return false
      if (capabilityFilter === 'spot' && !supportsSpot) return false
      if (capabilityFilter === 'active_only' && entry.lifecycleStatus !== 'active') return false

      if (q) {
        const hay = `${entry.displayName} ${entry.apiModelId} ${entry.providerName} ${entry.provider}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })

    return [...matches].sort((a, b) => {
      const sa = getPrimarySchedule(a)
      const sb = getPrimarySchedule(b)
      if (sortBy === 'price_asc') {
        return (sa?.inputUsdPerMillion ?? 0) - (sb?.inputUsdPerMillion ?? 0)
      }
      if (sortBy === 'price_desc') {
        return (sb?.inputUsdPerMillion ?? 0) - (sa?.inputUsdPerMillion ?? 0)
      }
      return (b.contextWindowTokens ?? 0) - (a.contextWindowTokens ?? 0)
    })
  }, [search, providerFilter, capabilityFilter, sortBy])

  const selectedModel: ModelCatalogEntry | undefined = useMemo(
    () =>
      filteredModels.find((m) => m.catalogId === selectedCatalogId) ??
      MODEL_CATALOG.find((m) => m.catalogId === selectedCatalogId) ??
      filteredModels[0] ??
      MODEL_CATALOG[0],
    [filteredModels, selectedCatalogId],
  )

  const selectedSchedule = selectedModel ? getPrimarySchedule(selectedModel) : undefined

  const handleCopyModelId = async (apiModelId: string) => {
    try {
      await navigator.clipboard.writeText(apiModelId)
      setCopiedId(apiModelId)
      window.setTimeout(() => setCopiedId((prev) => (prev === apiModelId ? null : prev)), 1500)
    } catch {
      setCopiedId(null)
    }
  }

  return (
    <div className="space-y-6">
      <section>
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#f3f5f8] text-balance sm:text-3xl">
          Model intelligence.
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm leading-6 text-[#9ca3af]">
          Compare verified LLM pricing, lifecycle status, capabilities, and official provider
          sources ({MODEL_CATALOG.length} cataloged endpoints verified {CATALOG_RESEARCH_DATE}).
        </p>
      </section>

      {/* Filter Bar matching Reference 5 */}
      <section
        aria-label="Filter model catalog"
        className="flex flex-col gap-3 rounded-xl border border-white/[0.08] bg-[#12151c] p-4"
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative min-w-[200px] flex-1">
            <label htmlFor="catalog-search" className="sr-only">
              Search models
            </label>
            <Search
              size={15}
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#6b7280]"
            />
            <input
              id="catalog-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search models, API IDs, or providers..."
              className="h-9 w-full rounded-lg border border-white/[0.08] bg-[#0b0d12] pl-9 pr-3 text-xs text-[#f3f5f8] outline-none placeholder:text-[#6b7280] focus-visible:border-[#b7f357]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Filter by capability"
              value={capabilityFilter}
              onChange={(e) => setCapabilityFilter(e.target.value as CapabilityFilter)}
              className="h-9 rounded-lg border border-white/[0.08] bg-[#0b0d12] px-3 text-xs text-[#e5e7eb] outline-none focus-visible:border-[#b7f357]"
            >
              <option value="all">Capabilities: All</option>
              <option value="caching">Capabilities: Caching supported</option>
              <option value="batch">Capabilities: Batch API</option>
              <option value="spot">Capabilities: Spot mode</option>
              <option value="active_only">Lifecycle: Active only</option>
            </select>

            <select
              aria-label="Sort models"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as CatalogSort)}
              className="h-9 rounded-lg border border-white/[0.08] bg-[#0b0d12] px-3 text-xs text-[#e5e7eb] outline-none focus-visible:border-[#b7f357]"
            >
              <option value="price_asc">Sort: Input Price ↑</option>
              <option value="price_desc">Sort: Input Price ↓</option>
              <option value="context_desc">Sort: Context Window ↓</option>
            </select>
          </div>
        </div>

        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Filter by provider"
        >
          <button
            type="button"
            onClick={() => setProviderFilter('all')}
            className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              providerFilter === 'all'
                ? 'border-[#b7f357]/40 bg-[#b7f357]/10 text-[#b7f357]'
                : 'border-white/[0.08] bg-[#0b0d12] text-[#9ca3af] hover:text-[#f3f5f8]'
            }`}
          >
            All ({MODEL_CATALOG.length})
          </button>
          {CATALOG_PROVIDERS.map((p) => {
            const count = MODEL_CATALOG.filter((m) => m.provider === p).length
            if (count === 0) return null
            const active = providerFilter === p
            return (
              <button
                key={p}
                type="button"
                onClick={() => setProviderFilter(p)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-[#b7f357]/40 bg-[#b7f357]/10 text-[#b7f357]'
                    : 'border-white/[0.08] bg-[#0b0d12] text-[#9ca3af] hover:text-[#f3f5f8]'
                }`}
              >
                {CATALOG_PROVIDER_LABELS[p]} ({count})
              </button>
            )
          })}
        </div>
      </section>

      {/* Main Split: Left Table + Right Selected Model Inspector */}
      <section className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_344px]">
        {/* Left Table */}
        <div className="min-w-0 overflow-hidden rounded-xl border border-white/[0.08] bg-[#12151c]">
          <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-4">
            <h2 className="font-display text-sm font-semibold text-[#f3f5f8]">
              Technical Model Intelligence
            </h2>
            <span className="text-xs text-[#6b7280] tabular-nums">
              {filteredModels.length} shown
            </span>
          </div>

          {filteredModels.length === 0 ? (
            <div className="px-6 py-12 text-center text-xs text-[#9ca3af]">
              No catalog models match your current filter selection.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-white/[0.07] bg-[#0f1218] text-[11px] font-medium uppercase tracking-wider text-[#6b7280]">
                    <th scope="col" className="py-3 pl-4 pr-2">
                      Model
                    </th>
                    <th scope="col" className="px-2 py-3">
                      Provider
                    </th>
                    <th scope="col" className="px-2 py-3">
                      Model ID
                    </th>
                    <th scope="col" className="px-2 py-3 text-right whitespace-nowrap">
                      Input/1M
                    </th>
                    <th scope="col" className="px-2 py-3 text-right whitespace-nowrap">
                      Output/1M
                    </th>
                    <th scope="col" className="px-2 py-3">
                      Capabilities
                    </th>
                    <th scope="col" className="py-3 pl-2 pr-4 text-right">
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {filteredModels.map((entry) => {
                    const schedule = getPrimarySchedule(entry)
                    const isSelected = selectedModel?.catalogId === entry.catalogId
                    const hasCache =
                      entry.cachingPolicy.implicitCaching.supported === true ||
                      entry.cachingPolicy.explicitCaching.supported === true
                    const hasBatch = schedule?.executionModes.batchApi.status === 'available'
                    const hasSpot = schedule?.executionModes.spot?.status === 'available'

                    return (
                      <tr
                        key={entry.catalogId}
                        onClick={() => setSelectedCatalogId(entry.catalogId)}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-[#b7f357]/[0.08] ring-1 ring-inset ring-[#b7f357]/30'
                            : 'hover:bg-white/[0.025]'
                        }`}
                      >
                        <td className="py-3 pl-4 pr-2 text-xs font-medium text-[#f3f5f8]">
                          <button
                            type="button"
                            onClick={() => setSelectedCatalogId(entry.catalogId)}
                            className="text-left leading-snug focus-visible:outline-2 focus-visible:outline-[#b7f357]"
                          >
                            {entry.displayName}
                          </button>
                        </td>
                        <td className="px-2 py-3 text-xs text-[#9ca3af] whitespace-nowrap">
                          <span className="inline-flex items-center gap-2">
                            <ProviderBadge provider={entry.provider} size="sm" />
                            <span>{CATALOG_PROVIDER_LABELS[entry.provider]}</span>
                          </span>
                        </td>
                        <td className="max-w-[148px] truncate px-2 py-3 font-mono text-[11px] text-[#9ca3af]">
                          {entry.apiModelId}
                        </td>
                        <td className="px-2 py-3 text-right font-mono text-xs text-[#f3f5f8] tabular-nums whitespace-nowrap">
                          {schedule ? formatUsd(schedule.inputUsdPerMillion, 2) : '—'}
                        </td>
                        <td className="px-2 py-3 text-right font-mono text-xs text-[#f3f5f8] tabular-nums whitespace-nowrap">
                          {schedule ? formatUsd(schedule.outputUsdPerMillion, 2) : '—'}
                        </td>
                        <td className="px-2 py-3">
                          <div className="flex flex-wrap gap-1">
                            {hasCache && (
                              <span className="rounded border border-white/[0.1] bg-[#171b24] px-1.5 py-0.5 text-[10px] text-[#d1d5db]">
                                Cache
                              </span>
                            )}
                            {hasBatch && (
                              <span className="rounded border border-white/[0.1] bg-[#171b24] px-1.5 py-0.5 text-[10px] text-[#d1d5db]">
                                Batch
                              </span>
                            )}
                            {hasSpot && (
                              <span className="rounded border border-white/[0.1] bg-[#171b24] px-1.5 py-0.5 text-[10px] text-[#d1d5db]">
                                Spot
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 pl-2 pr-4 text-right whitespace-nowrap">
                          <span
                            className={`inline-block rounded px-2 py-0.5 text-[11px] font-medium capitalize ${
                              entry.lifecycleStatus === 'active'
                                ? 'bg-[#b7f357]/15 text-[#b7f357]'
                                : entry.lifecycleStatus === 'deprecated'
                                  ? 'bg-rose-500/15 text-rose-300'
                                  : 'bg-amber-500/15 text-amber-300'
                            }`}
                          >
                            {entry.lifecycleStatus.replaceAll('_', ' ')}
                          </span>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Right: Selected Model Inspector matching Reference 5 */}
        {selectedModel && (
          <aside className="flex flex-col rounded-xl border border-white/[0.08] bg-[#12151c] p-5 xl:sticky xl:top-24 xl:self-start">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-[11px] font-medium uppercase tracking-wider text-[#6b7280]">
                  Selected Model
                </span>
                <h2 className="font-display mt-1 text-lg font-bold text-[#f3f5f8]">
                  {selectedModel.displayName}
                </h2>
                <p className="text-xs text-[#9ca3af]">
                  {selectedModel.providerName} ·{' '}
                  {selectedModel.providerCatalogPosition.replaceAll('_', ' ')}
                </p>
              </div>
              <ProviderBadge provider={selectedModel.provider} />
            </div>

            <div className="mt-4">
              <p className="text-[11px] text-[#6b7280]">API model identifier</p>
              <div className="mt-1 flex items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#0b0d12] px-3 py-2">
                <code className="truncate font-mono text-xs text-[#e5e7eb]">
                  {selectedModel.apiModelId}
                </code>
                <button
                  type="button"
                  onClick={() => handleCopyModelId(selectedModel.apiModelId)}
                  aria-label={`Copy ${selectedModel.apiModelId}`}
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border border-white/[0.08] bg-[#171b24] text-[#9ca3af] hover:text-white"
                >
                  {copiedId === selectedModel.apiModelId ? (
                    <Check size={13} className="text-[#b7f357]" aria-hidden="true" />
                  ) : (
                    <Copy size={13} aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <div className="rounded-lg border border-white/[0.08] bg-[#0d1016] p-3.5">
                <p className="text-[11px] text-[#9ca3af]">Input</p>
                <p className="font-display mt-1 text-lg font-bold text-[#f3f5f8] tabular-nums">
                  {selectedSchedule ? formatUsd(selectedSchedule.inputUsdPerMillion, 2) : '—'}
                </p>
                <p className="text-[11px] text-[#6b7280]">/ 1M tokens</p>
              </div>
              <div className="rounded-lg border border-white/[0.08] bg-[#0d1016] p-3.5">
                <p className="text-[11px] text-[#9ca3af]">Output</p>
                <p className="font-display mt-1 text-lg font-bold text-[#f3f5f8] tabular-nums">
                  {selectedSchedule ? formatUsd(selectedSchedule.outputUsdPerMillion, 2) : '—'}
                </p>
                <p className="text-[11px] text-[#6b7280]">/ 1M tokens</p>
              </div>
            </div>

            <dl className="mt-4 divide-y divide-white/[0.06] text-xs">
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-[#9ca3af]">Prompt Caching</dt>
                <dd className="font-medium text-[#f3f5f8]">
                  {selectedModel.cachingPolicy.implicitCaching.supported === true ||
                  selectedModel.cachingPolicy.explicitCaching.supported === true
                    ? 'Supported'
                    : 'Not supported / Undocumented'}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-[#9ca3af]">Batch API</dt>
                <dd className="font-medium text-[#f3f5f8]">
                  {selectedSchedule?.executionModes.batchApi.status === 'available'
                    ? `Available (${Math.round(selectedSchedule.executionModes.batchApi.discountFraction * 100)}% off)`
                    : 'Not available'}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-[#9ca3af]">Context Window</dt>
                <dd className="font-mono text-[#e5e7eb] tabular-nums">
                  {selectedModel.contextWindowTokens
                    ? `${numberFormatter.format(selectedModel.contextWindowTokens)} tokens`
                    : 'Undocumented'}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-[#9ca3af]">Max Output</dt>
                <dd className="font-mono text-[#e5e7eb] tabular-nums">
                  {selectedModel.maxOutputTokens
                    ? `${numberFormatter.format(selectedModel.maxOutputTokens)} tokens`
                    : 'Undocumented'}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-[#9ca3af]">Cached Input Read</dt>
                <dd className="font-mono text-[#e5e7eb] tabular-nums">
                  {selectedSchedule?.cachedInputRead.status === 'priced'
                    ? `${formatUsd(selectedSchedule.cachedInputRead.usdPerMillionTokens, 3)} / 1M`
                    : selectedSchedule?.cachedInputRead.status.replaceAll('_', ' ') ?? '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-[#9ca3af]">Benchmark Evidence</dt>
                <dd className="font-medium text-[#e5e7eb]">
                  {Object.values(selectedModel.taskEvidence).some(
                    (t) => t.evidenceStatus === 'independent_evidence',
                  )
                    ? 'Independent benchmarks'
                    : Object.values(selectedModel.taskEvidence).some(
                          (t) => t.evidenceStatus === 'provider_reported_evidence',
                        )
                      ? 'Provider-reported'
                      : 'Missing / Blocked'}
                </dd>
              </div>
            </dl>

            <p className="mt-3 text-xs leading-5 text-[#9ca3af]">
              {selectedModel.pricingConditionsSummary}
            </p>

            {selectedModel.provenanceSources.length > 0 && (
              <div className="mt-4 border-t border-white/[0.07] pt-3">
                <p className="text-[11px] text-[#6b7280]">Official pricing &amp; lifecycle sources</p>
                <div className="mt-1.5 flex flex-col gap-1.5">
                  {selectedModel.provenanceSources.slice(0, 3).map((src) => (
                    <a
                      key={`${src.role}-${src.url}`}
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs text-[#b7f357] hover:underline"
                    >
                      <span className="truncate">{src.label}</span>
                      <ExternalLink size={11} className="shrink-0" aria-hidden="true" />
                    </a>
                  ))}
                </div>
              </div>
            )}
          </aside>
        )}
      </section>
    </div>
  )
}
