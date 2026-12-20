import { describe, expect, it } from 'vitest'
import {
  advanceParticles,
  computeMultiSeriesGeometry,
  computeNiceScale,
  computeNiceUsdScale,
  computeParticleChartGeometry,
  createColumnParticles,
  hitTestBarGroup,
  hitTestCategoryGroup,
  moveActiveIndex,
  type ParticleSeriesDef,
  type ParticleSpendDatum,
} from './particleChartLayout'

const SAMPLE_DATA: ParticleSpendDatum[] = [
  {
    name: 'Customer support…',
    fullName: 'Customer support chatbot',
    baselineUsd: 624,
    optimizedUsd: 312,
  },
  {
    name: 'Document summari…',
    fullName: 'Document summarization',
    baselineUsd: 567,
    optimizedUsd: 390,
  },
  {
    name: 'Product classific…',
    fullName: 'Product classification',
    baselineUsd: 26.4,
    optimizedUsd: 14.2,
  },
]

const TOKEN_SERIES: ParticleSeriesDef[] = [
  {
    key: 'uncached',
    label: 'Uncached Input',
    colorRgb: '139, 124, 246',
    highlightRgb: '196, 181, 253',
    hex: '#8b7cf6',
  },
  {
    key: 'prefix',
    label: 'Cacheable Prefix',
    colorRgb: '101, 201, 166',
    highlightRgb: '167, 243, 208',
    hex: '#65c9a6',
  },
  {
    key: 'output',
    label: 'Output',
    colorRgb: '183, 243, 87',
    highlightRgb: '228, 255, 173',
    hex: '#b7f357',
  },
]

