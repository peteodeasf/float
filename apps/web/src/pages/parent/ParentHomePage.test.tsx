import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'

// No parent can be signed in here, so their identity is stubbed, every query is seeded, and the
// note save is recorded rather than sent.
vi.mock('../../context/ParentAuthContext', () => ({ useParentAuth: () => ({ logout: vi.fn() }) }))
const api = vi.hoisted(() => ({ createAccommodationNote: vi.fn() }))
vi.mock('../../api/parent', async importOriginal => ({
  ...(await importOriginal<typeof import('../../api/parent')>()),
  createAccommodationNote: api.createAccommodationNote,
}))

const answers = vi.hoisted(() => ({ parentAnswer: vi.fn() }))
vi.mock('../../api/action_plans', async importOriginal => ({
  ...(await importOriginal<typeof import('../../api/action_plans')>()),
  parentAnswer: answers.parentAnswer,
}))

import ParentActionPlanCard from '../../components/parent/ParentActionPlanCard'
import ParentHomePage from './ParentHomePage'

const EXPOSURE = {
  id: 'e1', situation_id: 's1', situation_name: 'Attending social events with peers',
  behavior_name: 'Stand at the edge of a group of peers', scheduled_date: '2026-09-25T15:00:00Z',
  scheduled_time_bucket: 'afternoon', status: 'committed',
}
const ACCS = [
  { id: 'a1', name: "I tell him he doesn't have to go", trigger_situation_id: 's1', fear_min: 6, fear_max: 8, display_order: 0 },
  { id: 'a2', name: 'I stay right next to him', trigger_situation_id: 's1', fear_min: 4, fear_max: 6, display_order: 1 },
  { id: 'a3', name: 'Something in another situation', trigger_situation_id: 's2', fear_min: 3, fear_max: 3, display_order: 0 },
]

function open({ shared = true, exposures = [EXPOSURE], accommodations = ACCS }: {
  shared?: boolean; exposures?: unknown[]; accommodations?: unknown[]
} = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } })
  qc.setQueryData(['parent-me'], { patient_name: 'Leo Bennett' })
  qc.setQueryData(['parent-upcoming'], exposures)
  qc.setQueryData(['parent-progress'], { shared })
  qc.setQueryData(['parent-accommodations'], accommodations)
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter><ParentHomePage /></MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  api.createAccommodationNote.mockReset().mockResolvedValue({})
})

const plan = (answer: string | null) => ({
  id: 'pl', patient_id: 'p', session_number: 1, starts_on: '2026-11-26', ends_on: '2026-12-03', state: 'current', done_count: 0,
  items: [{ id: 'i1', kind: 'accommodation', label: 'Lies down with him', note: null, reward_for: null, done: !!answer, done_by: null, done_at: null, answer }],
})

describe('the action plan on Home', () => {
  it('asks how it went with each accommodation, in words a parent will choose', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } })
    qc.setQueryData(['parent-action-plan'], plan(null))
    answers.parentAnswer.mockReset().mockImplementation(async (_: string, a: string | null) => plan(a))
    render(<QueryClientProvider client={qc}><ParentActionPlanCard childName="Leo" /></QueryClientProvider>)
    expect(screen.getAllByRole('button').map(b => b.textContent)).toEqual(['Every time', 'Mostly', 'Not yet'])
    fireEvent.click(screen.getByRole('button', { name: 'Mostly' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Mostly' })).toHaveAttribute('aria-pressed', 'true'))
    expect(answers.parentAnswer).toHaveBeenCalledWith('i1', 'mostly')
    // Pressing it again takes the answer back.
    fireEvent.click(screen.getByRole('button', { name: 'Mostly' }))
    await waitFor(() => expect(answers.parentAnswer).toHaveBeenLastCalledWith('i1', null))
  })
})

describe('the parent home, reoriented around the child', () => {
  it("shows the child's exposure with its situation's accommodations, hardest first", () => {
    open()
    expect(screen.getByText('Stand at the edge of a group of peers')).toBeInTheDocument()
    expect(screen.getByText('Your accommodation behaviors')).toBeInTheDocument()
    // Both accommodations for s1 show; the one from s2 does not.
    expect(screen.getByText("I tell him he doesn't have to go")).toBeInTheDocument()
    expect(screen.getByText('I stay right next to him')).toBeInTheDocument()
    expect(screen.queryByText('Something in another situation')).not.toBeInTheDocument()
    // Ranked by fear range, highest first: the 6–8 one comes before the 4–6 one.
    const harder = screen.getByText("I tell him he doesn't have to go")
    const easier = screen.getByText('I stay right next to him')
    expect(harder.compareDocumentPosition(easier) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // The fear-range chips show.
    expect(screen.getByText('6–8')).toBeInTheDocument()
    expect(screen.getByText('4–6')).toBeInTheDocument()
  })

  it('asks nothing and has no experiments on Home without an action plan', () => {
    open()
    expect(screen.queryByText('Did you hold the line?')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Plan an experiment' })).not.toBeInTheDocument()
  })

  it('"How did it go?" opens a note and saves it for that accommodation', async () => {
    open()
    fireEvent.click(screen.getAllByRole('button', { name: /How did it go/ })[0])
    fireEvent.change(screen.getByPlaceholderText('How did it go this time?'), { target: { value: 'Held the line, he was upset but went.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.createAccommodationNote).toHaveBeenCalledWith('a1', 'Held the line, he was upset but went.'))
  })

  it("tells the parent when the clinician hasn't shared the plan", () => {
    open({ shared: false })
    expect(screen.getByText(/hasn't shared Leo's plan/)).toBeInTheDocument()
    expect(screen.queryByText('Your accommodation behaviors')).not.toBeInTheDocument()
  })
})
