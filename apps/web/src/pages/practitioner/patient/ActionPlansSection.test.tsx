import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const db = vi.hoisted(() => ({ rungs: [] as unknown[], plans: [] as unknown[], tp: { id: 'tp1' } as unknown }))
vi.mock('../../../api/treatment', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../api/treatment')>()),
  getTreatmentPlan: async () => db.tp,
  getPlanRungs: async () => db.rungs,
  getPatientExperiments: async () => [],
}))
vi.mock('../../../api/action_plans', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../api/action_plans')>()),
  getActionPlans: async () => db.plans,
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

beforeEach(() => { db.rungs = []; db.plans = []; db.tp = { id: 'tp1' } })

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
