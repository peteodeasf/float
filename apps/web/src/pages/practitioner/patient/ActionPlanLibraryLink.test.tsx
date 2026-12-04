import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import type { ActionPlan, ActionPlanItem } from '../../../api/action_plans'

vi.mock('../../../api/tools', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../api/tools')>()),
  // Only published pages are listed: 'hidden' is a page unpublished since.
  listTools: async () => [
    { id: 'hill', name: 'The worry hill', kind: 'tool', audience: 'child', summary: null, blocks: [], examples: [] },
    { id: 'mottos', name: 'Mottos', kind: 'strategy', audience: 'both', summary: null, blocks: [], examples: [{ id: 'x', name: 'Wait and see', how_used: null }] },
  ],
}))
vi.mock('../../../api/treatment', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../api/treatment')>()),
  getPatientExperiments: async () => [], getTreatmentPlan: async () => null,
}))

import { PlanEditor, PlanView } from './ActionPlanCard'

const tool = (over: Partial<ActionPlanItem>): ActionPlanItem =>
  ({ id: 'i', kind: 'tool', label: 'The worry hill', note: null, reward_for: null, tool_id: 'hill', tool_name: null, done: false, done_by: null, done_at: null, ...over })
const plan = (state: ActionPlan['state'], items: ActionPlanItem[]): ActionPlan =>
  ({ id: 'p1', patient_id: 'c1', session_number: 1, starts_on: '2026-11-27', ends_on: '2026-12-04', state, done_count: 0, items })
const wrap = (el: React.ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{el}</QueryClientProvider>)
const view = (state: ActionPlan['state'], ...items: ActionPlanItem[]) =>
  wrap(<PlanView patientId="c1" childName="Jackson" plan={plan(state, items)} />)
const edit = (...items: ActionPlanItem[]) =>
  wrap(<PlanEditor patientId="c1" childName="Jackson" plan={plan('current', items)} saving={false} error={null} onSave={() => {}} onCancel={() => {}} />)

describe("a tool's or strategy's Library link", () => {
  it.each(['current', 'draft', 'closed'] as const)('is the line itself on a %s plan, in a new tab', async state => {
    view(state, tool({}))
    const link = await screen.findByRole('link', { name: 'The worry hill' })
    expect(link).toHaveAttribute('href', '/education/tools/hill')
    expect(link).toHaveAttribute('target', '_blank')
  })

  it('is the page an example comes from', async () => {
    view('current', tool({ label: 'Wait and see', tool_id: 'mottos', tool_name: 'Mottos' }))
    expect(await screen.findByRole('link', { name: 'Mottos' })).toHaveAttribute('href', '/education/tools/mottos')
    expect(screen.getByText(/Wait and see/)).toBeVisible()
  })

  it('is left out for a written-in tool and for a page unpublished since', async () => {
    view('current', tool({}), tool({ id: 'w', label: 'Squeeze a stress ball', tool_id: null }), tool({ id: 'h', label: 'Old page', tool_id: 'hidden' }))
    await screen.findByRole('link', { name: 'The worry hill' })
    expect(screen.getAllByRole('link')).toHaveLength(1)
    expect(screen.getByText('Old page')).toBeVisible()
  })

  it('is in the edit view, and keeps the page name when the line is reworded', async () => {
    edit(tool({}))
    await screen.findByRole('link', { name: 'The worry hill' })
    // The wording reads as text; a click opens the box (Peter, 2026-12-03).
    fireEvent.click(screen.getByRole('button', { name: /^Wording on this plan/ }))
    fireEvent.change(screen.getByLabelText('Wording on this plan'), { target: { value: 'Draw the hill' } })
    await waitFor(() => expect(screen.getByRole('link', { name: 'The worry hill' })).toHaveAttribute('href', '/education/tools/hill'))
  })
})

describe('the plan editor, kept short (Peter, 2026-12-03)', () => {
  it('shows a note as one line, and "+ Note" only where there is none', async () => {
    edit(tool({ id: 'a', note: 'Use it before school' }), tool({ id: 'b', tool_id: 'mottos', label: 'Mottos' }))
    expect(await screen.findByText('Note: Use it before school')).toBeVisible()
    expect(screen.getAllByRole('button', { name: '+ Note' })).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: '+ Note' }))
    expect(screen.getByLabelText('Note for the patient')).toHaveValue('')
  })

  // Peter, 2026-12-04: a line in Parent work is for the parent, so its note is too.
  it("says the note is for the parent on a Parent work line", async () => {
    edit(tool({ id: 'a', parent_only: true }))
    fireEvent.click(await screen.findByRole('button', { name: '+ Note' }))
    expect(screen.getByPlaceholderText('Add a note for the parent')).toBeVisible()
  })

  // Peter, 2026-12-04: × asks first, as removing a rung on the ladder does.
  it('asks before taking a line out', async () => {
    edit(tool({ id: 'a' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Remove The worry hill' }))
    const asking = screen.getByText('Remove?').parentElement!
    fireEvent.click(within(asking).getByRole('button', { name: 'Cancel' }))
    expect(screen.getByText('The worry hill')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Remove The worry hill' }))
    fireEvent.click(screen.getByRole('button', { name: 'Yes, remove' }))
    expect(screen.queryByText('The worry hill')).toBeNull()
  })

  it('adds a tool from one button: the Library pages, then a page\'s examples', async () => {
    edit()
    fireEvent.click(await screen.findByRole('button', { name: '+ Add a tool or strategy' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Add Mottos' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add Wait and see' }))
    expect(await screen.findByRole('button', { name: /^Wording on this plan: Wait and see/ })).toBeVisible()
    expect(screen.getByRole('button', { name: '+ Add a tool or strategy' })).toBeVisible()
  })
})
