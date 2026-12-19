import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import App from '../App'
import { WORKLOADS_STORAGE_KEY } from '../lib/workloadStorage'

describe('AI Workload Intake UI & Editable Review', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('populates an editable review form from AI extraction, enforces missing-field confirmation, and saves only on explicit submit', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ok: true,
        modelUsed: 'gemini-helium',
        extraction: {
          name: 'Support chatbot intake',
          provider: 'openai',
          currentModel: 'GPT-4.1',
          monthlyRequests: 100000,
          avgInputTokens: 1500,
          avgOutputTokens: 300,
          taskType: 'chat_support',
          qualityRequirement: null,
          cacheablePrefixShare: null,
          batchEligibleShare: null,
          missingFields: [
            'qualityRequirement',
            'cacheablePrefixShare',
            'batchEligibleShare',
          ],
          uncertainties: ['Quality requirement was not stated.'],
        },
        review: {
          draftValues: {
            name: 'Support chatbot intake',
            provider: 'openai',
            currentModel: 'gpt-4.1',
            monthlyRequests: '100000',
            avgInputTokens: '1500',
            avgOutputTokens: '300',
            taskType: 'chat_support',
            qualityRequirement: '',
            cacheablePrefixShare: '',
            batchEligibleShare: '',
          },
          extractedFields: [
            'name',
            'provider',
            'currentModel',
            'monthlyRequests',
            'avgInputTokens',
            'avgOutputTokens',
            'taskType',
          ],
          missingFields: [
            'qualityRequirement',
            'cacheablePrefixShare',
            'batchEligibleShare',
          ],
          uncertainties: [
            'Quality requirement was not stated.',
            'Matched legacy catalog model "GPT-4.1 (Deprecated Legacy)" (gpt-4.1, deprecated — migration target: gpt-6-luna).',
          ],
          catalogMatch: {
            status: 'matched_deprecated',
            catalogId: 'openai:gpt-4.1',
            apiModelId: 'gpt-4.1',
            displayName: 'GPT-4.1 (Deprecated Legacy)',
            catalogProvider: 'openai',
            resolvedWorkloadProvider: 'openai',
            lifecycleStatus: 'deprecated',
            replacementModelId: 'gpt-6-luna',
            canonicalModelValue: 'gpt-4.1',
            message:
              'Matched legacy catalog model "GPT-4.1 (Deprecated Legacy)" (gpt-4.1, deprecated — migration target: gpt-6-luna).',
          },
        },
      }),
    })
    vi.stubGlobal('fetch', fetchMock)

    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Add workload' }))
    const dialog = screen.getByRole('dialog')

    fireEvent.change(
      within(dialog).getByLabelText(/Workload description \(plain English\)/i),
      {
        target: {
          value:
            'I operate a customer support chatbot with 100,000 requests per month, averaging 1,500 input tokens and 300 output tokens per request. It currently uses GPT-4.1.',
        },
      },
    )
    fireEvent.click(within(dialog).getByRole('button', { name: 'Extract fields' }))

    await waitFor(() => {
      expect(
        within(dialog).getByText(/AI Draft Populated — Review & Confirm Below/i),
      ).toBeInTheDocument()
    })

    // Must NOT auto-save before explicit confirmation
    expect(window.localStorage.getItem(WORKLOADS_STORAGE_KEY)).not.toContain(
      'Support chatbot intake',
    )
    expect(within(dialog).getByLabelText(/Workload name/i)).toHaveValue(
      'Support chatbot intake',
    )

    // Submitting without filling missing fields must trigger validation
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add workload' }))
    expect(
      within(dialog).getByText('Please select a valid quality requirement.'),
    ).toBeInTheDocument()
    expect(
      within(dialog).getByText('Cacheable prefix share is required.'),
    ).toBeInTheDocument()
    expect(
      within(dialog).getByText('Batch-eligible share is required.'),
    ).toBeInTheDocument()

    // User edits & confirms all missing fields
    fireEvent.change(within(dialog).getByLabelText(/Quality requirement/i), {
      target: { value: 'balanced' },
    })
    fireEvent.change(within(dialog).getByLabelText(/Cacheable prefix share/i), {
      target: { value: '40' },
    })
    fireEvent.change(within(dialog).getByLabelText(/Batch-eligible share/i), {
      target: { value: '10' },
    })

    fireEvent.click(within(dialog).getByRole('button', { name: 'Add workload' }))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByText('Support chatbot intake')).toBeInTheDocument()
    expect(window.localStorage.getItem(WORKLOADS_STORAGE_KEY)).toContain(
      'Support chatbot intake',
    )
  })

  it('keeps manual workload creation available when the AI service fails or key is missing', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({
        ok: false,
        code: 'AI_NOT_CONFIGURED',
        error:
          'AI extraction is unavailable because GEMINI_API_KEY is not configured on the server. Continue with manual workload entry.',
      }),
    })
    vi.stubGlobal('fetch', fetchMock)

    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Add workload' }))
    const dialog = screen.getByRole('dialog')

    fireEvent.change(
      within(dialog).getByLabelText(/Workload description \(plain English\)/i),
      {
        target: {
          value: 'Support bot on gpt-6.2-sol handling 50,000 requests per month.',
        },
      },
    )
    fireEvent.click(within(dialog).getByRole('button', { name: 'Extract fields' }))

    await waitFor(() => {
      expect(
        within(dialog).getByText(/GEMINI_API_KEY is not configured on the server/i),
      ).toBeInTheDocument()
    })

    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue manually' }))
    fireEvent.change(within(dialog).getByLabelText(/Workload name/i), {
      target: { value: 'Manual fallback workload' },
    })
    fireEvent.change(within(dialog).getByLabelText(/Current model/i), {
      target: { value: 'gpt-6.2-sol' },
    })
    fireEvent.change(within(dialog).getByLabelText(/Monthly requests/i), {
      target: { value: '50000' },
    })
    fireEvent.change(within(dialog).getByLabelText(/Avg input tokens/i), {
      target: { value: '800' },
    })
    fireEvent.change(within(dialog).getByLabelText(/Avg output tokens/i), {
      target: { value: '200' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add workload' }))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByText('Manual fallback workload')).toBeInTheDocument()
  })
})
