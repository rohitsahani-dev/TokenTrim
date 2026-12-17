import { beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import App from '../App'
import { WORKLOADS_STORAGE_KEY } from '../lib/workloadStorage'

describe('TokenTrim Workload Management (CRUD & Persistence)', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it('displays the workload management interface when switching to the Workloads tab', () => {
    render(<App />)

    fireEvent.click(screen.getByRole('button', { name: 'Workloads' }))

    expect(
      screen.getByRole('heading', { name: 'Manage your AI workloads.' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Customer support chatbot')).toBeInTheDocument()
    expect(screen.getByText('Document summarization')).toBeInTheDocument()
    expect(screen.getByText('Product classification')).toBeInTheDocument()
  })

  it('validates missing required fields, negative numbers, and out-of-range shares in the modal', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Workloads' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add workload' }))

    const dialog = screen.getByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText(/Cacheable prefix share/i), {
      target: { value: '' },
    })
    fireEvent.change(within(dialog).getByLabelText(/Batch-eligible share/i), {
      target: { value: '' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add workload' }))

    expect(within(dialog).getByText('Workload name is required.')).toBeInTheDocument()
    expect(within(dialog).getByText('Current model is required.')).toBeInTheDocument()
    expect(within(dialog).getByText('Monthly requests is required.')).toBeInTheDocument()
    expect(within(dialog).getByText('Average input tokens is required.')).toBeInTheDocument()
    expect(within(dialog).getByText('Average output tokens is required.')).toBeInTheDocument()
    expect(within(dialog).getByText('Cacheable prefix share is required.')).toBeInTheDocument()
    expect(within(dialog).getByText('Batch-eligible share is required.')).toBeInTheDocument()

    // Test negative counts and out-of-range percentages
    fireEvent.change(within(dialog).getByLabelText(/Workload name/i), {
      target: { value: 'RAG Assistant' },
    })
    fireEvent.change(within(dialog).getByLabelText(/Current model/i), {
      target: { value: 'GPT-4o' },
    })
    fireEvent.change(within(dialog).getByLabelText(/Monthly requests/i), {
      target: { value: '-5' },
    })
    fireEvent.change(within(dialog).getByLabelText(/Avg input tokens/i), {
      target: { value: '-100' },
    })
    fireEvent.change(within(dialog).getByLabelText(/Avg output tokens/i), {
      target: { value: '-10' },
    })
    fireEvent.change(within(dialog).getByLabelText(/Cacheable prefix share/i), {
      target: { value: '120' },
    })
    fireEvent.change(within(dialog).getByLabelText(/Batch-eligible share/i), {
      target: { value: '-5' },
    })

    fireEvent.click(within(dialog).getByRole('button', { name: 'Add workload' }))

    expect(within(dialog).getByText('Monthly requests cannot be negative.')).toBeInTheDocument()
    expect(within(dialog).getByText('Average input tokens cannot be negative.')).toBeInTheDocument()
    expect(
      within(dialog).getByText('Average output tokens cannot be negative.'),
    ).toBeInTheDocument()
    expect(
      within(dialog).getByText('Cacheable prefix share must be between 0 and 100.'),
    ).toBeInTheDocument()
    expect(
      within(dialog).getByText('Batch-eligible share must be between 0 and 100.'),
    ).toBeInTheDocument()
  })

  it('creates a workload with all 10 fields and restores it after remounting', () => {
    const { unmount } = render(<App />)

    fireEvent.click(screen.getByRole('button', { name: 'Add workload' }))
    const dialog = screen.getByRole('dialog')

    fireEvent.change(within(dialog).getByLabelText(/Workload name/i), {
      target: { value: 'SQL query generator' },
    })
    fireEvent.change(within(dialog).getByLabelText(/^Provider/i), {
      target: { value: 'mistral' },
    })
    fireEvent.change(within(dialog).getByLabelText(/Current model/i), {
      target: { value: 'Mistral Large' },
    })
    fireEvent.change(within(dialog).getByLabelText(/Monthly requests/i), {
      target: { value: '30000' },
    })
    fireEvent.change(within(dialog).getByLabelText(/Avg input tokens/i), {
      target: { value: '900' },
    })
    fireEvent.change(within(dialog).getByLabelText(/Avg output tokens/i), {
      target: { value: '240' },
    })
    fireEvent.change(within(dialog).getByLabelText(/Task type/i), {
      target: { value: 'code_generation' },
    })
    fireEvent.change(within(dialog).getByLabelText(/Quality requirement/i), {
      target: { value: 'high' },
    })
    fireEvent.change(within(dialog).getByLabelText(/Cacheable prefix share/i), {
      target: { value: '45' },
    })
    fireEvent.change(within(dialog).getByLabelText(/Batch-eligible share/i), {
      target: { value: '15' },
    })

    fireEvent.click(within(dialog).getByRole('button', { name: 'Add workload' }))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByText('SQL query generator')).toBeInTheDocument()
    expect(screen.getByText('Mistral Large')).toBeInTheDocument()
    expect(screen.getByText('30,000 req/mo')).toBeInTheDocument()

    // Simulate browser refresh by unmounting and remounting App
    unmount()
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Workloads' }))

    expect(screen.getByText('SQL query generator')).toBeInTheDocument()
    expect(window.localStorage.getItem(WORKLOADS_STORAGE_KEY)).toContain('SQL query generator')
  })

  it('edits an existing workload and persists changes across reload', () => {
    const { unmount } = render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Workloads' }))

    fireEvent.click(
      screen.getByRole('button', { name: 'Edit Customer support chatbot' }),
    )

    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: 'Edit workload' })).toBeInTheDocument()

    fireEvent.change(within(dialog).getByLabelText(/Workload name/i), {
      target: { value: 'Enterprise support bot' },
    })
    fireEvent.change(within(dialog).getByLabelText(/Monthly requests/i), {
      target: { value: '250000' },
    })
    fireEvent.change(within(dialog).getByLabelText(/Cacheable prefix share/i), {
      target: { value: '80' },
    })

    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByText('Enterprise support bot')).toBeInTheDocument()
    expect(screen.queryByText('Customer support chatbot')).not.toBeInTheDocument()
    expect(screen.getByText('250,000 req/mo')).toBeInTheDocument()
    expect(screen.getByText('Cacheable: 80%')).toBeInTheDocument()

    unmount()
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Workloads' }))
    expect(screen.getByText('Enterprise support bot')).toBeInTheDocument()
  })

  it('requires confirmation before deleting a workload and shows empty state when all are removed', () => {
    const { unmount } = render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Workloads' }))

    // Cancel deletion keeps workload
    fireEvent.click(
      screen.getByRole('button', { name: 'Delete Customer support chatbot' }),
    )
    const confirmDialog = screen.getByRole('alertdialog')
    expect(within(confirmDialog).getByText(/Customer support chatbot/)).toBeInTheDocument()
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.getByText('Customer support chatbot')).toBeInTheDocument()

    // Confirm delete all 3 workloads
    for (const name of [
      'Customer support chatbot',
      'Document summarization',
      'Product classification',
    ]) {
      fireEvent.click(screen.getByRole('button', { name: `Delete ${name}` }))
      const alertDialog = screen.getByRole('alertdialog')
      fireEvent.click(within(alertDialog).getByRole('button', { name: 'Delete workload' }))
      expect(screen.queryByText(name)).not.toBeInTheDocument()
    }

    expect(screen.getByText('No workloads configured yet')).toBeInTheDocument()

    // Verify empty state survives browser refresh (does not re-seed)
    unmount()
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Workloads' }))
    expect(screen.getByText('No workloads configured yet')).toBeInTheDocument()
  })
})
