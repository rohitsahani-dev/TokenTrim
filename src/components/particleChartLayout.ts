export interface ParticleSpendDatum {
  name: string
  fullName: string
  baselineUsd: number
  optimizedUsd: number
}

export interface ChartPadding {
  top: number
  right: number
  bottom: number
  left: number
}

export interface BarRect {
  x: number
  y: number
  width: number
  height: number
  valueUsd: number
}

export interface WorkloadBarGroupGeometry {
  index: number
  name: string
  fullName: string
  groupX: number
  groupWidth: number
  centerX: number
  baselineBar: BarRect
  optimizedBar: BarRect
  savingsUsd: number
  savingsPct: number | null
}

export interface ParticleDot {
  /** Normalized horizontal offset within bar [0..1] */
  u: number
  /** Normalized vertical offset within bar [0..1] (0 = bottom, 1 = top) */
  v: number
  /** Drift speed per second */
  speed: number
  /** Radius in CSS px */
  radius: number
  /** Base alpha */
  alpha: number
  /** Phase offset for subtle twinkle */
  phase: number
}

export interface UsdScale {
  maxDomainUsd: number
  ticks: number[]
}

export type ParticleBarVariant = 'grouped' | 'stacked' | 'horizontal'

export const PARTICLE_SERIES_COLORS = {
  violet: {
    colorRgb: '139, 124, 246',
    highlightRgb: '196, 181, 253',
    hex: '#8b7cf6',
  },
  lime: {
    colorRgb: '183, 243, 87',
    highlightRgb: '228, 255, 173',
    hex: '#b7f357',
  },
  mint: {
    colorRgb: '101, 201, 166',
    highlightRgb: '167, 243, 208',
    hex: '#65c9a6',
  },
} as const

export interface ParticleSeriesDef {
  key: string
  label: string
  colorRgb: string
  highlightRgb: string
  hex: string
}

export interface ParticleCategoryDatum {
  id?: string
  name: string
  fullName: string
  values: Record<string, number>
  subtitle?: string
}

export interface ParticleSegmentRect {
  seriesKey: string
  seriesLabel: string
  x: number
  y: number
  width: number
  height: number
  trackWidth?: number
  value: number
  colorRgb: string
  highlightRgb: string
  hex: string
  isTopCap: boolean
}

export interface ParticleCategoryGroupGeometry {
  index: number
  id: string
  name: string
  fullName: string
  subtitle?: string
  groupX: number
  groupY: number
  groupWidth: number
  groupHeight: number
  centerX: number
  centerY: number
  totalValue: number
  values: Record<string, number>
  segments: ParticleSegmentRect[]
}

export interface NiceScale {
  maxDomain: number
  ticks: number[]
}

export function sanitizeUsd(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0
  return value
}

export function sanitizeMetricValue(value: number | undefined | null): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return 0
  return value
}

/**
 * Deterministic rounded ceiling and 5 evenly spaced numeric ticks [0..maxDomain].
 */
export function computeNiceScale(values: readonly number[]): NiceScale {
  let rawMax = 0
  for (const val of values) {
    rawMax = Math.max(rawMax, sanitizeMetricValue(val))
  }

  if (rawMax <= 0) {
    return { maxDomain: 100, ticks: [0, 25, 50, 75, 100] }
  }

  const targetStep = rawMax / 4
  const magnitude = Math.pow(10, Math.floor(Math.log10(targetStep)))
  const residual = targetStep / magnitude

  let niceFraction = 1
  if (residual > 5) niceFraction = 10
  else if (residual > 2) niceFraction = 5
  else if (residual > 1) niceFraction = 2

  const step = niceFraction * magnitude
  const maxDomain = Math.max(step * 4, Math.ceil(rawMax / step) * step)

  return {
    maxDomain,
    ticks: [0, step, step * 2, step * 3, step * 4].map((v) =>
      Number(v.toFixed(4)),
    ),
  }
}

/**
 * Deterministic rounded ceiling and 5 evenly spaced USD ticks [0..maxDomainUsd].
 */
