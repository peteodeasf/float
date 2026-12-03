/**
 * Set up and schedule: every exposure on the action plan, one after another, then the days for all
 * of them at once. Full screen, so the child can see it. Opened from the one button below the
 * plan's exposures (Peter, 2026-12-03).
 *
 * The exposures not set up come first, then the ones already set up, then Schedule. Next saves the
 * exposure on screen. Low or Medium confidence shows a reminder and stops nothing.
 *
 * "Exposure 1 of 3" and the bar break sessionKit's "no progress counters" rule; Peter approved the
 * mockup with them in. The bar is the education quiz's (.edu-dots).
 * Mockup: https://claude.ai/artifact/BsREKKi4q3bpiQQxyRitNu  docs/plans/action-plan-scheduling.md
 */
import { useState, type CSSProperties } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { btn } from '../../../components/ui/buttons'
import {
  getPatientExperiments, getPlanRungs, getTreatmentPlan, scheduleExposures, setUpInSession,
  type AvoidanceBehavior, type ExposureScheduleItem, type PlannedExperiment,
} from '../../../api/treatment'
import { TIME_BUCKETS, type BucketKey } from '../../../lib/setupQuestions'
import { localDay, pendingOn, setUpOn } from '../../../lib/planProgress'
import { SetupQuestions, SetupScreen, useSetupForm } from './setupForm'

export type PlanExposure = { rungId: string; label: string }

const fromDay = (day: string) => new Date(`${day}T00:00:00`)

/** Every day of the plan, first to last. */
function planDays(startsOn: string, endsOn: string): string[] {
  const out: string[] = []
  for (let d = fromDay(startsOn); localDay(d) <= endsOn && out.length < 31; d.setDate(d.getDate() + 1)) out.push(localDay(d))
  return out
}

const segment = (color: string): CSSProperties => ({ width: 26, height: 6, borderRadius: 3, background: color })
const DONE = 'var(--float-success)', NOW = 'var(--float-primary)', LATER = 'var(--float-border)'

function Progress({ colors, label }: { colors: string[]; label: string }) {
  return <>
    <div aria-hidden="true" style={{ display: 'flex', gap: 6 }}>{colors.map((c, i) => <span key={i} style={segment(c)} />)}</div>
    <p style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--float-text-secondary)', margin: 0 }}>{label}</p>
  </>
}

export function SetupAndSchedule({ patientId, childName, exposures, startsOn, endsOn, onClose }: {
  patientId: string; childName: string; exposures: PlanExposure[]; startsOn: string; endsOn: string; onClose: () => void
}) {
  const { data: tp } = useQuery({ queryKey: ['plan', patientId], queryFn: () => getTreatmentPlan(patientId) })
  const { data: rungs } = useQuery({ queryKey: ['plan-rungs', tp?.id], queryFn: () => getPlanRungs(tp!.id), enabled: !!tp?.id })
  const { data: experiments } = useQuery({ queryKey: ['experiments', patientId], queryFn: () => getPatientExperiments(patientId) })

  if (!rungs || !experiments) return null
  return <Flow patientId={patientId} childName={childName} exposures={exposures} startsOn={startsOn} endsOn={endsOn}
    onClose={onClose} rungs={rungs} experiments={experiments} />
}

function Flow({ patientId, childName, exposures, startsOn, endsOn, onClose, rungs, experiments }: {
  patientId: string; childName: string; exposures: PlanExposure[]; startsOn: string; endsOn: string; onClose: () => void
  rungs: AvoidanceBehavior[]; experiments: PlannedExperiment[]
}) {
  // The order is fixed when the flow opens, so an exposure does not jump once it is set up.
  const [order] = useState(() => {
    const onLadder = exposures.filter(x => rungs.some(r => r.id === x.rungId))
    return [...onLadder.filter(x => !setUpOn(x.rungId, experiments)), ...onLadder.filter(x => setUpOn(x.rungId, experiments))]
  })
  const [at, setAt] = useState(0)
  const n = order.length
  const colors = (current: number) => [
    ...order.map((x, i) => (i === current ? NOW : setUpOn(x.rungId, experiments) ? DONE : LATER)),
    current === n ? NOW : LATER,
  ]

  if (at < n) {
    const x = order[at]
    const rung = rungs.find(r => r.id === x.rungId)!
    return (
      <SetupStep key={rung.id} rung={rung} existing={setUpOn(rung.id, experiments) ?? pendingOn(rung.id, experiments)[0] ?? null}
        patientId={patientId} first={at === 0} last={at === n - 1} progress={<Progress colors={colors(at)} label={`Exposure ${at + 1} of ${n}`} />}
        onExit={onClose} onBack={at > 0 ? () => setAt(at - 1) : null} onNext={() => setAt(at + 1)} />
    )
  }
  return (
    <ScheduleStep patientId={patientId} childName={childName} exposures={order} experiments={experiments}
      days={planDays(startsOn, endsOn)} progress={<Progress colors={colors(n)} label="Last step: schedule" />}
      onExit={onClose} onBack={n > 0 ? () => setAt(n - 1) : null} onSaved={onClose} />
  )
}

