import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import {
  advanceParticles,
  computeMultiSeriesGeometry,
  createColumnParticles,
  hitTestCategoryGroup,
  moveActiveIndex,
  type ParticleBarVariant,
  type ParticleCategoryDatum,
  type ParticleDot,
  type ParticleSegmentRect,
  type ParticleSeriesDef,
} from './particleChartLayout'

export interface ParticleBarChartProps {
  data: readonly ParticleCategoryDatum[]
  series: readonly ParticleSeriesDef[]
  variant?: ParticleBarVariant
  heightPx?: number
  ariaLabel: string
  caption: string
  formatValue: (value: number) => string
  formatTick?: (tick: number) => string
  valueSuffix?: string
  showReadout?: boolean
  showSelectorCards?: boolean
  selectorGroupAriaLabel?: string
  renderReadoutSummary?: (datum: ParticleCategoryDatum) => ReactNode
  renderCardRight?: (datum: ParticleCategoryDatum) => ReactNode
  emptyState?: ReactNode
}

const DEFAULT_CHART_HEIGHT_PX = 256
const FRAME_INTERVAL_MS = 1000 / 30 // 30 FPS cap keeps CPU lightweight

function drawRoundedTopRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  if (height <= 0 || width <= 0) return
  const r = Math.min(radius, width / 2, height / 2)
  ctx.beginPath()
  ctx.moveTo(x, y + height)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.lineTo(x + width - r, y)
  ctx.quadraticCurveTo(x + width, y, x + width, y + r)
  ctx.lineTo(x + width, y + height)
  ctx.closePath()
}

function drawRoundedRightRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  if (height <= 0 || width <= 0) return
  const r = Math.min(radius, width / 2, height / 2)
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.lineTo(x + width - r, y)
  ctx.quadraticCurveTo(x + width, y, x + width, y + r)
  ctx.lineTo(x + width, y + height - r)
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height)
  ctx.lineTo(x, y + height)
  ctx.closePath()
}

function drawSegmentShape(
  ctx: CanvasRenderingContext2D,
  seg: ParticleSegmentRect,
  variant: ParticleBarVariant,
) {
  if (variant === 'horizontal') {
    drawRoundedRightRect(ctx, seg.x, seg.y, seg.width, seg.height, 4)
    return
  }
  if (seg.isTopCap) {
    drawRoundedTopRect(ctx, seg.x, seg.y, seg.width, seg.height, 5)
    return
  }
  ctx.beginPath()
  ctx.rect(seg.x, seg.y, seg.width, seg.height)
  ctx.closePath()
}