export function computeNiceUsdScale(data: readonly ParticleSpendDatum[]): UsdScale {
  const values: number[] = []
  for (const item of data) {
    values.push(sanitizeUsd(item.baselineUsd), sanitizeUsd(item.optimizedUsd))
  }
  const nice = computeNiceScale(values)
  return {
    maxDomainUsd: nice.maxDomain,
    ticks: nice.ticks.map((v) => Number(v.toFixed(2))),
  }
}

export function computeParticleChartGeometry(
  data: readonly ParticleSpendDatum[],
  width: number,
  height: number,
  padding: ChartPadding = { top: 20, right: 16, bottom: 36, left: 56 },
): {
  plotX: number
  plotY: number
  plotWidth: number
  plotHeight: number
  scale: UsdScale
  groups: WorkloadBarGroupGeometry[]
} {
  const safeWidth = Math.max(240, width)
  const safeHeight = Math.max(160, height)
  const plotX = padding.left
  const plotY = padding.top
  const plotWidth = Math.max(40, safeWidth - padding.left - padding.right)
  const plotHeight = Math.max(40, safeHeight - padding.top - padding.bottom)

  const scale = computeNiceUsdScale(data)
  if (data.length === 0) {
    return { plotX, plotY, plotWidth, plotHeight, scale, groups: [] }
  }

  const slotWidth = plotWidth / data.length
  const maxGroupWidth = Math.min(116, slotWidth * 0.78)
  const gapBetweenBars = Math.max(4, Math.min(10, maxGroupWidth * 0.14))
  const singleBarWidth = Math.max(
    8,
    Math.min(40, (maxGroupWidth - gapBetweenBars) / 2),
  )
  const actualGroupWidth = singleBarWidth * 2 + gapBetweenBars
  const bottomY = plotY + plotHeight

  const groups: WorkloadBarGroupGeometry[] = data.map((item, index) => {
    const baselineUsd = sanitizeUsd(item.baselineUsd)
    const optimizedUsd = sanitizeUsd(item.optimizedUsd)

    const baselineRatio = Math.min(1, baselineUsd / scale.maxDomainUsd)
    const optimizedRatio = Math.min(1, optimizedUsd / scale.maxDomainUsd)

    const baselineHeight = baselineUsd > 0 ? Math.max(4, baselineRatio * plotHeight) : 0
    const optimizedHeight =
      optimizedUsd > 0 ? Math.max(4, optimizedRatio * plotHeight) : 0

    const slotCenter = plotX + slotWidth * (index + 0.5)
    const groupX = slotCenter - actualGroupWidth / 2

    const savingsUsd = Number(Math.max(0, baselineUsd - optimizedUsd).toFixed(2))
    const savingsPct =
      baselineUsd > 0
        ? Math.max(0, Math.round((savingsUsd / baselineUsd) * 100))
        : null

    return {
      index,
      name: item.name,
      fullName: item.fullName,
      groupX,
      groupWidth: actualGroupWidth,
      centerX: slotCenter,
      baselineBar: {
        x: groupX,
        y: bottomY - baselineHeight,
        width: singleBarWidth,
        height: baselineHeight,
        valueUsd: baselineUsd,
      },
      optimizedBar: {
        x: groupX + singleBarWidth + gapBetweenBars,
        y: bottomY - optimizedHeight,
        width: singleBarWidth,
        height: optimizedHeight,
        valueUsd: optimizedUsd,
      },
      savingsUsd,
      savingsPct,
    }
  })

  return { plotX, plotY, plotWidth, plotHeight, scale, groups }
}

