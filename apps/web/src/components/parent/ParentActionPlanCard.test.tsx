// The parent's own tools are under "For you", with their icons.
// docs/plans/action-plan-tool-icons.md; mockup https://claude.ai/artifact/GyTMmWeH5D73FZFTLW19px
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ActionPlan, ActionPlanItem } from '../../api/action_plans'

const line = (over: Partial<ActionPlanItem>): ActionPlanItem =>
  ({ id: over.label!, kind: 'tool', note: null, reward_for: null, done: false, done_by: null, done_at: null, label: '', ...over })
const PLAN: ActionPlan = {
  id: 'p', patient_id: 'c', session_number: 1, starts_on: '2026-12-11', ends_on: '2026-12-18', state: 'current', done_count: 0,
  items: [
    line({ label: 'The Worry Monster', tool_icon: 'nickname', parent_only: false }),
    line({ label: 'Polite ignoring', tool_icon: 'ignoring', parent_only: true }),
    line({ label: 'Lying with her', kind: 'accommodation' }),
    line({ label: 'Pick the movie', kind: 'reward' }),
  ],
}
vi.mock('../../api/action_plans', async importOriginal => ({
  ...(await importOriginal<typeof import('../../api/action_plans')>()),
  getParentActionPlan: async () => PLAN,
}))

import ParentActionPlanCard from './ParentActionPlanCard'

describe("the parent app's action plan", () => {
  it('lists the child\'s tools under the child and the parent\'s under "For you", each with its icon', async () => {
    render(<QueryClientProvider client={new QueryClient()}><ParentActionPlanCard childName="Lily" /></QueryClientProvider>)
    const group = async (title: string) => (await screen.findByText(title)).parentElement!
    const lines = (g: HTMLElement) => [...g.querySelectorAll('li')].map(li =>
      [li.textContent, li.querySelector('[data-icon]')?.getAttribute('data-icon') ?? null])
    expect(lines(await group('For Lily'))).toEqual([['The Worry Monster', 'nickname']])
    const forYou = lines(await group('For you'))
    expect(forYou[0][0]).toMatch(/^Lying with her/)
    expect(forYou[1]).toEqual(['Polite ignoring', 'ignoring'])
    expect(lines(await group('Rewards'))[0][1]).toBeNull()
  })
})
