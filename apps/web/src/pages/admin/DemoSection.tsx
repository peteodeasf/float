import { useEffect, useState } from 'react'
import { adminApiClient } from '../../context/AdminAuthContext'
import { Banner, Button, Select } from '../../components/ui/primitives'
import { tdStyle as td, thStyle as th } from './tableStyles'

/**
 * Reset demo: delete the demo practice's two families and build them again, then show each
 * parent's monitoring link. Only the practice chosen here as the demo practice.
 * docs/plans/demo-reset.md
 */
type DemoState = { set_up: false; message: string } | { set_up: true; practice: string; practice_id: string; last_reset_at: string | null }
type Practice = { id: string; name: string }
type Family = { child: string; age: number; parent: string; monitoring_link: string }

const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })
const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })

export default function DemoSection({ cardStyle }: { cardStyle: React.CSSProperties }) {
  const [demo, setDemo] = useState<DemoState | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [families, setFamilies] = useState<Family[] | null>(null)
  const [doneAt, setDoneAt] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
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
      setFamilies(data.families)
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
      setFamilies(null)
    } catch (err: any) {
      setError(err?.response?.data?.detail ?? 'Could not choose that practice.')
    }
  }

  const copy = async (link: string) => {
    try { await navigator.clipboard.writeText(link); setCopied(link) } catch { setError('Could not copy the link.') }
  }

  if (!demo) return null
  const lastReset = demo.set_up && demo.last_reset_at
    ? ` It was last reset on ${day(demo.last_reset_at)} at ${clock(demo.last_reset_at)}.`
    : ''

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

      {!families && !practices && (
        <p style={{ fontSize: '13px', color: 'var(--float-text)', margin: '12px 0 0' }}>
          {demo.set_up ? `The demo practice is ${demo.practice}.${lastReset}` : demo.message}
        </p>
      )}
      {error && <Banner tone="danger" role="alert" style={{ marginTop: '16px' }}>{error}</Banner>}

      {families && doneAt && (
        <>
          <Banner tone="success" role="status" style={{ marginTop: '16px', fontWeight: 600 }}>
            Both demo families were built again at {clock(doneAt)}.
          </Banner>
          <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: '16px' }}>
            <thead>
              <tr>
                <th style={th}>Child</th>
                <th style={th}>Parent</th>
                <th style={th}>Parent's monitoring link</th>
              </tr>
            </thead>
            <tbody>
              {families.map(f => (
                <tr key={f.monitoring_link}>
                  <td style={td}>{f.child}, {f.age}</td>
                  <td style={td}>{f.parent}</td>
                  <td style={td}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                      <a href={f.monitoring_link} target="_blank" rel="noreferrer" style={{ color: 'var(--float-primary)', fontWeight: 600 }}>Open</a>
                      <Button kind="secondary" size="sm" onClick={() => copy(f.monitoring_link)}>
                        {copied === f.monitoring_link ? 'Copied' : 'Copy link'}
                      </Button>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  )
}