export function computeMultiSeriesGeometry(params: {
  data: readonly ParticleCategoryDatum[]
  series: readonly ParticleSeriesDef[]
  variant: ParticleBarVariant
  width: number
  height: number
  padding?: ChartPadding
}): {
  plotX: number
  plotY: number
  plotWidth: number
  plotHeight: number
  scale: NiceScale
  groups: ParticleCategoryGroupGeometry[]
} {
  const { data, series, variant, width, height } = params
  const defaultPadding: ChartPadding =
    variant === 'horizontal'
      ? { top: 14, right: 92, bottom: 14, left: 112 }
      : { top: 20, right: 16, bottom: 36, left: 56 }
  const padding = params.padding ?? defaultPadding

  const safeWidth = Math.max(240, width)
  const safeHeight = Math.max(96, height)
  const plotX = padding.left
  const plotY = padding.top
  const plotWidth = Math.max(40, safeWidth - padding.left - padding.right)
  const plotHeight = Math.max(36, safeHeight - padding.top - padding.bottom)

  const scaleInputs: number[] = []
  for (const item of data) {
    if (variant === 'stacked') {
      let sum = 0
      for (const s of series) {
        sum += sanitizeMetricValue(item.values[s.key])
      }
      scaleInputs.push(sum)
    } else {
      for (const s of series) {
        if (Object.prototype.hasOwnProperty.call(item.values, s.key)) {
          scaleInputs.push(sanitizeMetricValue(item.values[s.key]))
        }
      }
    }
  }

  const scale = computeNiceScale(scaleInputs)
  const horizontalMax = scaleInputs.reduce((acc, v) => Math.max(acc, v), 0)
  if (data.length === 0 || series.length === 0) {
    return { plotX, plotY, plotWidth, plotHeight, scale, groups: [] }
  }

  if (variant === 'horizontal') {
    const rowSlotHeight = plotHeight / data.length
    const maxRowHeight = Math.min(34, rowSlotHeight * 0.64)

    const groups: ParticleCategoryGroupGeometry[] = data.map((item, index) => {
      const rowSeries = series.filter((s) =>
        Object.prototype.hasOwnProperty.call(item.values, s.key),
      )
      const activeSeries = rowSeries.length > 0 ? rowSeries : series
      const centerY = plotY + rowSlotHeight * (index + 0.5)
      const barGap = activeSeries.length > 1 ? 4 : 0
      const singleBarHeight = Math.max(
        10,
        Math.min(
          28,
          (maxRowHeight - barGap * (activeSeries.length - 1)) / activeSeries.length,
        ),
      )
      const groupHeight =
        singleBarHeight * activeSeries.length +
        barGap * Math.max(0, activeSeries.length - 1)
      const groupY = centerY - groupHeight / 2

      let totalValue = 0
      const normalizedValues: Record<string, number> = {}
      const segments: ParticleSegmentRect[] = activeSeries.map((s, sIdx) => {
        const value = sanitizeMetricValue(item.values[s.key])
        normalizedValues[s.key] = value
        totalValue += value
        const ratio = horizontalMax > 0 ? Math.min(1, value / horizontalMax) : 0
        const barWidth = value > 0 ? Math.max(8, ratio * plotWidth) : 0
        return {
          seriesKey: s.key,
          seriesLabel: s.label,
          x: plotX,
          y: groupY + sIdx * (singleBarHeight + barGap),
          width: barWidth,
          height: singleBarHeight,
          trackWidth: plotWidth,
          value,
          colorRgb: s.colorRgb,
          highlightRgb: s.highlightRgb,
          hex: s.hex,
          isTopCap: true,
        }
      })

      return {
        index,
        id: item.id ?? `${index}-${item.fullName}`,
        name: item.name,
        fullName: item.fullName,
        subtitle: item.subtitle,
        groupX: plotX,
        groupY,
        groupWidth: plotWidth,
        groupHeight,
        centerX: plotX + plotWidth / 2,
        centerY,
        totalValue,
        values: normalizedValues,
        segments,
      }
    })

    return { plotX, plotY, plotWidth, plotHeight, scale, groups }
  }

  const slotWidth = plotWidth / data.length
  const bottomY = plotY + plotHeight

  if (variant === 'stacked') {
    const barWidth = Math.max(12, Math.min(48, slotWidth * 0.56))

    const groups: ParticleCategoryGroupGeometry[] = data.map((item, index) => {
      const slotCenter = plotX + slotWidth * (index + 0.5)
      const groupX = slotCenter - barWidth / 2

      let currentTopY = bottomY
      let totalValue = 0
      const normalizedValues: Record<string, number> = {}
      const rawSegments = series.map((s) => {
        const value = sanitizeMetricValue(item.values[s.key])
        normalizedValues[s.key] = value
        totalValue += value
        return { series: s, value }
      })

      const nonZeroIndices = rawSegments
        .map((entry, idx) => (entry.value > 0 ? idx : -1))
        .filter((idx) => idx >= 0)
      const highestNonZeroIdx =
        nonZeroIndices.length > 0 ? nonZeroIndices[nonZeroIndices.length - 1] : -1

      const segments: ParticleSegmentRect[] = rawSegments.map((entry, sIdx) => {
        const ratio =
          scale.maxDomain > 0 ? Math.min(1, entry.value / scale.maxDomain) : 0
        const rawHeight = entry.value > 0 ? Math.max(4, ratio * plotHeight) : 0
        const clampedHeight = Math.min(rawHeight, Math.max(0, currentTopY - plotY))
        const segY = currentTopY - clampedHeight
        currentTopY = segY

        return {
          seriesKey: entry.series.key,
          seriesLabel: entry.series.label,
          x: groupX,
          y: segY,
          width: barWidth,
          height: clampedHeight,
          value: entry.value,
          colorRgb: entry.series.colorRgb,
          highlightRgb: entry.series.highlightRgb,
          hex: entry.series.hex,
          isTopCap: sIdx === highestNonZeroIdx,
        }
      })

      const groupTopY = segments.reduce(
        (minY, seg) => (seg.height > 0 ? Math.min(minY, seg.y) : minY),
        bottomY,
      )

      return {
        index,
        id: item.id ?? `${index}-${item.fullName}`,
        name: item.name,
        fullName: item.fullName,
        subtitle: item.subtitle,
        groupX,
        groupY: groupTopY,
        groupWidth: barWidth,
        groupHeight: Math.max(0, bottomY - groupTopY),
        centerX: slotCenter,
        centerY: plotY + plotHeight / 2,
        totalValue,
        values: normalizedValues,
        segments,
      }
    })

    return { plotX, plotY, plotWidth, plotHeight, scale, groups }
  }

  // Grouped multi-series columns
  const seriesCount = Math.max(1, series.length)
  const maxGroupWidth = Math.min(126, slotWidth * 0.78)
  const gapBetweenBars = seriesCount > 1 ? Math.max(4, Math.min(10, maxGroupWidth * 0.14)) : 0
  const singleBarWidth = Math.max(
    8,
    Math.min(40, (maxGroupWidth - gapBetweenBars * (seriesCount - 1)) / seriesCount),
  )
  const actualGroupWidth =
    singleBarWidth * seriesCount + gapBetweenBars * Math.max(0, seriesCount - 1)

  const groups: ParticleCategoryGroupGeometry[] = data.map((item, index) => {
    const slotCenter = plotX + slotWidth * (index + 0.5)
    const groupX = slotCenter - actualGroupWidth / 2
    let totalValue = 0
    const normalizedValues: Record<string, number> = {}

    const segments: ParticleSegmentRect[] = series.map((s, sIdx) => {
      const value = sanitizeMetricValue(item.values[s.key])
      normalizedValues[s.key] = value
      totalValue += value
      const ratio = scale.maxDomain > 0 ? Math.min(1, value / scale.maxDomain) : 0
      const barHeight = value > 0 ? Math.max(4, ratio * plotHeight) : 0
      return {
        seriesKey: s.key,
        seriesLabel: s.label,
        x: groupX + sIdx * (singleBarWidth + gapBetweenBars),
        y: bottomY - barHeight,
        width: singleBarWidth,
        height: barHeight,
        value,
        colorRgb: s.colorRgb,
        highlightRgb: s.highlightRgb,
        hex: s.hex,
        isTopCap: true,
      }
    })

    const groupTopY = segments.reduce(
      (minY, seg) => (seg.height > 0 ? Math.min(minY, seg.y) : minY),
      bottomY,
    )

    return {
      index,
      id: item.id ?? `${index}-${item.fullName}`,
      name: item.name,
      fullName: item.fullName,
      subtitle: item.subtitle,
      groupX,
      groupY: groupTopY,
      groupWidth: actualGroupWidth,
      groupHeight: Math.max(0, bottomY - groupTopY),
      centerX: slotCenter,
      centerY: plotY + plotHeight / 2,
      totalValue,
      values: normalizedValues,
      segments,
    }
  })

  return { plotX, plotY, plotWidth, plotHeight, scale, groups }
}

