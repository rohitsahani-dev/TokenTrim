import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import App from '../App'
import { WORKLOADS_STORAGE_KEY } from '../lib/workloadStorage'
import { ParticleSpendChart } from './ParticleSpendChart'

function createMockCanvasContext(): CanvasRenderingContext2D {
  return {
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    clip: vi.fn(),
    rect: vi.fn(),
    fillRect: vi.fn(),
    fillText: vi.fn(),
    arc: vi.fn(),
    createLinearGradient: vi.fn(() => ({
      addColorStop: vi.fn(),
    })),
  } as unknown as CanvasRenderingContext2D
}

describe('ParticleSpendChart & Overview Chart Modes', () => {
  const originalGetContext = HTMLCanvasElement.prototype.getContext
  const originalMatchMedia = window.matchMedia
  const originalResizeObserver = window.ResizeObserver

  beforeEach(() => {
    window.localStorage.clear()
    HTMLCanvasElement.prototype.getContext = vi.fn(() =>
      createMockCanvasContext(),
    ) as unknown as typeof HTMLCanvasElement.prototype.getContext
  })

  afterEach(() => {
    HTMLCanvasElement.prototype.getContext = originalGetContext
    window.matchMedia = originalMatchMedia
    window.ResizeObserver = originalResizeObserver
    vi.restoreAllMocks()
  })

  it('adds Particle Bars tab in Overview while preserving Cost (USD) and Token Volume modes', () => {
    render(<App />)

    const tablist = screen.getByRole('tablist', { name: 'Chart view mode' })
    const costTab = within(tablist).getByRole('tab', { name: 'Cost (USD)' })
    const particleTab = within(tablist).getByRole('tab', { name: 'Particle Bars' })
    const tokenTab = within(tablist).getByRole('tab', { name: 'Token Volume' })

    expect(costTab).toHaveAttribute('aria-selected', 'true')
    expect(particleTab).toHaveAttribute('aria-selected', 'false')

    // Switch to Particle Bars
    fireEvent.click(particleTab)
    expect(particleTab).toHaveAttribute('aria-selected', 'true')

    const canvas = screen.getByRole('img', {
      name: /Animated particle spend chart comparing baseline and optimized monthly USD spend/i,
    })
    expect(canvas).toBeInTheDocument()

    // Real deterministic starter workload values are shown
    const selectorGroup = screen.getByRole('group', {
      name: 'Select workload bar to inspect',
    })
    expect(
      within(selectorGroup).getByRole('button', { name: /Customer support chatbot/i }),
    ).toBeInTheDocument()
    expect(
      within(selectorGroup).getByRole('button', { name: /Document summarization/i }),
    ).toBeInTheDocument()
    expect(
      within(selectorGroup).getByRole('button', { name: /Product classification/i }),
    ).toBeInTheDocument()

    // Switch to Token Volume and back to Cost (USD)
    fireEvent.click(tokenTab)
    expect(tokenTab).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText('Configured Monthly Token Footprint')).toBeInTheDocument()

    fireEvent.click(costTab)
    expect(costTab).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText('Current vs. Optimized Spending')).toBeInTheDocument()
  })

  it('supports keyboard navigation across workload bars and shows empty state cleanly', () => {
    const { rerender } = render(
      <ParticleSpendChart
        data={[
          {
            name: 'Chatbot',
            fullName: 'Customer support chatbot',
            baselineUsd: 624,
            optimizedUsd: 312,
          },
          {
            name: 'Summarizer',
            fullName: 'Document summarization',
            baselineUsd: 567,
            optimizedUsd: 400,
          },
        ]}
      />,
    )

    const group = screen.getByRole('group', { name: 'Select workload bar to inspect' })
    const btn1 = within(group).getByRole('button', { name: /Customer support chatbot/i })
    const btn2 = within(group).getByRole('button', { name: /Document summarization/i })

    expect(btn1).toHaveAttribute('aria-pressed', 'true')
    fireEvent.keyDown(btn1, { key: 'ArrowRight' })
    expect(btn2).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('-$167.00/mo (29% saved)')).toBeInTheDocument()

    rerender(<ParticleSpendChart data={[]} />)
    expect(
      screen.getByText('No resolved workload pricing to chart yet'),
    ).toBeInTheDocument()
  })

  it('respects prefers-reduced-motion and cleans up animation frames and ResizeObserver on unmount', () => {
    const disconnectSpy = vi.fn()
    window.ResizeObserver = class {
      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = disconnectSpy
    } as unknown as typeof ResizeObserver

    // 1. Reduced motion enabled -> should NOT start requestAnimationFrame loop
    window.matchMedia = vi.fn().mockImplementation(() => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))

    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(42)
    const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})

    const reducedRender = render(
      <ParticleSpendChart
        data={[
          {
            name: 'Chatbot',
            fullName: 'Customer support chatbot',
            baselineUsd: 100,
            optimizedUsd: 60,
          },
        ]}
      />,
    )
    expect(rafSpy).not.toHaveBeenCalled()
    reducedRender.unmount()
    expect(disconnectSpy).toHaveBeenCalled()

    // 2. Normal motion -> starts RAF and cancels cleanly on unmount
    window.matchMedia = vi.fn().mockImplementation(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))

    const normalRender = render(
      <ParticleSpendChart
        data={[
          {
            name: 'Chatbot',
            fullName: 'Customer support chatbot',
            baselineUsd: 100,
            optimizedUsd: 60,
          },
        ]}
      />,
    )
    expect(rafSpy).toHaveBeenCalled()
    normalRender.unmount()
    expect(cancelSpy).toHaveBeenCalledWith(42)
  })

  it('flags unresolved workloads honestly without fabricating USD bars in Particle Bars mode', () => {
    window.localStorage.setItem(
      WORKLOADS_STORAGE_KEY,
      JSON.stringify([
        {
          id: 'unresolved-only',
          name: 'Custom private endpoint',
          provider: 'openai',
          currentModel: 'my-unlisted-model-v9',
          monthlyRequests: 50000,
          avgInputTokens: 500,
          avgOutputTokens: 150,
          taskType: 'other',
          qualityRequirement: 'balanced',
          cacheablePrefixShare: 0,
          batchEligibleShare: 0,
          color: '#8b7cf6',
          createdAt: '2026-12-17T00:00:00.000Z',
          updatedAt: '2026-12-17T00:00:00.000Z',
        },
      ]),
    )

    render(<App />)
    fireEvent.click(
      within(screen.getByRole('tablist', { name: 'Chart view mode' })).getByRole('tab', {
        name: 'Particle Bars',
      }),
    )

    expect(
      screen.getByText(/omitted from USD bars until mapped to a verified catalog API model ID/i),
    ).toBeInTheDocument()
    expect(
      screen.getByText('No resolved workload pricing to chart yet'),
    ).toBeInTheDocument()
  })

  it('renders particle bars across Overview Token Volume, Token Inspector, Reports, and Optimization while preserving Standard modes', () => {
    render(<App />)

    // 1. Overview Token Volume uses ParticleBarChart and toggles to Standard Bars
    const overviewTabs = screen.getByRole('tablist', { name: 'Chart view mode' })
    fireEvent.click(within(overviewTabs).getByRole('tab', { name: 'Token Volume' }))
    expect(
      screen.getByRole('img', {
        name: /Animated particle bar chart comparing monthly input and output token volume/i,
      }),
    ).toBeInTheDocument()

    const tokenRenderer = screen.getByRole('group', { name: 'Token volume bar renderer' })
    const standardTokenBtn = within(tokenRenderer).getByRole('button', {
      name: 'Standard Bars',
    })
    fireEvent.click(standardTokenBtn)
    expect(standardTokenBtn).toHaveAttribute('aria-pressed', 'true')

    // 2. Token Inspector renders stacked particle bars and preserves Standard toggle
    fireEvent.click(screen.getByRole('button', { name: 'Token Inspector' }))
    expect(
      screen.getByRole('img', {
        name: /Animated stacked particle bar chart showing monthly uncached input, cacheable prefix, and output tokens/i,
      }),
    ).toBeInTheDocument()
    const inspectorGroup = screen.getByRole('group', {
      name: 'Select workload composition bar to inspect',
    })
    expect(
      within(inspectorGroup).getByRole('button', { name: /Customer support chatbot/i }),
    ).toBeInTheDocument()

    // 3. Reports renders horizontal particle spend comparison and preserves Standard toggle
    fireEvent.click(screen.getByRole('button', { name: 'Reports' }))
    expect(
      screen.getByRole('img', {
        name: /Horizontal particle bars comparing Current Spend/i,
      }),
    ).toBeInTheDocument()
    const reportRenderer = screen.getByRole('group', { name: 'Report cost bar renderer' })
    fireEvent.click(within(reportRenderer).getByRole('button', { name: 'Standard' }))
    expect(
      within(reportRenderer).getByRole('button', { name: 'Standard' }),
    ).toHaveAttribute('aria-pressed', 'true')

    // 4. Optimization renders horizontal particle comparison for Cost-Only Comparison
    fireEvent.click(screen.getByRole('button', { name: 'Optimization' }))
    expect(
      screen.getByRole('img', {
        name: /Cost comparison particle bars for/i,
      }),
    ).toBeInTheDocument()
  })

  it('animates Reports Standard bars under normal motion and disables entrance animation for prefers-reduced-motion', () => {
    // 1. Normal motion -> Reports Standard bars have tt-bar-grow-x animation class with stagger
    window.matchMedia = vi.fn().mockImplementation(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))

    const normalRender = render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Reports' }))
    const reportRenderer = screen.getByRole('group', { name: 'Report cost bar renderer' })
    fireEvent.click(within(reportRenderer).getByRole('button', { name: 'Standard' }))

    const currentBar = screen.getByTestId('reports-standard-bar-current')
    const optimizedBar = screen.getByTestId('reports-standard-bar-optimized')
    expect(currentBar).toHaveClass('tt-bar-grow-x')
    expect(optimizedBar).toHaveClass('tt-bar-grow-x')
    expect(currentBar.style.animationDelay).toBe('0ms')
    expect(optimizedBar.style.animationDelay).toBe('120ms')
    normalRender.unmount()

    // 2. Reduced motion -> omits tt-bar-grow-x class and renders Overview & Token Inspector Standard Bars cleanly
    window.matchMedia = vi.fn().mockImplementation(() => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))

    render(<App />)
    expect(screen.getByText('Current vs. Optimized Spending')).toBeInTheDocument()

    const overviewTabs = screen.getByRole('tablist', { name: 'Chart view mode' })
    fireEvent.click(within(overviewTabs).getByRole('tab', { name: 'Token Volume' }))
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Token volume bar renderer' })).getByRole(
        'button',
        { name: 'Standard Bars' },
      ),
    )

    fireEvent.click(screen.getByRole('button', { name: 'Token Inspector' }))
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Token composition chart renderer' })).getByRole(
        'button',
        { name: 'Standard Bars' },
      ),
    )

    fireEvent.click(screen.getByRole('button', { name: 'Reports' }))
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Report cost bar renderer' })).getByRole(
        'button',
        { name: 'Standard' },
      ),
    )

    expect(screen.getByTestId('reports-standard-bar-current')).not.toHaveClass('tt-bar-grow-x')
    expect(screen.getByTestId('reports-standard-bar-optimized')).not.toHaveClass('tt-bar-grow-x')
  })
})
