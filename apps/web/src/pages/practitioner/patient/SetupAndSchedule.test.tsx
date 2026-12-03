import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const api = vi.hoisted(() => ({ setUpInSession: vi.fn(), scheduleExposures: vi.fn() }))
vi.mock('../../../api/treatment', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../api/treatment')>()),
  setUpInSession: api.setUpInSession,
  scheduleExposures: api.scheduleExposures,
}))

import { SetupAndSchedule } from './SetupAndSchedule'

const rung = (id: string, name: string) => ({
  id, name, trigger_situation_id: null, description: null, behavior_type: 'scenario',
  distress_thermometer_when_refraining: 5, behavior_library_id: null, parent_behavior_id: null, created_at: '2026-09-01T00:00:00Z',
})
const RUNGS = [rung('r1', 'Order my own food'), rung('r2', 'Ask my teacher a question')]
// r1 is set up already; r2 is not.
const SET_UP = {
  id: 'x1', avoidance_behavior_id: 'r1', status: 'planned', scheduled_date: null, scheduled_time_bucket: null,
  confidence_level: 'high', prediction: 'They will laugh', bip_before: 60, distress_thermometer_expected: 5,
  created_at: '2026-12-01T00:00:00Z',
}

function open() {
  const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } })
  qc.setQueryData(['plan', 'c1'], { id: 'tp1' })
  qc.setQueryData(['plan-rungs', 'tp1'], RUNGS)
  qc.setQueryData(['experiments', 'c1'], [SET_UP])
  const onClose = vi.fn()
  render(
    <QueryClientProvider client={qc}>
      <SetupAndSchedule patientId="c1" childName="Maya" startsOn="2026-12-03" endsOn="2026-12-05" onClose={onClose}
        exposures={[{ rungId: 'r1', label: 'Order my own food' }, { rungId: 'r2', label: 'Ask my teacher a question' }]} />
    </QueryClientProvider>,
  )
  return { onClose }
}
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))

beforeEach(() => {
  // Days before today cannot be ticked, so the test runs on the plan's first day.
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-03T10:00:00'))
  api.setUpInSession.mockReset().mockResolvedValue({ id: 'x2' })
  api.scheduleExposures.mockReset().mockResolvedValue(undefined)
})

afterEach(() => vi.useRealTimers())

describe('Set up and schedule', () => {
  it('starts with the exposure not set up, saves it on Next, then schedules the days ticked', async () => {
    const { onClose } = open()
    expect(await screen.findByRole('heading', { name: 'Ask my teacher a question' })).toBeInTheDocument()
    expect(screen.getByText('Exposure 1 of 2')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('What are you most worried will happen?'), { target: { value: 'She will sigh' } })
    click('Medium')
    click('Next exposure')
    await waitFor(() => expect(api.setUpInSession).toHaveBeenCalledWith('r2', expect.objectContaining({ prediction: 'She will sigh', confidence_level: 'medium' })))

    // The one already set up comes second, filled in. Nothing changed, so Next does not save it again.
    expect(await screen.findByRole('heading', { name: 'Order my own food' })).toBeInTheDocument()
    expect(screen.getByLabelText('What are you most worried will happen?')).toHaveValue('They will laugh')
    click('Next')
    expect(await screen.findByText('Last step: schedule')).toBeInTheDocument()
    expect(api.setUpInSession).toHaveBeenCalledTimes(1)

    // One column per day of the plan; time of day starts on Any time.
    expect(screen.getAllByRole('checkbox', { name: /^Order my own food,/ })).toHaveLength(3)
    expect(screen.getByLabelText('Time of day for Order my own food')).toHaveValue('')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Order my own food, Friday, December 4' }))
    fireEvent.change(screen.getByLabelText('Time of day for Order my own food'), { target: { value: 'evening' } })
    expect(screen.getByText('Maya has 1 exposure to do, on 1 day.')).toBeInTheDocument()
    click('Save')

    await waitFor(() => expect(onClose).toHaveBeenCalled())
    // Only the exposure whose days changed is sent.
    const [, items, startsAt, endsAt] = api.scheduleExposures.mock.calls[0]
    // The plan's days bound what is changed: Dec 3 to the end of Dec 5.
    expect(new Date(startsAt).getDate()).toBe(3)
    expect(new Date(endsAt).getDate()).toBe(6)
    expect(items).toHaveLength(1)
    expect(items[0].avoidance_behavior_id).toBe('r1')
    expect(items[0].scheduled_time_bucket).toBe('evening')
    expect(new Date(items[0].scheduled_dates[0]).getDate()).toBe(4)
    expect(new Date(items[0].scheduled_dates[0]).getHours()).toBe(19)
  })
})
