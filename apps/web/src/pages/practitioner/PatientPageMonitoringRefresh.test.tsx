import { afterEach, describe, it, expect, vi } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

// What the server holds. A test adds to it while the page is open. The Case Summary never changes.
const { server, get } = vi.hoisted(() => {
  const server = { situations: [] as string[] }
  const get = vi.fn(async (url: string) => {
    if (url.endsWith('/monitoring-form/report')) {
      return { data: {
        patient_name: 'Sam Rivera', total_entries: server.situations.length, date_range: null,
        entries: server.situations.map((situation, i) => ({ id: `e${i}`, entry_date: '2026-11-20', situation })),
      } }
    }
    if (url.endsWith('/monitoring-form')) {
      return { data: { id: 'f1', status: 'in_progress', access_token: 't', recipients: [], entries_count: server.situations.length } }
    }
    if (url.endsWith('/case-summary/status')) {
      const n = server.situations.length
      return { data: { updating: false, changed_at: null, observations_version: n ? `${n}:t` : null } }
    }
    return { data: null }
  })
  return { server, get }
})
vi.mock('../../api/client', async importOriginal => {
  const real = await importOriginal<typeof import('../../api/client')>()
  return { ...real, apiClient: { get, post: get, put: get, patch: get, delete: get } }
})
vi.mock('../../components/ui/PractitionerNav', () => ({ default: () => null }))

import PatientPage from './PatientPage'

const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

async function open(tab: string) {
  vi.useFakeTimers()
  const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } })
  qc.setQueryData(['patient', 'pt1'], { id: 'pt1', name: 'Sam Rivera', closed_at: null })
  qc.setQueryData(['plan', 'pt1'], { id: 'plan1', patient_id: 'pt1', status: 'setup', nickname: null })
  qc.setQueryData(['parents', 'pt1'], [])
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/patients/pt1?tab=${tab}`]}>
        <Routes><Route path="/patients/:patientId" element={<PatientPage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await wait(100)
}

afterEach(() => { cleanup(); vi.useRealTimers(); get.mockClear() })

describe('the open Monitoring tab', () => {
  it.each([
    ['the first observation', []],
    ['a second observation', ['School drop-off']],
  ])('shows %s without a page refresh', async (_name, before) => {
    server.situations = before
    await open('monitoring')
    expect(screen.queryByText('Ordering lunch')).toBeNull()
    server.situations = [...before, 'Ordering lunch']
    await wait(10_500)
    expect(screen.getByText('Ordering lunch')).toBeTruthy()
  })

  it('does not reload the observations while nothing has changed', async () => {
    server.situations = ['School drop-off']
    await open('monitoring')
    get.mockClear()
    await wait(21_000)
    expect(get.mock.calls.filter(([url]) => url.includes('/monitoring-form'))).toEqual([])
  })
})