function drawParticleSegment(
  ctx: CanvasRenderingContext2D,
  seg: ParticleSegmentRect,
  particles: readonly ParticleDot[],
  variant: ParticleBarVariant,
  isActive: boolean,
  elapsedSec: number,
) {
  if (variant === 'horizontal' && seg.trackWidth && seg.trackWidth > 0) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.045)'
    drawRoundedRightRect(ctx, seg.x, seg.y, seg.trackWidth, seg.height, 4)
    ctx.fill()
  }

  if (seg.width <= 0 || seg.height <= 0) return

  const baseFill = `rgba(${seg.colorRgb}, ${isActive ? '0.18' : '0.14'})`
  const borderStroke = `rgba(${seg.colorRgb}, ${isActive ? '0.82' : '0.38'})`

  drawSegmentShape(ctx, seg, variant)
  ctx.fillStyle = baseFill
  ctx.fill()

  ctx.strokeStyle = borderStroke
  ctx.lineWidth = isActive ? 1.5 : 1
  ctx.stroke()

  ctx.save()
  drawSegmentShape(ctx, seg, variant)
  ctx.clip()

  const grad =
    variant === 'horizontal'
      ? ctx.createLinearGradient(seg.x, 0, seg.x + seg.width, 0)
      : ctx.createLinearGradient(0, seg.y + seg.height, 0, seg.y)
  grad.addColorStop(0, `rgba(${seg.colorRgb}, 0.09)`)
  grad.addColorStop(1, `rgba(${seg.colorRgb}, ${isActive ? '0.30' : '0.22'})`)
  ctx.fillStyle = grad
  ctx.fillRect(seg.x, seg.y, seg.width, seg.height)

  for (const p of particles) {
    const px =
      variant === 'horizontal'
        ? seg.x + p.v * seg.width
        : seg.x + p.u * seg.width
    const py =
      variant === 'horizontal'
        ? seg.y + p.u * seg.height
        : seg.y + seg.height - p.v * seg.height
    const twinkle = 0.78 + 0.22 * Math.sin(elapsedSec * 2.4 + p.phase)
    const directionalFade = 0.35 + 0.65 * p.v
    const alpha = Math.min(
      1,
      p.alpha * twinkle * directionalFade * (isActive ? 1.15 : 0.95),
    )

    if (p.v > 0.6) {
      ctx.beginPath()
      ctx.arc(px, py, p.radius * 2.1, 0, Math.PI * 2)
      ctx.fillStyle = `rgba(${seg.colorRgb}, ${(alpha * 0.24).toFixed(3)})`
      ctx.fill()
    }

    ctx.beginPath()
    ctx.arc(px, py, p.radius, 0, Math.PI * 2)
    ctx.fillStyle =
      p.v > 0.8
        ? `rgba(${seg.highlightRgb}, ${alpha.toFixed(3)})`
        : `rgba(${seg.colorRgb}, ${alpha.toFixed(3)})`
    ctx.fill()
  }

  // Crisp leading-edge cap so exact value bound stays unmistakable
  ctx.fillStyle = `rgba(${seg.highlightRgb}, ${isActive ? '0.95' : '0.75'})`
  if (variant === 'horizontal') {
    ctx.fillRect(
      Math.max(seg.x, seg.x + seg.width - 2),
      seg.y + 1,
      2,
      Math.max(1, seg.height - 2),
    )
  } else {
    ctx.fillRect(seg.x + 1, seg.y, Math.max(1, seg.width - 2), 2)
  }

  ctx.restore()
}