function deterministicUnit(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453
  return x - Math.floor(x)
}

/**
 * Generates a bounded set of deterministic particles per column/bar to keep CPU light.
 */
export function createColumnParticles(
  barHeight: number,
  barWidth: number,
  seedOffset: number,
): ParticleDot[] {
  if (barHeight <= 0 || barWidth <= 0) return []

  const area = barHeight * barWidth
  const count = Math.max(8, Math.min(44, Math.round(area / 120)))
  const particles: ParticleDot[] = []

  for (let i = 0; i < count; i += 1) {
    const s = seedOffset * 101 + i * 7 + 1
    particles.push({
      u: 0.1 + deterministicUnit(s) * 0.8,
      v: deterministicUnit(s + 1),
      speed: 0.14 + deterministicUnit(s + 2) * 0.24,
      radius: 1.15 + deterministicUnit(s + 3) * 1.35,
      alpha: 0.48 + deterministicUnit(s + 4) * 0.46,
      phase: deterministicUnit(s + 5) * Math.PI * 2,
    })
  }

  return particles
}

export function advanceParticles(
  particles: readonly ParticleDot[],
  dtSeconds: number,
): ParticleDot[] {
  const clampedDt = Math.max(0, Math.min(0.08, dtSeconds))
  if (clampedDt === 0) return [...particles]

  return particles.map((p) => {
    let nextV = p.v + p.speed * clampedDt
    if (nextV > 1) {
      nextV -= 1
    }
    return {
      ...p,
      v: nextV,
    }
  })
}

