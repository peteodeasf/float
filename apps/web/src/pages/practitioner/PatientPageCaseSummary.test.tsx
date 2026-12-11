import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

// No backend here: every request answers "nothing", and the page's data is seeded below.
vi.mock('../../api/client', async importOriginal => {
  const real = await importOriginal<typeof import('../../api/client')>()
  const empty = vi.fn(async () => ({ data: null }))
  return { ...real, apiClient: { get: empty, post: empty, put: empty, patch: empty, delete: empty } }
})

// The nav needs a signed-in clinician; it is not what this test is about.
vi.mock('../../components/ui/PractitionerNav', () => ({ default: () => null }))

import PatientPage from './PatientPage'

function openTab(tab: string, preliminaryReport?: object) {
  const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } })
  qc.setQueryData(['patient', 'pt1'], { id: 'pt1', name: 'Sam Rivera', closed_at: null })
  qc.setQueryData(['plan', 'pt1'], { id: 'plan1', patient_id: 'pt1', status: 'setup' })
  // The Chat tab lists each parent's thread; the empty mock above would answer null, not a list.
  qc.setQueryData(['parents', 'pt1'], [])
  if (preliminaryReport) qc.setQueryData(['formulation', 'pt1'], { id: 'f1', patient_id: 'pt1', preliminary_report: preliminaryReport })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/patients/pt1?tab=${tab}`]}>
        <Routes><Route path="/patients/:patientId" element={<PatientPage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

// Peter, issue #54: the Case Summary was in two places, under Monitoring and under Plan. It is one
// tab now, beside Monitoring, Sessions, Plan, Progress and Chat. These keep a second copy from
// coming back.
describe('Building Blocks (was Case Summary)', () => {
  it('opens as its own tab', async () => {
    openTab('summary')
    expect(await screen.findByRole('heading', { name: 'Building Blocks' })).toBeTruthy()
  })

  it('sits after Sessions and before Plan (Peter, 2026-12-09)', async () => {
    openTab('monitoring')
    await screen.findAllByText('Sam Rivera')
    const tabs = Array.from(document.querySelectorAll('button.float-tab')).map(b => b.textContent)
    expect(tabs).toEqual(['Monitoring', 'Sessions', 'Building Blocks', 'Plan', 'Progress', 'Chat'])
  })

  it.each(['monitoring', 'sessions', 'plan', 'progress', 'chat'])(
    'has one tab button and no second copy on the %s tab',
    async tab => {
      openTab(tab)
      await screen.findAllByText('Sam Rivera')
      expect(screen.getAllByRole('button', { name: 'Building Blocks' })).toHaveLength(1)
      expect(screen.queryByRole('heading', { name: 'Building Blocks' })).toBeNull()
    },
  )

  // Peter, 2026-12-04: the Treatment targets section only repeated the situations, so it was
  // removed. A summary saved before then still has them; they must not show.
  it('does not show treatment targets, even from an older saved summary', async () => {
    openTab('summary', {
      situations: [{ name: 'Bedtime / sleeping alone', fear_thermometer: 6 }],
      parental_responses: [], safety_behaviors: [], safety_section_label: 'Safety & avoidance behaviors',
      treatment_targets: ['Old target text'], generated_at: '2026-10-14T12:00:00Z',
    })
    expect(await screen.findByText('Bedtime / sleeping alone')).toBeTruthy()
    expect(screen.queryByText(/Treatment targets/i)).toBeNull()
    expect(screen.queryByText('Old target text')).toBeNull()
  })

  // Peter, 2026-12-04: parental responses get a hint, as safety and avoidance behaviors do.
  it('has a hint beside Parental responses', async () => {
    openTab('summary', {
      situations: [], parental_responses: ['Orders for her at restaurants'], safety_behaviors: [],
      safety_section_label: 'Safety & avoidance behaviors', generated_at: '2026-10-14T12:00:00Z',
    })
    expect(await screen.findByRole('button', { name: 'Parental responses' })).toBeTruthy()
  })
})