export function ParticleBarChart({
  data,
  series,
  variant = 'grouped',
  heightPx = DEFAULT_CHART_HEIGHT_PX,
  ariaLabel,
  caption,
  formatValue,
  formatTick,
  valueSuffix = '',
  showReadout = true,
  showSelectorCards = true,
  selectorGroupAriaLabel = 'Select item bar to inspect',
  renderReadoutSummary,
  renderCardRight,
  emptyState,
}: ParticleBarChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([])

  const [containerWidth, setContainerWidth] = useState(720)
  const [activeIndex, setActiveIndex] = useState(0)
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null)
  const [reducedMotion, setReducedMotion] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  })

  const clampedActiveIndex =
    data.length === 0 ? 0 : Math.min(activeIndex, data.length - 1)
  const inspectedIndex =
    hoveredIndex !== null && hoveredIndex < data.length
      ? hoveredIndex
      : clampedActiveIndex

  const activeDatum = data[inspectedIndex] ?? null

  const geometry = useMemo(() => {
    const isNarrow = containerWidth < 520
    const padding =
      variant === 'horizontal'
        ? {
            top: 12,
            right: isNarrow ? 94 : 114,
            bottom: 12,
            left: isNarrow ? 86 : 112,
          }
        : {
            top: 22,
            right: isNarrow ? 10 : 16,
            bottom: 34,
            left: isNarrow ? 48 : 56,
          }

    return computeMultiSeriesGeometry({
      data,
      series,
      variant,
      width: containerWidth,
      height: heightPx,
      padding,
    })
  }, [data, series, variant, containerWidth, heightPx])

  // Track container width responsively with ResizeObserver
  useEffect(() => {
    const el = containerRef.current
    if (!el) return

    const updateSize = () => {
      const nextWidth = Math.round(el.getBoundingClientRect().width)
      if (nextWidth > 0) {
        setContainerWidth(nextWidth)
      }
    }

    updateSize()

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateSize)
      return () => window.removeEventListener('resize', updateSize)
    }

    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width
      if (width && width > 0) {
        setContainerWidth(Math.round(width))
      }
    })
    observer.observe(el)

    return () => observer.disconnect()
  }, [])

  // Subscribe to prefers-reduced-motion changes
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return
    }
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const handleChange = () => setReducedMotion(mq.matches)

    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', handleChange)
      return () => mq.removeEventListener('change', handleChange)
    }
    return undefined
  }, [])

  // Keep latest inspectedIndex & formatters in refs so animation loop doesn't tear down on hover
  const inspectedIndexRef = useRef(inspectedIndex)
  const formatValueRef = useRef(formatValue)
  const formatTickRef = useRef(formatTick)
  const valueSuffixRef = useRef(valueSuffix)
  const redrawFrameRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    inspectedIndexRef.current = inspectedIndex
    formatValueRef.current = formatValue
    formatTickRef.current = formatTick
    valueSuffixRef.current = valueSuffix
    redrawFrameRef.current?.()
  }, [inspectedIndex, formatValue, formatTick, valueSuffix])

  // Single unified Canvas animation / static render loop with full cleanup
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || geometry.groups.length === 0) return

    let ctx: CanvasRenderingContext2D | null = null
    try {
      ctx = canvas.getContext('2d')
    } catch {
      ctx = null
    }
    if (!ctx) return

    const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1)
    const width = containerWidth
    const height = heightPx

    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)
    canvas.style.width = '100%'
    canvas.style.height = `${height}px`

    let segmentParticles: ParticleDot[][][] = geometry.groups.map((group, gIdx) =>
      group.segments.map((seg, sIdx) =>
        createColumnParticles(
          seg.height,
          seg.width,
          gIdx * Math.max(2, group.segments.length) + sIdx + 1,
        ),
      ),
    )

    const drawFrame = (elapsedSec: number) => {
      if (!ctx) return
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, width, height)

      const { plotX, plotY, plotWidth, plotHeight, scale, groups } = geometry
      const bottomY = plotY + plotHeight
      const currentFocus = inspectedIndexRef.current
      const fmtVal = formatValueRef.current
      const fmtTick = formatTickRef.current ?? fmtVal
      const suffix = valueSuffixRef.current

      if (variant !== 'horizontal') {
        // Horizontal grid lines & Y-axis ticks
        ctx.font = '11px "DM Sans", -apple-system, sans-serif'
        ctx.textBaseline = 'middle'
        ctx.textAlign = 'right'

        for (const tickValue of scale.ticks) {
          const ratio = scale.maxDomain > 0 ? tickValue / scale.maxDomain : 0
          const y = bottomY - ratio * plotHeight

          ctx.beginPath()
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.055)'
          ctx.lineWidth = 1
          ctx.moveTo(plotX, y)
          ctx.lineTo(plotX + plotWidth, y)
          ctx.stroke()

          ctx.fillStyle = '#6b7280'
          ctx.fillText(fmtTick(tickValue), plotX - 8, y)
        }
      }

      groups.forEach((group, gIdx) => {
        const isActive = gIdx === currentFocus
        const groupDots = segmentParticles[gIdx] ?? []

        if (isActive) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.03)'
          if (variant === 'horizontal') {
            ctx.fillRect(
              8,
              group.groupY - 6,
              Math.max(0, width - 16),
              group.groupHeight + 12,
            )
          } else {
            ctx.fillRect(
              group.groupX - 8,
              plotY,
              group.groupWidth + 16,
              plotHeight,
            )
          }
        }

        group.segments.forEach((seg, sIdx) => {
          drawParticleSegment(
            ctx,
            seg,
            groupDots[sIdx] ?? [],
            variant,
            isActive,
            elapsedSec,
          )
        })

        if (variant === 'horizontal') {
          ctx.font = isActive
            ? '600 11px "DM Sans", -apple-system, sans-serif'
            : '500 11px "DM Sans", -apple-system, sans-serif'
          ctx.textBaseline = 'middle'
          ctx.textAlign = 'left'
          ctx.fillStyle = isActive ? '#f3f5f8' : '#9ca3af'
          const maxLeftChars = width < 480 ? 12 : 16
          const leftLabel =
            group.name.length > maxLeftChars
              ? `${group.name.slice(0, maxLeftChars - 1)}…`
              : group.name
          ctx.fillText(leftLabel, 12, group.centerY)

          const primarySeg = group.segments[0]
          const valText =
            primarySeg !== undefined
              ? `${fmtVal(primarySeg.value)}${suffix}`
              : `${fmtVal(group.totalValue)}${suffix}`
          ctx.font = '600 10.5px "JetBrains Mono", ui-monospace, monospace'
          ctx.textAlign = 'right'
          ctx.fillStyle = primarySeg?.hex ?? '#f3f5f8'
          ctx.fillText(valText, width - 12, group.centerY)
        } else {
          ctx.font = isActive
            ? '600 11px "DM Sans", -apple-system, sans-serif'
            : '400 11px "DM Sans", -apple-system, sans-serif'
          ctx.textAlign = 'center'
          ctx.textBaseline = 'top'
          ctx.fillStyle = isActive ? '#f3f5f8' : '#9ca3af'
          const maxLabelChars = width < 520 ? 11 : 18
          const xLabel =
            group.name.length > maxLabelChars
              ? `${group.name.slice(0, maxLabelChars - 1)}…`
              : group.name
          ctx.fillText(xLabel, group.centerX, bottomY + 11)
        }
      })
    }

    redrawFrameRef.current = () => drawFrame(0)
    drawFrame(0)

    if (reducedMotion) {
      return () => {
        redrawFrameRef.current = null
      }
    }

    let rafId = 0
    let lastTimestamp = 0
    let lastRenderTimestamp = 0
    let isDisposed = false

    const tick = (now: number) => {
      if (isDisposed) return
      if (typeof document !== 'undefined' && document.hidden) {
        rafId = 0
        return
      }

      if (lastTimestamp === 0) {
        lastTimestamp = now
        lastRenderTimestamp = now
      }

      const sinceLastRender = now - lastRenderTimestamp
      if (sinceLastRender >= FRAME_INTERVAL_MS) {
        const dtSec = (now - lastTimestamp) / 1000
        lastTimestamp = now
        lastRenderTimestamp = now

        segmentParticles = segmentParticles.map((groupDots) =>
          groupDots.map((segDots) => advanceParticles(segDots, dtSec)),
        )

        drawFrame(now / 1000)
      }

      rafId = window.requestAnimationFrame(tick)
    }

    const handleVisibilityChange = () => {
      if (typeof document === 'undefined' || isDisposed) return
      if (!document.hidden && rafId === 0) {
        lastTimestamp = 0
        lastRenderTimestamp = 0
        rafId = window.requestAnimationFrame(tick)
      }
    }

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange)
    }
    rafId = window.requestAnimationFrame(tick)

    return () => {
      isDisposed = true
      redrawFrameRef.current = null
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId)
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange)
      }
    }
  }, [containerWidth, geometry, heightPx, reducedMotion, variant])

  if (data.length === 0) {
    return (
      <>
        {emptyState ?? (
          <div className="mt-6 flex h-[220px] flex-col items-center justify-center rounded-lg border border-dashed border-white/[0.1] bg-[#0b0d12]/50 px-4 text-center text-xs text-[#9ca3af]">
            No data available to chart yet.
          </div>
        )}
      </>
    )
  }

  const handleGroupKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    let nextIndex: number | null = null
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = moveActiveIndex(index, 1, data.length)
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = moveActiveIndex(index, -1, data.length)
    } else if (event.key === 'Home') {
      nextIndex = 0
    } else if (event.key === 'End') {
      nextIndex = data.length - 1
    }

    if (nextIndex !== null) {
      event.preventDefault()
      setActiveIndex(nextIndex)
      setHoveredIndex(null)
      buttonRefs.current[nextIndex]?.focus()
    }
  }

  const activeSeriesList = activeDatum
    ? series.filter((s) =>
        Object.prototype.hasOwnProperty.call(activeDatum.values, s.key),
      )
    : []

  return (
    <figure className="mt-4 space-y-4">
      <figcaption className="sr-only">{caption}</figcaption>

      {showReadout && activeDatum && (
        <div
          aria-live="polite"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/[0.07] bg-[#0b0d12] px-3.5 py-2.5 text-xs"
        >
          <div className="min-w-0">
            <span className="text-[#6b7280]">Inspecting: </span>
            <span className="font-semibold text-[#f3f5f8]">{activeDatum.fullName}</span>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
            {activeSeriesList.map((s) => (
              <span key={s.key} className="inline-flex items-center gap-1.5 text-[#d1d5db]">
                <span
                  className="h-2 w-2 rounded-xs"
                  style={{ backgroundColor: s.hex }}
                  aria-hidden="true"
                />
                <span>{s.label}:</span>
                <strong
                  className="font-semibold"
                  style={{ color: s.hex === '#b7f357' ? '#b7f357' : '#f3f5f8' }}
                >
                  {formatValue(activeDatum.values[s.key] ?? 0)}
                  {valueSuffix}
                </strong>
              </span>
            ))}
            {renderReadoutSummary ? (
              <span className="text-[#9ca3af]">{renderReadoutSummary(activeDatum)}</span>
            ) : null}
          </div>
        </div>
      )}

      <div
        ref={containerRef}
        className="relative w-full min-w-0 overflow-hidden rounded-lg border border-white/[0.06] bg-[#0b0d12] py-1"
      >
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={ariaLabel}
          onPointerMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect()
            const hit = hitTestCategoryGroup(
              e.clientX - rect.left,
              e.clientY - rect.top,
              geometry.groups,
              variant,
            )
            setHoveredIndex(hit)
            if (hit !== null) {
              setActiveIndex(hit)
            }
          }}
          onPointerLeave={() => setHoveredIndex(null)}
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect()
            const hit = hitTestCategoryGroup(
              e.clientX - rect.left,
              e.clientY - rect.top,
              geometry.groups,
              variant,
            )
            if (hit !== null) {
              setActiveIndex(hit)
            }
          }}
          className="block w-full cursor-crosshair touch-pan-y"
          style={{ height: `${heightPx}px` }}
        />
      </div>

      {showSelectorCards && (
        <div
          role="group"
          aria-label={selectorGroupAriaLabel}
          className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3"
        >
          {data.map((item, idx) => {
            const isSelected = idx === inspectedIndex
            return (
              <button
                key={item.id ?? item.fullName}
                ref={(el) => {
                  buttonRefs.current[idx] = el
                }}
                type="button"
                aria-pressed={isSelected}
                onClick={() => {
                  setActiveIndex(idx)
                  setHoveredIndex(null)
                }}
                onFocus={() => setActiveIndex(idx)}
                onMouseEnter={() => setHoveredIndex(idx)}
                onMouseLeave={() => setHoveredIndex(null)}
                onKeyDown={(e) => handleGroupKeyDown(e, idx)}
                className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7f357] ${
                  isSelected
                    ? 'border-[#b7f357]/45 bg-[#171b24]'
                    : 'border-white/[0.07] bg-[#0d1016] hover:border-white/[0.15]'
                }`}
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-[#f3f5f8]">
                    {item.fullName}
                  </p>
                  {item.subtitle && (
                    <p className="mt-0.5 text-[11px] text-[#9ca3af] tabular-nums">
                      {item.subtitle}
                    </p>
                  )}
                </div>
                {renderCardRight ? renderCardRight(item) : null}
              </button>
            )
          })}
        </div>
      )}
    </figure>
  )
}
