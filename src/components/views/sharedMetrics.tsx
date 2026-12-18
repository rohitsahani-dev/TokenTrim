import type { LucideIcon } from 'lucide-react'
import type { CatalogProviderId } from '../../types/modelCatalog'
import { CATALOG_PROVIDER_ACCENTS, CATALOG_PROVIDER_SHORT } from './sharedHelpers'

export function KpiCard({
  title,
  value,
  detail,
  badge,
  accentTone = 'default',
  icon: Icon,
}: {
  title: string
  value: string
  detail: string
  badge?: string
  accentTone?: 'default' | 'lime'
  icon: LucideIcon
}) {
  return (
    <div className="rounded-xl border border-white/[0.08] bg-[#12151c] p-5 transition-colors hover:border-white/[0.14]">
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-medium text-[#9ca3af]">{title}</p>
        {badge ? (
          <span className="rounded-md border border-[#b7f357]/25 bg-[#b7f357]/10 px-2 py-0.5 text-[11px] font-medium text-[#b7f357] whitespace-nowrap shrink-0">
            {badge}
          </span>
        ) : (
          <Icon size={15} className="shrink-0 text-[#6b7280]" aria-hidden="true" />
        )}
      </div>
      <p
        className={`font-display mt-3 text-2xl font-bold tracking-tight tabular-nums ${
          accentTone === 'lime' ? 'text-[#b7f357]' : 'text-[#f3f5f8]'
        }`}
      >
        {value}
      </p>
      <p className="mt-1.5 truncate text-xs text-[#6b7280]">{detail}</p>
    </div>
  )
}

export function ProviderBadge({
  provider,
  size = 'md',
}: {
  provider: CatalogProviderId
  size?: 'sm' | 'md'
}) {
  const accent = CATALOG_PROVIDER_ACCENTS[provider] ?? '#8b7cf6'
  const short = CATALOG_PROVIDER_SHORT[provider] ?? provider.slice(0, 3).toUpperCase()
  const dimensions = size === 'sm' ? 'h-6 w-6 text-[9px]' : 'h-8 w-8 text-[10px]'

  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-lg border border-white/[0.1] bg-[#171b24] font-mono font-semibold tracking-tight ${dimensions}`}
      style={{ color: accent }}
    >
      {short}
    </span>
  )
}

export function ToggleSwitch({
  id,
  checked,
  onChange,
  ariaLabel,
}: {
  id?: string
  checked: boolean
  onChange: (next: boolean) => void
  ariaLabel?: string
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7f357] ${
        checked
          ? 'border-[#b7f357] bg-[#b7f357]'
          : 'border-white/[0.14] bg-[#171b24]'
      }`}
    >
      <span
        aria-hidden="true"
        className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
          checked ? 'translate-x-6 bg-[#0b0e11]' : 'translate-x-1 bg-[#9ca3af]'
        }`}
      />
    </button>
  )
}
