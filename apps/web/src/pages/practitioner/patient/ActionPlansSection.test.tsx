import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const db = vi.hoisted(() => ({ rungs: [] as unknown[], plans: [] as unknown[], tp: { id: 'tp1' } as unknown, deleted: [] as string[], failReads: false, failAfterDelete: false }))
vi.mock('../../../api/treatment', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../api/treatment')>()),
  getTreatmentPlan: async () => db.tp,
  getPlanRungs: async () => db.rungs,
  getPatientExperiments: async () => [],
}))
vi.mock('../../../api/action_plans', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../api/action_plans')>()),
  getActionPlans: async () => { if (db.failReads) throw new Error('offline'); return db.plans },
  deleteActionPlan: async (id: string) => { db.deleted.push(id); db.plans = (db.plans as { id: string }[]).filter(p => p.id !== id); db.failReads = db.failAfterDelete },
}))
vi.mock('../../../api/patients', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../api/patients')>()),
  getPatient: async () => ({ name: 'Jackson Browne' }),
}))

import ActionPlansSection from './ActionPlansSection'

const show = () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ActionPlansSection patientId="c1" />
    </QueryClientProvider>,
  )
  return screen.findByRole('button', { name: '+ New action plan' })
}
const current = { id: 'p1', patient_id: 'c1', session_number: 1, starts_on: '2026-11-27', ends_on: '2026-12-04', state: 'current', done_count: 0, items: [] }

beforeEach(() => { db.rungs = []; db.plans = []; db.tp = { id: 'tp1' }; db.deleted = []; db.failReads = false; db.failAfterDelete = false })

describe('+ New action plan', () => {
  it.each([['the ladder has no rungs', { id: 'tp1' }], ['there is no treatment plan', null]])('is off and says why when %s', async (_, tp) => {
    db.tp = tp
    const button = await show()
    expect(await screen.findByText('The ladder is empty. Add a rung before making an action plan.')).toBeVisible()
    expect(button).toBeDisabled()
  })

  it('is off beside a current plan too', async () => {
    db.plans = [current]
    const button = await show()
    await waitFor(() => expect(button).toHaveAttribute('title', expect.stringContaining('ladder is empty')))
    expect(button).toBeDisabled()
  })

  it.each([['first plan', []], ['next plan', [current]]])('is on for the %s once the ladder has a rung', async (_, plans) => {
    db.plans = plans
    db.rungs = [{ id: 'r1' }]
    const button = await show()
    await waitFor(() => expect(button).toBeEnabled())
  })
})

describe('deleting a plan', () => {
  const at = (id: string, state: string) => ({ ...current, id, state, items: [{ id: `${id}-r`, kind: 'reward', label: `Reward ${id}`, text: 'x', note: null, reward_for: null, done: false, done_by: null, done_at: null }] })
  const ask = async () => {
    fireEvent.click((await screen.findAllByRole('button', { name: 'More actions' }))[0])
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete action plan' }))
  }

  it('does not carry the question over to the plan that takes its place', async () => {
    db.plans = [at('next', 'upcoming'), at('now', 'current')]
    await show()
    await ask()
    fireEvent.click(screen.getByRole('button', { name: 'Yes, delete' }))
    await screen.findByText('Reward next')
    expect(screen.queryByRole('button', { name: 'Yes, delete' })).toBeNull()
    expect(db.deleted).toEqual(['now'])
  })

  it('takes the plan off the screen even when reloading the plans fails', async () => {
    db.plans = [at('now', 'current')]
    db.failAfterDelete = true
    await show()
    await ask()
    fireEvent.click(screen.getByRole('button', { name: 'Yes, delete' }))
    await waitFor(() => expect(screen.queryByText('Reward now')).toBeNull())
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it.each([
    ['current', /It leaves the family's apps/],
    ['upcoming', /The family can't see it yet/],
  ])('says what happens to the family for a plan that is %s', async (state, text) => {
    db.plans = [at('p', state)]
    await show()
    await ask()
    expect(screen.getByText(text)).toBeVisible()
  })

  it("warns that a closed plan leaves the family's apps only when it is the one they see", async () => {
    db.plans = [at('b', 'closed'), at('a', 'closed')]
    await show()
    const rows = screen.getAllByRole('button', { expanded: false }).filter(b => /Closed/.test(b.textContent ?? ''))
    fireEvent.click(rows[0])
    await ask()
    expect(screen.getByText(/It leaves the family's apps/)).toBeVisible()
    fireEvent.click(rows[1])
    await ask()
    expect(screen.queryByText(/It leaves the family's apps/)).toBeNull()
    expect(screen.getByText(/^Delete this plan\? Its ticks/)).toBeVisible()
  })
})
