import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const api = vi.hoisted(() => ({ updateAccommodation: vi.fn(), createAccommodation: vi.fn() }))
vi.mock('../../api/accommodations', async importOriginal => ({
  ...(await importOriginal<typeof import('../../api/accommodations')>()),
  updateAccommodation: api.updateAccommodation,
  createAccommodation: api.createAccommodation,
}))

import ParentPlanPanel from './ParentPlanPanel'

const acc = (id: string, name: string, lo: number | null) => ({
  id, name, treatment_plan_id: 'plan1', trigger_situation_id: 's1',
  parent_user_id: null, description: null, distress_min: lo, distress_max: lo, display_order: 0,
  accommodator: 'parent', created_at: '2026-09-01T00:00:00Z',
})

function open(triggers = [{ id: 's1', name: 'School mornings' }], list = [
  acc('a1', 'Lies down with them at bedtime', 7),
  acc('a2', "Answers for them at the doctor's", 3),
  acc('a3', 'Texts them every hour at a sleepover', null),
]) {
  const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } })
  qc.setQueryData(['accommodations', 'plan1'], list)
  qc.setQueryData(['insights', 'pt1', 'accommodation'], [
    { id: 'i1', kind: 'accommodation', name: 'Leaves the hall light on', evidence_count: 0, sources: ['parent'], added: false, named_by_parent: true, situation_id: 's1' },
  ])
  // The situation name avoids the words the row matcher looks for, so it isn't counted as a row.
  render(
    <QueryClientProvider client={qc}>
      <ParentPlanPanel planId="plan1" patientId="pt1" triggers={triggers} />
    </QueryClientProvider>,
  )
}

const rowNames = () => screen.getAllByText(/bedtime|doctor's|sleepover/).map(el => el.textContent)

beforeEach(() => {
  api.updateAccommodation.mockReset().mockResolvedValue({})
  api.createAccommodation.mockReset().mockResolvedValue({})
})

describe('the parent plan', () => {
  it('shows the plan easiest first, with nothing to add until Edit plan', () => {
    open()
    expect(rowNames()).toEqual(["Answers for them at the doctor's", 'Lies down with them at bedtime', 'Texts them every hour at a sleepover'])
    // Worked on through the action plan: no status and no Plan it here (Peter, 2026-11-29).
    expect(screen.queryByText(/Not started|Working on it|Stopped/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Plan it' })).not.toBeInTheDocument()
    expect(screen.getByText('School mornings')).toBeInTheDocument()
    expect(screen.queryByPlaceholderText('e.g. lies down with them at bedtime')).not.toBeInTheDocument()
    expect(screen.queryByText('From monitoring — tap to add')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ask the parent' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Remove/ })).not.toBeInTheDocument()
  })

  it('Edit plan opens the editor: inline add, suggestions, child ratings — no conversation', () => {
    open()
    fireEvent.click(screen.getByRole('button', { name: '▸ Edit plan' }))
    fireEvent.click(screen.getByTitle('Show its accommodations'))
    // The old "ask the parent" conversation is gone.
    expect(screen.queryByRole('button', { name: 'Ask the parent' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Child ratings' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remove “Lies down with them at bedtime”' })).toBeInTheDocument()
    // Suggestions (per situation) and the inline add show without a further click.
    expect(screen.getByText('From monitoring — tap to add')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Leaves the hall light on/ })).toHaveTextContent('from the parent’s app')
    expect(screen.getByPlaceholderText('e.g. lies down with them at bedtime')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Save plan' }))
    expect(screen.getByRole('button', { name: '▸ Edit plan' })).toBeInTheDocument()
  })

  it('adds an accommodation with a required Fear Level range under its situation', async () => {
    open()
    fireEvent.click(screen.getByRole('button', { name: '▸ Edit plan' }))
    fireEvent.click(screen.getByTitle('Show its accommodations'))
    fireEvent.change(screen.getByPlaceholderText('e.g. lies down with them at bedtime'),
      { target: { value: 'Stays in the room until asleep' } })
    // "From" is required — Add stays disabled until it's set.
    expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText('New accommodation Fear Level from'), { target: { value: '6' } })
    fireEvent.change(screen.getByLabelText('New accommodation Fear Level to'), { target: { value: '9' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(api.createAccommodation).toHaveBeenCalledWith('plan1', {
      name: 'Stays in the room until asleep', trigger_situation_id: 's1', distress_min: 6, distress_max: 9,
    }))
  })

  it('while building, an accommodation can be given a Fear Level range', async () => {
    open()
    fireEvent.click(screen.getByRole('button', { name: '▸ Edit plan' }))
    fireEvent.click(screen.getByTitle('Show its accommodations'))
    // a1 (bedtime) starts at 7–7; widening "to" to 9 saves the range.
    const to = screen.getByLabelText('Fear Level to for “Lies down with them at bedtime”')
    fireEvent.change(to, { target: { value: '9' } })
    fireEvent.blur(to)
    await waitFor(() => expect(api.updateAccommodation).toHaveBeenCalledWith('plan1', 'a1', { distress_min: 7, distress_max: 9 }))
  })

  it('edits like the ladder: situations closed, one open at a time, and Save the only way out', () => {
    open([{ id: 's1', name: 'School mornings' }, { id: 's2', name: 'Bus rides' }])
    fireEvent.click(screen.getByRole('button', { name: '▸ Edit plan' }))
    expect(screen.queryByPlaceholderText('e.g. lies down with them at bedtime')).not.toBeInTheDocument()
    fireEvent.click(screen.getAllByTitle('Show its accommodations')[0])
    fireEvent.click(screen.getByTitle('Show its accommodations'))
    expect(screen.getAllByPlaceholderText('e.g. lies down with them at bedtime')).toHaveLength(1)
    expect(screen.queryByText(/bedtime|doctor's|sleepover/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Back to the plan|Cancel/ })).not.toBeInTheDocument()
  })

  it('says Build plan only while there is nothing on it', () => {
    open(undefined, [])
    expect(screen.getByRole('button', { name: '▸ Build plan' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '▸ Edit plan' })).not.toBeInTheDocument()
  })
})
