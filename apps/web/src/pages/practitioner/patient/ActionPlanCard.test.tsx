import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import type { ActionPlan, ActionPlanItem } from '../../../api/action_plans'
import type { PlannedExperiment } from '../../../api/treatment'

const db = vi.hoisted(() => ({ experiments: [] as unknown[] }))
const api = vi.hoisted(() => ({ deleteActionPlan: vi.fn() }))
vi.mock('../../../api/action_plans', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../api/action_plans')>()),
  deleteActionPlan: api.deleteActionPlan,
}))
vi.mock('../../../api/treatment', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../api/treatment')>()),
  getPatientExperiments: async () => db.experiments,
}))

import { PlanView } from './ActionPlanCard'

const item = (over: Partial<ActionPlanItem>): ActionPlanItem =>
  ({ id: 'i1', kind: 'reward', label: 'Pizza', text: 'Pizza', note: null, reward_for: null, done: false, done_by: null, done_at: null, ...over })
const exposure = item({ id: 'e1', kind: 'exposure', label: 'Order a drink', text: null, avoidance_behavior_id: 'r1' })
const setUp = (confidence_level: string) =>
  ({ id: 'x1', avoidance_behavior_id: 'r1', status: 'planned', confidence_level }) as PlannedExperiment

const onShare = vi.fn()
function show(...items: ActionPlanItem[]) {
  const plan: ActionPlan = { id: 'p1', patient_id: 'c1', session_number: 1, starts_on: '2026-11-27', ends_on: '2026-12-04', state: 'draft', done_count: 0, items }
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PlanView patientId="c1" childName="Jackson" plan={plan} onShare={onShare} />
    </QueryClientProvider>,
  )
  return screen.getByRole('button', { name: 'Share with family' })
}

beforeEach(() => { db.experiments = []; onShare.mockClear() })

describe("a draft's Share with family button", () => {
  it('is off when the plan has no lines', () => {
    const button = show()
    expect(button).toBeDisabled()
    fireEvent.click(button)
    expect(onShare).not.toHaveBeenCalled()
  })

  it.each([
    ['a blank reward', item({ label: '', text: ' ' })],
    ['a blank parent instruction', item({ kind: 'parent_instruction', label: '', text: null })],
    ['a blank written-in tool', item({ kind: 'tool', label: '', text: null, tool_id: null })],
    ['an exposure whose rung was deleted', item({ kind: 'exposure', avoidance_behavior_id: null })],
    ['an accommodation that was deleted', item({ kind: 'accommodation', accommodation_behavior_id: null })],
  ])('is off when one line is %s', (_, line) => {
    expect(show(item({ id: 'ok' }), line)).toBeDisabled()
  })

  it('is off while an exposure is not set up', () => {
    expect(show(exposure)).toBeDisabled()
  })

  it('is off while an exposure is answered only part way, with no confidence yet', async () => {
    db.experiments = [{ ...setUp('high'), confidence_level: null }]
    const button = show(exposure)
    await screen.findByText(/To share it, set up each exposure/)
    expect(button).toBeDisabled()
  })

  // High is recommended, not required (Peter, 2026-12-03). docs/plans/action-plan-scheduling.md
  it('turns on once an exposure is set up, at Medium confidence too', async () => {
    db.experiments = [setUp('medium')]
    const button = show(exposure)
    await waitFor(() => expect(button).toBeEnabled())
  })

  it('turns on once every exposure is set up', async () => {
    db.experiments = [setUp('high')]
    const button = show(exposure)
    await waitFor(() => expect(button).toBeEnabled())
    fireEvent.click(button)
    expect(onShare).toHaveBeenCalledOnce()
  })

  it('is on for complete lines, including a Library tool with no wording of its own', () => {
    expect(show(item({}), item({ id: 't1', kind: 'tool', label: 'Mottos', text: null, tool_id: 't' }),
      item({ id: 'a1', kind: 'accommodation', label: 'Ordering for them', text: null, accommodation_behavior_id: 'a' }))).toBeEnabled()
  })
})

describe('deleting a plan', () => {
  const openMenu = () => {
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete action plan' }))
  }
  beforeEach(() => { api.deleteActionPlan.mockReset() })

  it('asks first, and Cancel deletes nothing', () => {
    show(item({}))
    openMenu()
    expect(screen.getByText('Delete this draft?')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByText('Delete this draft?')).toBeNull()
    expect(api.deleteActionPlan).not.toHaveBeenCalled()
  })

  it('deletes this plan on Yes', async () => {
    api.deleteActionPlan.mockResolvedValue(undefined)
    show(item({}))
    openMenu()
    fireEvent.click(screen.getByRole('button', { name: 'Yes, delete' }))
    await waitFor(() => expect(api.deleteActionPlan).toHaveBeenCalledWith('p1'))
  })

  it('says so when it fails', async () => {
    api.deleteActionPlan.mockRejectedValue(new Error('no'))
    show(item({}))
    openMenu()
    fireEvent.click(screen.getByRole('button', { name: 'Yes, delete' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("That didn't delete. Try again.")
  })
})