function SetupStep({ rung, existing, patientId, first, last, progress, onExit, onBack, onNext }: {
  rung: AvoidanceBehavior; existing: PlannedExperiment | null; patientId: string; first: boolean; last: boolean
  progress: React.ReactNode; onExit: () => void; onBack: (() => void) | null; onNext: () => void
}) {
  const qc = useQueryClient()
  const form = useSetupForm(rung, existing)
  const saveMut = useMutation({ mutationFn: () => setUpInSession(rung.id, form.body()) })
  // Next saves what is on screen; so does Back, when it is complete.
  const go = async (then: () => void, needComplete: boolean) => {
    if (form.dirty && form.complete) {
      await saveMut.mutateAsync()
      await qc.invalidateQueries({ queryKey: ['experiments', patientId] })
    } else if (needComplete && !form.complete) return
    then()
  }
  const canNext = form.complete && !saveMut.isPending
  return (
    <SetupScreen label={`Set up ${rung.name}`} onExit={onExit} exitLabel="← Back to the plan"
      bar={<>
        {progress}
        {saveMut.isError && <p role="alert" style={{ fontSize: 13.5, color: 'var(--float-danger)', margin: 0 }}>That didn't save. Try again.</p>}
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 10 }}>
          {onBack && <button onClick={() => go(onBack, false).catch(() => {})} disabled={saveMut.isPending} style={btn('quiet')}>Back</button>}
          <button onClick={() => go(onNext, true).catch(() => {})} disabled={!canNext} style={{ ...btn('primary'), opacity: canNext ? 1 : 0.45 }}>
            {saveMut.isPending ? 'Saving…' : last ? 'Next' : 'Next exposure'}
          </button>
        </div>
      </>}>
      <SetupQuestions rung={rung} form={form} first={first} />
    </SetupScreen>
  )
}

type Row = { days: string[]; bucket: BucketKey | null }