describe('particleChartLayout', () => {
  it('computes rounded non-zero USD scale and 5 ascending ticks', () => {
    const scale = computeNiceUsdScale(SAMPLE_DATA)
    expect(scale.ticks).toHaveLength(5)
    expect(scale.ticks[0]).toBe(0)
    expect(scale.maxDomainUsd).toBeGreaterThanOrEqual(624)
    expect(scale.maxDomainUsd).toBe(scale.ticks[4])

    const zeroScale = computeNiceUsdScale([])
    expect(zeroScale.ticks).toEqual([0, 25, 50, 75, 100])

    const tokenScale = computeNiceScale([1.4, 8.2, 24.5])
    expect(tokenScale.ticks).toHaveLength(5)
    expect(tokenScale.maxDomain).toBeGreaterThanOrEqual(24.5)
  })

  it('computes non-overlapping bar groups and deterministic savings', () => {
    const layout = computeParticleChartGeometry(SAMPLE_DATA, 720, 264)
    expect(layout.groups).toHaveLength(3)

    const [first, second, third] = layout.groups
    expect(first.baselineBar.x).toBeLessThan(first.optimizedBar.x)
    expect(first.optimizedBar.x + first.optimizedBar.width).toBeLessThan(
      second.baselineBar.x,
    )
    expect(second.optimizedBar.x + second.optimizedBar.width).toBeLessThan(
      third.baselineBar.x,
    )

    expect(first.savingsUsd).toBe(312)
    expect(first.savingsPct).toBe(50)
    expect(first.baselineBar.height).toBeGreaterThan(first.optimizedBar.height)
    expect(first.baselineBar.y).toBeLessThan(first.optimizedBar.y)
  })

  it('computes 3-series stacked column geometry without overlap or out-of-bounds segments', () => {
    const stacked = computeMultiSeriesGeometry({
      data: [
        {
          name: 'Chatbot',
          fullName: 'Customer support chatbot',
          values: { uncached: 12.5, prefix: 18.0, output: 4.5 },
        },
        {
          name: 'ZeroPrefix',
          fullName: 'Classifier without prefix',
          values: { uncached: 6.0, prefix: 0, output: 1.5 },
        },
      ],
      series: TOKEN_SERIES,
      variant: 'stacked',
      width: 680,
      height: 252,
    })

    expect(stacked.groups).toHaveLength(2)
    const [g0, g1] = stacked.groups
    expect(g0.segments).toHaveLength(3)

    // Bottom segment sits lower than middle, middle sits lower than top
    expect(g0.segments[0].y).toBeGreaterThan(g0.segments[1].y)
    expect(g0.segments[1].y).toBeGreaterThan(g0.segments[2].y)
    expect(g0.segments[2].isTopCap).toBe(true)
    expect(g0.segments[0].isTopCap).toBe(false)

    // Zero middle segment has 0 height and highest non-zero segment gets top cap
    expect(g1.segments[1].height).toBe(0)
    expect(g1.segments[2].isTopCap).toBe(true)

    expect(hitTestCategoryGroup(g1.centerX, g1.centerY, stacked.groups, 'stacked')).toBe(1)
  })

  it('computes horizontal comparison geometry and row hit-testing', () => {
    const horizontal = computeMultiSeriesGeometry({
      data: [
        {
          name: 'Current Spend',
          fullName: 'Current Monthly Spend',
          values: { currentUsd: 624 },
        },
        {
          name: 'Optimized Spend',
          fullName: 'Optimized Monthly Spend',
          values: { optimizedUsd: 312 },
        },
      ],
      series: [
        {
          key: 'currentUsd',
          label: 'Current Spend',
          colorRgb: '139, 124, 246',
          highlightRgb: '196, 181, 253',
          hex: '#8b7cf6',
        },
        {
          key: 'optimizedUsd',
          label: 'Optimized Spend',
          colorRgb: '183, 243, 87',
          highlightRgb: '228, 255, 173',
          hex: '#b7f357',
        },
      ],
      variant: 'horizontal',
      width: 520,
      height: 108,
    })

    expect(horizontal.groups).toHaveLength(2)
    expect(horizontal.groups[0].segments[0].width).toBeGreaterThan(
      horizontal.groups[1].segments[0].width,
    )
    expect(
      hitTestCategoryGroup(
        horizontal.groups[1].centerX,
        horizontal.groups[1].centerY,
        horizontal.groups,
        'horizontal',
      ),
    ).toBe(1)
  })

  it('handles empty data and narrow mobile widths cleanly', () => {
    const empty = computeParticleChartGeometry([], 340, 220)
    expect(empty.groups).toHaveLength(0)

    const mobile = computeParticleChartGeometry(SAMPLE_DATA, 340, 220)
    expect(mobile.groups).toHaveLength(3)
    for (const g of mobile.groups) {
      expect(g.baselineBar.width).toBeGreaterThanOrEqual(8)
      expect(g.optimizedBar.width).toBeGreaterThanOrEqual(8)
    }
  })

  it('bounds particle counts and wraps vertical drift cleanly', () => {
    expect(createColumnParticles(0, 24, 1)).toEqual([])

    const dots = createColumnParticles(180, 32, 3)
    expect(dots.length).toBeGreaterThanOrEqual(8)
    expect(dots.length).toBeLessThanOrEqual(44)

    const next = advanceParticles(dots, 0.05)
    expect(next).toHaveLength(dots.length)
    for (const dot of next) {
      expect(dot.v).toBeGreaterThanOrEqual(0)
      expect(dot.v).toBeLessThanOrEqual(1)
    }
  })

  it('supports pointer hit-testing and cyclic keyboard navigation', () => {
    const layout = computeParticleChartGeometry(SAMPLE_DATA, 720, 264)
    expect(hitTestBarGroup(layout.groups[1].centerX, layout.groups)).toBe(1)
    expect(hitTestBarGroup(-50, layout.groups)).toBeNull()

    expect(moveActiveIndex(0, -1, 3)).toBe(2)
    expect(moveActiveIndex(2, 1, 3)).toBe(0)
    expect(moveActiveIndex(0, 1, 0)).toBe(0)
  })
})
