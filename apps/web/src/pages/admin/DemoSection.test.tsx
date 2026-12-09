// The Reset demo card. It deletes both demo families, so it must ask first; afterwards it shows
// each parent's monitoring link. docs/plans/demo-reset.md

import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const get = vi.fn()
const post = vi.fn()
vi.mock('../../context/AdminAuthContext', () => ({ adminApiClient: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a) } }))

import DemoSection from './DemoSection'

const families = [
  { child: 'Lily Carter', age: 10, parent: 'Rachel Carter', monitoring_link: 'https://app.test/monitor/aaa' },
  { child: 'Ethan Brooks', age: 13, parent: 'Michelle Brooks', monitoring_link: 'https://app.test/monitor/bbb' },
]

beforeEach(() => {
  get.mockReset()
  post.mockReset()
})

describe('DemoSection', () => {
  it('asks before resetting, then shows each parent’s monitoring link', async () => {
    get.mockResolvedValue({ data: { set_up: true, practice: 'Float Demo', last_reset_at: null } })
    post.mockResolvedValue({ data: { last_reset_at: '2026-12-09T15:14:00Z', families } })
    render(<DemoSection cardStyle={{}} />)

    expect(await screen.findByText('The demo practice is Float Demo.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Reset demo' }))
    expect(screen.getByText('Delete both demo families and build them again?')).toBeInTheDocument()
    expect(post).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Confirm reset' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Both demo families were built again')
    expect(post).toHaveBeenCalledWith('/admin/demo/reset')
    expect(screen.getByText('Lily Carter, 10')).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'Open' }).map(a => a.getAttribute('href')))
      .toEqual(families.map(f => f.monitoring_link))
  })

  it('cancel does not reset', async () => {
    get.mockResolvedValue({ data: { set_up: true, practice: 'Float Demo', last_reset_at: null } })
    render(<DemoSection cardStyle={{}} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Reset demo' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('button', { name: 'Reset demo' })).toBeInTheDocument()
    expect(post).not.toHaveBeenCalled()
  })

  it('with no demo practice, says so and offers no button', async () => {
    get.mockResolvedValue({ data: { set_up: false, message: 'No demo practice is set up. Set DEMO_PRACTICE_ID to its id.' } })
    render(<DemoSection cardStyle={{}} />)
    expect(await screen.findByText(/No demo practice is set up/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reset demo' })).not.toBeInTheDocument()
  })

  it('shows why a reset was refused', async () => {
    get.mockResolvedValue({ data: { set_up: true, practice: 'Float Demo', last_reset_at: null } })
    post.mockRejectedValue({ response: { data: { detail: 'Float Demo has patients the reset did not make (Real Child). Nothing was deleted.' } } })
    render(<DemoSection cardStyle={{}} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Reset demo' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm reset' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Nothing was deleted.')
  })
})
