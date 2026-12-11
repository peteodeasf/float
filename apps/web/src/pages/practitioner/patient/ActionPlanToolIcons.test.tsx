// The tool tiles, the side a page is added on, and the icons.
// docs/plans/action-plan-tool-icons.md; mockup https://claude.ai/artifact/GyTMmWeH5D73FZFTLW19px
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import type { ActionPlan, ActionPlanItem, PlanIn } from '../../../api/action_plans'

vi.mock('../../../api/tools', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../api/tools')>()),
  listTools: async () => [
    { id: 'mottos', name: 'Mottos', kind: 'strategy', audience: 'child', icon: 'mottos', summary: null, blocks: [], examples: [] },
    { id: 'nick', name: 'Nickname', kind: 'strategy', audience: 'both', icon: 'nickname', summary: null, blocks: [], examples: [] },
    { id: 'team', name: 'Team tag', kind: 'strategy', audience: 'parent', icon: 'team', summary: null, blocks: [], examples: [] },
  ],
}))
vi.mock('../../../api/treatment', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../api/treatment')>()),
  getPatientExperiments: async () => [], getTreatmentPlan: async () => null,
}))

import { PlanEditor, PlanView } from './ActionPlanCard'

const tool = (over: Partial<ActionPlanItem>): ActionPlanItem =>
  ({ id: 'i', kind: 'tool', label: 'Nickname', note: null, reward_for: null, tool_id: 'nick', tool_name: null, tool_icon: 'nickname', done: false, done_by: null, done_at: null, ...over })
const plan = (items: ActionPlanItem[]): ActionPlan =>
  ({ id: 'p1', patient_id: 'c1', session_number: 1, starts_on: '2026-12-11', ends_on: '2026-12-18', state: 'draft', done_count: 0, items })
const wrap = (el: React.ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{el}</QueryClientProvider>)
const edit = (items: ActionPlanItem[] = [], onSave: (b: PlanIn) => void = () => {}) =>
  wrap(<PlanEditor patientId="c1" childName="Lily" plan={plan(items)} saving={false} error={null} onSave={onSave} onCancel={() => {}} />)

/** The tiles in the open picker, by name. */
const tiles = (box: HTMLElement) =>
  within(box).getAllByRole('button', { name: /^Add / }).map(b => b.getAttribute('aria-label')!.slice(4))
/** Opens a side's picker once the Library has loaded, and returns its box. */
const openPicker = async (name: string) => {
  fireEvent.click(await screen.findByRole('button', { name }))
  const box = screen.getByText(name.slice(2)).parentElement!.parentElement!
  await within(box).findAllByRole('button', { name: /^Add / })
  return box
}

describe('the tool picker', () => {
  it("offers the parent pages for the parent or for both, and the child's for the child or both", async () => {
    edit()
    const child = await openPicker('+ Add a tool or strategy')
    expect(tiles(child)).toEqual(['Mottos', 'Nickname'])
    fireEvent.click(within(child).getByRole('button', { name: 'Cancel' }))
    expect(tiles(await openPicker('+ Add a strategy'))).toEqual(['Nickname', 'Team tag'])
  })

  it('shows each page as a tile with its icon', async () => {
    edit()
    const box = await openPicker('+ Add a strategy')
    const tile = within(box).getByRole('button', { name: 'Add Team tag' })
    expect(tile.querySelector('[data-icon="team"]')).not.toBeNull()
  })

  it('saves a page for both as the side it was added on', async () => {
    const onSave = vi.fn()
    edit([], onSave)
    await openPicker('+ Add a strategy')
    fireEvent.click(screen.getByRole('button', { name: 'Add Nickname' }))
    await openPicker('+ Add a tool or strategy')
    fireEvent.click(screen.getByRole('button', { name: 'Add Nickname' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(onSave.mock.calls[0][0].items.map((i: PlanIn['items'][number]) => [i.tool_id, i.parent_only])).toEqual([
      ['nick', true], ['nick', false]])
  })

  it('counts a page as used on its own side only', async () => {
    edit([tool({ parent_only: false })])
    const child = await openPicker('+ Add a tool or strategy')
    expect(tiles(child)).toEqual(['Mottos'])
    fireEvent.click(within(child).getByRole('button', { name: 'Cancel' }))
    expect(tiles(await openPicker('+ Add a strategy'))).toEqual(['Nickname', 'Team tag'])
  })
})

describe('icons on the plan', () => {
  const items = [
    tool({ id: 'a', label: 'The Worry Monster', tool_name: 'Nickname' }),
    tool({ id: 'b', label: 'Squeeze a ball', tool_id: null, tool_icon: null }),
    tool({ id: 'c', label: 'Team tag', tool_id: 'team', tool_icon: 'team', parent_only: true }),
  ]
  const icons = (c: HTMLElement) => [...c.querySelectorAll('[data-icon]')].map(e => e.getAttribute('data-icon'))

  it('are before each line in the editor, a pencil for one written in', async () => {
    const { container } = edit(items)
    await screen.findByText('Team tag')
    expect(icons(container)).toEqual(['nickname', 'own', 'team'])
  })

  it('are on the plan as it reads', async () => {
    const { container } = wrap(<PlanView patientId="c1" childName="Lily" plan={{ ...plan(items), state: 'current' }} />)
    await screen.findByText('The Worry Monster')
    expect(icons(container)).toEqual(['nickname', 'own', 'team'])
  })
})
