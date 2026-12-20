import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { assessPortfolioCosts } from '../lib/costEngine'
import { buildPublicReportPayloadFromPortfolio } from '../lib/leadAndReportSchemas'
import { DEFAULT_SEED_WORKLOADS } from '../lib/workloadStorage'

describe('Lead Capture & Shareable Report UI Flows', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    window.history.pushState({}, '', '/')
  })

  it('shows primary lead capture with privacy notice in Optimization view and submits cleanly', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url === '/api/storage-status') {
        return new Response(
          JSON.stringify({ ok: true, storageMode: 'memory_dev_only' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/leads') {
        return new Response(
          JSON.stringify({
            ok: true,
            id: 'lead-ref-001',
            createdAt: '2026-12-19T00:00:00.000Z',
            storageMode: 'memory_dev_only',
            emailNotificationSent: false,
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response('{}', { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)

    render(<App />)

    fireEvent.click(screen.getByRole('button', { name: 'Optimization' }))

    expect(
      await screen.findByText(/We collect your email solely to respond/i),
    ).toBeInTheDocument()
    expect(
      await screen.findByText(/non-persistent server memory/i),
    ).toBeInTheDocument()

    // Invalid email validation
    fireEvent.change(screen.getByLabelText(/Work email/i), {
      target: { value: 'bad-email' },
    })
    fireEvent.click(
      screen.getByRole('button', { name: /Request optimization follow-up/i }),
    )
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /valid email address/i,
    )

    // Valid submission
    fireEvent.change(screen.getByLabelText(/Work email/i), {
      target: { value: 'engineering@acme.io' },
    })
    fireEvent.change(screen.getByLabelText(/Company/i), {
      target: { value: 'Acme Corp' },
    })
    fireEvent.click(
      screen.getByRole('button', { name: /Request optimization follow-up/i }),
    )

    await waitFor(() => {
      expect(screen.getByText(/Request recorded/i)).toBeInTheDocument()
    })
    expect(screen.getByText(/lead-ref-001/)).toBeInTheDocument()
  })

  it('renders /r/:reportId standalone public report on direct navigation/refresh and shows 404 cleanly', async () => {
    const portfolio = assessPortfolioCosts(DEFAULT_SEED_WORKLOADS)
    const samplePayload = buildPublicReportPayloadFromPortfolio(
      portfolio,
      'Public Shared Cost Audit',
    )
    const reportId = 'AbCdEfGhIjKlMnOpQrStUv'

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url === `/api/reports/${reportId}`) {
        return new Response(
          JSON.stringify({
            ok: true,
            storageMode: 'supabase',
            report: {
              ...samplePayload,
              reportId,
              createdAt: '2026-12-19T00:00:00.000Z',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(
        JSON.stringify({
          ok: false,
          code: 'REPORT_NOT_FOUND',
          error: 'No shared cost report exists for this link.',
        }),
        { status: 404, headers: { 'Content-Type': 'application/json' } },
      )
    })
    vi.stubGlobal('fetch', fetchMock)

    // 1. Direct load on valid public report URL
    window.history.pushState({}, '', `/r/${reportId}`)
    const { unmount } = render(<App />)

    expect(
      await screen.findByRole('heading', { name: 'Public Shared Cost Audit' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/Persisted in Supabase/i)).toBeInTheDocument()
    expect(screen.getByText(/Workload Cost Breakdown/i)).toBeInTheDocument()
    unmount()

    // 2. Direct load on nonexistent report URL
    window.history.pushState({}, '', '/r/NonExistentReportId123')
    render(<App />)
    expect(
      await screen.findByRole('heading', { name: /Shared report not found/i }),
    ).toBeInTheDocument()
  })
})