function ScheduleStep({ patientId, childName, exposures, experiments, days, progress, onExit, onBack, onSaved }: {
  patientId: string; childName: string; exposures: PlanExposure[]; experiments: PlannedExperiment[]; days: string[]
  progress: React.ReactNode; onExit: () => void; onBack: (() => void) | null; onSaved: () => void
}) {
  // Each exposure starts with the days it already has inside the plan, and their time of day.
  const [initial] = useState<Record<string, Row>>(() => Object.fromEntries(exposures.map(x => {
    const dated = pendingOn(x.rungId, experiments).filter(e => e.scheduled_date)
    return [x.rungId, {
      days: dated.map(e => localDay(e.scheduled_date!)).filter(d => days.includes(d)),
      bucket: (dated[0]?.scheduled_time_bucket as BucketKey | null | undefined) ?? null,
    }]
  })))
  const [rows, setRows] = useState(initial)
  const toggle = (rungId: string, day: string) => setRows(prev => {
    const r = prev[rungId]
    return { ...prev, [rungId]: { ...r, days: r.days.includes(day) ? r.days.filter(d => d !== day) : [...r.days, day] } }
  })
  const setBucket = (rungId: string, bucket: BucketKey | null) => setRows(prev => ({ ...prev, [rungId]: { ...prev[rungId], bucket } }))

  const changed = exposures.filter(x => {
    const a = initial[x.rungId], b = rows[x.rungId]
    return a.bucket !== b.bucket || [...a.days].sort().join() !== [...b.days].sort().join()
  })
  const saveMut = useMutation({
    mutationFn: () => scheduleExposures(patientId, changed.map((x): ExposureScheduleItem => {
      const r = rows[x.rungId]
      const hour = TIME_BUCKETS.find(b => b.key === r.bucket)?.hour ?? 12
      return {
        avoidance_behavior_id: x.rungId,
        scheduled_dates: [...r.days].sort().map(d => { const at = fromDay(d); at.setHours(hour, 0, 0, 0); return at.toISOString() }),
        scheduled_time_bucket: r.bucket,
      }
    }), fromDay(days[0]).toISOString(), (() => { const end = fromDay(days[days.length - 1]); end.setDate(end.getDate() + 1); return end.toISOString() })()),
    onSuccess: () => onSaved(),
  })

  const total = exposures.reduce((s, x) => s + rows[x.rungId].days.length, 0)
  const distinct = new Set(exposures.flatMap(x => rows[x.rungId].days)).size
  const short = (d: string) => fromDay(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  const today = localDay(new Date())
  const head: CSSProperties = { textAlign: 'center', fontSize: 11, fontWeight: 600, color: 'var(--float-text-secondary)', paddingBottom: 6, lineHeight: 1.35 }
  const line = '1px solid var(--float-border)'

  return (
    <SetupScreen label="Schedule the exposures" onExit={onExit} exitLabel="← Back to the plan"
      bar={<>
        {progress}
        {saveMut.isError && <p role="alert" style={{ fontSize: 13.5, color: 'var(--float-danger)', margin: 0 }}>That didn't save. Try again.</p>}
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 10 }}>
          {onBack && <button onClick={onBack} disabled={saveMut.isPending} style={btn('quiet')}>Back</button>}
          <button onClick={() => (changed.length ? saveMut.mutate() : onSaved())} disabled={saveMut.isPending} style={btn('primary')}>
            {saveMut.isPending ? 'Saving…' : 'Save'}
          </button>
        </div>
      </>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 20 }}>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: 'var(--float-primary-dark)', lineHeight: 1.3 }}>When will you do them?</h1>
        <p style={{ fontSize: 13.5, color: 'var(--float-text-secondary)', margin: 0 }}>Tick a day for each one. The plan runs {short(days[0])} to {short(days[days.length - 1])}.</p>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <div role="table" aria-label="Days for each exposure"
          style={{ display: 'grid', gridTemplateColumns: `minmax(160px, 220px) repeat(${days.length}, minmax(34px, 1fr)) 112px`, columnGap: 4, alignItems: 'stretch', minWidth: 160 + days.length * 38 + 116 }}>
          <span />
          {days.map(d => (
            <span key={d} style={head}>{d === today ? 'Today' : fromDay(d).toLocaleDateString('en-US', { weekday: 'short' })}<br />{fromDay(d).getDate()}</span>
          ))}
          <span style={{ ...head, textAlign: 'left' }}>Time of day</span>
          {exposures.map((x, i) => {
            const r = rows[x.rungId]
            const edge: CSSProperties = { borderTop: line, ...(i === exposures.length - 1 ? { borderBottom: line } : {}) }
            return [
              <span key={`${x.rungId}-n`} style={{ ...edge, fontSize: 13.5, fontWeight: 600, color: 'var(--float-text)', padding: '10px 8px 10px 0' }}>{x.label}</span>,
              ...days.map(d => (
                <label key={`${x.rungId}-${d}`} style={{ ...edge, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
                  <input type="checkbox" checked={r.days.includes(d)} onChange={() => toggle(x.rungId, d)}
                    disabled={d < today && !r.days.includes(d)}
                    aria-label={`${x.label}, ${fromDay(d).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}`}
                    style={{ width: 18, height: 18, margin: 0, accentColor: 'var(--float-primary)', cursor: 'pointer' }} />
                </label>
              )),
              <span key={`${x.rungId}-t`} style={{ ...edge, display: 'flex', alignItems: 'center' }}>
                <select aria-label={`Time of day for ${x.label}`} value={r.bucket ?? ''} onChange={e => setBucket(x.rungId, (e.target.value || null) as BucketKey | null)}
                  style={{ fontFamily: 'inherit', fontSize: 13, height: 32, border: '1px solid var(--float-border-strong)', borderRadius: 'var(--float-radius-control)', padding: '0 6px', background: 'var(--float-surface)' }}>
                  <option value="">Any time</option>
                  {TIME_BUCKETS.map(b => <option key={b.key} value={b.key}>{b.label}</option>)}
                </select>
              </span>,
            ]
          })}
        </div>
      </div>
      <p style={{ fontSize: 13.5, color: 'var(--float-text)', margin: '18px 0 0' }}>
        {total === 0 ? 'No days are ticked yet.'
          : `${childName} has ${total} ${total === 1 ? 'exposure' : 'exposures'} to do, on ${distinct} ${distinct === 1 ? 'day' : 'different days'}.`}
      </p>
    </SetupScreen>
  )
}
