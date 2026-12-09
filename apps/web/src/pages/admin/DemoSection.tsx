import { useEffect, useState } from 'react'
import { adminApiClient } from '../../context/AdminAuthContext'
import { Banner, Button, Select } from '../../components/ui/primitives'

/**
 * Reset demo: delete the demo practice's two families and build them again. Only the practice
 * chosen here as the demo practice. The families' links are on their patient pages, not here.
 * docs/plans/demo-reset.md
 */
type DemoState = { set_up: false; message: string } | { set_up: true; practice: string; practice_id: string; last_reset_at: string | null }
type Practice = { id: string; name: string }

const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })
const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })

export default function DemoSection({ cardStyle }: { cardStyle: React.CSSProperties }) {
  const [demo, setDemo] = useState<DemoState | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [doneAt, setDoneAt] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [practices, setPractices] = useState<Practice[] | null>(null)
  const [picked, setPicked] = useState('')

  const load = async () => setDemo((await adminApiClient.get('/admin/demo')).data)
  useEffect(() => { load().catch(() => setError('Could not load the demo practice.')) }, [])

  const reset = async () => {
    setConfirming(false)
    setResetting(true)
    setError(null)
    try {
      const { data } = await adminApiClient.post('/admin/demo/reset')
      setDoneAt(data.last_reset_at)
      await load()
    } catch (err: any) {
      setError(err?.response?.data?.detail ?? 'The reset failed. Nothing was changed.')
    } finally {
      setResetting(false)
    }
  }

  const startPicking = async () => {
    setError(null)
    setDoneAt(null)
    try {
      const list: Practice[] = (await adminApiClient.get('/admin/organizations')).data
      setPractices(list)
      setPicked(demo?.set_up ? demo.practice_id : '')
    } catch {
      setError('Could not load the practices.')
    }
  }

  const choose = async () => {
    setError(null)
    try {
      setDemo((await adminApiClient.put('/admin/demo/practice', { organization_id: picked })).data)
      setPractices(null)
      setDoneAt(null)
    } catch (err: any) {
      setError(err?.response?.data?.detail ?? 'Could not choose that practice.')
    }
  }

  if (!demo) return null

  return (
    <section style={{ ...cardStyle, marginBottom: '32px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap' }}>
        <h2 style={{ fontSize: '16px', fontWeight: 600, margin: 0, color: 'var(--float-text-strong)' }}>Demo</h2>
        {practices ? null : !demo.set_up ? (
          <Button kind="primary" size="sm" onClick={startPicking}>Choose the demo practice</Button>
        ) : confirming ? (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '12px', color: 'var(--float-text-secondary)' }}>Delete both demo families and build them again?</span>
            <Button kind="danger" size="sm" onClick={reset}>Confirm reset</Button>
            <Button kind="quiet" size="sm" onClick={() => setConfirming(false)}>Cancel</Button>
          </span>
        ) : (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
            <Button kind="quiet" size="sm" disabled={resetting} onClick={startPicking}>Change practice</Button>
            <Button kind="primary" size="sm" disabled={resetting} onClick={() => setConfirming(true)}>
              {resetting ? 'Resetting…' : 'Reset demo'}
            </Button>
          </span>
        )}
      </div>

      <p style={{ fontSize: '13px', color: 'var(--float-text)', margin: '12px 0 0' }}>
        {demo.set_up ? (
          <>
            The demo practice is <strong>{demo.practice}</strong>.
            {demo.last_reset_at && ` It was last reset on ${day(demo.last_reset_at)} at ${clock(demo.last_reset_at)}.`}
          </>
        ) : demo.message}
      </p>

      {practices && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginTop: '12px' }}>
          <label htmlFor="demo-practice" style={{ fontSize: '13px', color: 'var(--float-text)' }}>Demo practice</label>
          <Select id="demo-practice" size="sm" value={picked} onChange={e => setPicked(e.target.value)}>
            <option value="" disabled>Choose a practice</option>
            {practices.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
          <Button kind="primary" size="sm" disabled={!picked} onClick={choose}>Use this practice</Button>
          <Button kind="quiet" size="sm" onClick={() => setPractices(null)}>Cancel</Button>
        </div>
      )}

      {error && <Banner tone="danger" role="alert" style={{ marginTop: '16px' }}>{error}</Banner>}
      {doneAt && (
        <Banner tone="success" role="status" style={{ marginTop: '16px', fontWeight: 600 }}>
          Both demo families were built again at {clock(doneAt)}.
        </Banner>
      )}
    </section>
  )
}