export function hitTestBarGroup(
  x: number,
  groups: readonly WorkloadBarGroupGeometry[],
): number | null {
  if (groups.length === 0 || !Number.isFinite(x)) return null

  let nearestIndex: number | null = null
  let nearestDistance = Number.POSITIVE_INFINITY

  for (const group of groups) {
    const dist = Math.abs(x - group.centerX)
    if (dist <= Math.max(group.groupWidth * 0.8, 28) && dist < nearestDistance) {
      nearestDistance = dist
      nearestIndex = group.index
    }
  }

  return nearestIndex
}

export function hitTestCategoryGroup(
  x: number,
  y: number,
  groups: readonly ParticleCategoryGroupGeometry[],
  variant: ParticleBarVariant,
): number | null {
  if (groups.length === 0) return null

  if (variant === 'horizontal') {
    if (!Number.isFinite(y)) return null
    let nearestIndex: number | null = null
    let nearestDistance = Number.POSITIVE_INFINITY
    for (const group of groups) {
      const dist = Math.abs(y - group.centerY)
      if (dist <= Math.max(group.groupHeight * 0.85, 22) && dist < nearestDistance) {
        nearestDistance = dist
        nearestIndex = group.index
      }
    }
    return nearestIndex
  }

  if (!Number.isFinite(x)) return null
  let nearestIndex: number | null = null
  let nearestDistance = Number.POSITIVE_INFINITY

  for (const group of groups) {
    const dist = Math.abs(x - group.centerX)
    if (dist <= Math.max(group.groupWidth * 0.85, 28) && dist < nearestDistance) {
      nearestDistance = dist
      nearestIndex = group.index
    }
  }

  return nearestIndex
}

export function moveActiveIndex(
  currentIndex: number,
  delta: number,
  total: number,
): number {
  if (total <= 0) return 0
  return ((currentIndex + delta) % total + total) % total
}
