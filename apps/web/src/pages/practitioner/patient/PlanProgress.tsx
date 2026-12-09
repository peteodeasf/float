/**
 * The Progress tab's action plan view (design A, agreed with Peter 2026-12-08). One plan at a time.
 * The exposures come first, one row each, with a column for every day of the plan: on a done day,
 * Belief in Prediction before and after as two small bars, and small marks for the rest. Below them,
 * the rest of the plan: the child's tools, the parent's items and the rewards.
 * Mockup: https://claude.ai/artifact/K6xXcKznHZiMkZZzqpfNaY#artboard-Simple
 * docs/plans/progress-tab-action-plan.md
 */
import { useState, type CSSProperties, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getActionPlans, type ActionPlanItem } from '../../../api/action_plans'
import type { PlannedExperiment } from '../../../api/treatment'
import { btn, panelLabel } from '../../../components/ui/buttons'
import { participantColors } from '../../../components/ui/participantColors'
import { answerInfo } from '../../../lib/accommodationAnswers'
import {
  columnsFor, countsOf, exposureRungs, fearedOf, localDay, planDays, planToShow, sharedPlans,
  type Attempt, type Column,
} from '../../../lib/planProgress'
import { card, cardHeader, pill, range } from './actionPlanCardStyle'

const MARK: Record<Attempt, { sign: string; color: string; label: string }> = {
  done: { sign: '✓', color: 'var(--float-success)', label: 'done' },
  hard: { sign: '◐', color: 'var(--float-accent-purple-text)', label: 'too hard' },
  missed: { sign: '✗', color: 'var(--float-warning)', label: 'not done' },
  soon: { sign: '○', color: 'var(--float-text-hint)', label: 'coming up' },
}
const BEFORE = 'var(--float-primary-mid)'
const AFTER = 'var(--float-primary)'
const HAPPENED = 'var(--float-warning)'
const PX_PER_POINT = 0.35 // a 100% belief is a 35px bar

const muted = 'var(--float-text-secondary)'
const line = '1px solid var(--float-border)'
const faint = '1px solid var(--float-surface-sunken)'
const head: CSSProperties = { fontSize: 11, fontWeight: 700, color: muted, textAlign: 'center', padding: '8px 2px 6px', borderBottom: line, whiteSpace: 'nowrap', background: 'var(--float-surface)' }
const cellBase: CSSProperties = { padding: '6px 2px', borderBottom: faint, verticalAlign: 'bottom', textAlign: 'center' }
const markText: CSSProperties = { display: 'block', height: 14, lineHeight: '14px', fontSize: 11, fontWeight: 700 }
const total: CSSProperties = { fontSize: 15, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: 'var(--float-text-strong)' }
const of: CSSProperties = { fontSize: 12, fontWeight: 500, color: muted }

const weekday = (day: string) => new Date(`${day}T00:00:00`).toLocaleDateString('en-US', { weekday: 'short' })
const dayHead = (day: string) => `${weekday(day)} ${Number(day.slice(8))}`
const shortDay = (iso: string) => dayHead(localDay(iso))
const pct = (v: number | null | undefined) => (v == null ? null : Math.round(Number(v)))

export function PlanProgress({ patientId, childName, experiments }: {
  patientId: string; childName: string; experiments: PlannedExperiment[]
}) {
  const { data: plans } = useQuery({ queryKey: ['action-plans', patientId], queryFn: () => getActionPlans(patientId) })
  const [picked, setPicked] = useState<string | null>(null)
  const today = localDay(new Date())

  if (!plans) return null
  const shared = sharedPlans(plans)
  if (shared.length === 0) {
    return <div style={{ ...card, padding: 20, fontSize: 13, color: 'var(--float-text-hint)' }}>No action plan has been shared yet. Progress shows here once one is.</div>
  }
  const showing = shared.find(p => p.id === picked) ?? planToShow(plans)!
  const at = shared.indexOf(showing)
  const days = planDays(showing)
  const rows = exposureRungs([showing]).map(r => ({ ...r, cols: columnsFor(r.id, showing, plans, experiments, today) }))
  const all = rows.flatMap(r => r.cols)
  const c = countsOf(all)
  const feared = fearedOf(all)
  const items = (match: (i: ActionPlanItem) => boolean) => showing.items.filter(match)

  const stat = (n: ReactNode, label: string, color: string) => (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, padding: '10px 20px', whiteSpace: 'nowrap' }}>
      <b style={{ fontSize: 18, fontWeight: 700, color, fontVariantNumeric: 'tabular-nums' }}>{n}</b>
      <span style={{ fontSize: 12, color: muted }}>{label}</span>
    </div>
  )

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ ...card, overflow: 'hidden' }}>
        <div style={cardHeader}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span className="text-sm font-semibold text-slate-700">Action plan</span>
            <span style={{ fontSize: 12, color: 'var(--float-border-strong)' }}>&middot;</span>
            <span style={{ fontSize: 13, color: muted }}>{range(showing)}</span>
            <span style={pill(showing.state === 'closed' ? 'none' : 'ready')}>{showing.state === 'closed' ? 'Closed' : showing.state === 'upcoming' ? 'Starts soon' : 'Current'}</span>
          </div>
          <div data-walkthrough="progress-plan-nav" style={{ display: 'flex', gap: 8 }}>
            {([[-1, '‹ Earlier'], [1, 'Later ›']] as const).map(([step, label]) => {
              const to = shared[at + step]
              return <button key={label} disabled={!to} onClick={() => setPicked(to.id)} style={btn('secondary', 'sm')}>{label}</button>
            })}
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', borderBottom: line }}>
          {stat(`${c.done} of ${c.of}`, 'exposures done', 'var(--float-primary)')}
          {stat(c.hard, 'tried, too hard', MARK.hard.color)}
          {stat(c.missed, 'not done', MARK.missed.color)}
          {stat(c.soon, 'coming up', muted)}
          {feared.of > 0 && stat(`${feared.happened} of ${feared.of}`, 'feared outcome happened', HAPPENED)}
        </div>

        {rows.length === 0
          ? <p style={{ margin: 0, padding: '14px 20px', fontSize: 13, color: 'var(--float-text-hint)' }}>No exposures on this plan.</p>
          : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={{ ...head, textAlign: 'left', paddingLeft: 20, minWidth: 220 }}>Exposure</th>
                    {days.map(d => <th key={d} style={{ ...head, width: 54, minWidth: 46 }}>{dayHead(d)}</th>)}
                    <th style={{ ...head, width: 56 }}>Done</th>
                    <th style={{ ...head, width: 130, paddingRight: 20, whiteSpace: 'normal' }}>Feared outcome happened</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(r => <ExposureRow key={r.id} name={r.name} cols={r.cols} days={days} />)}
                </tbody>
              </table>
            </div>
          )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center', fontSize: 12, color: muted, padding: '8px 20px', borderTop: line, background: 'var(--float-surface-muted)' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <span style={{ width: 10, height: 10, borderRadius: 2, background: BEFORE }} /><span style={{ width: 10, height: 10, borderRadius: 2, background: AFTER }} />
            Belief in Prediction, before and after
          </span>
          <span><b style={{ color: HAPPENED }}>Happened</b> feared outcome happened</span>
          <span style={{ marginLeft: 'auto', display: 'flex', gap: 12 }}>
            {(Object.keys(MARK) as Attempt[]).map(a => <span key={a}><b style={{ color: MARK[a].color }}>{MARK[a].sign}</b> {MARK[a].label}</span>)}
          </span>
        </div>
      </div>

      <div style={{ ...card, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
        <ItemList title={`${childName} · tools and strategies`} color={participantColors('child').text}
          items={items(i => i.kind === 'tool' && !i.parent_only)} render={i => tick(i)} first />
        <ItemList title="Parent" color={participantColors('parent').text}
          items={items(i => i.kind === 'accommodation' || i.kind === 'parent_instruction' || (i.kind === 'tool' && !!i.parent_only))} render={parentState} />
        <ItemList title="Rewards" color="var(--float-primary)" items={items(i => i.kind === 'reward')} render={i => tick(i, 'Given')} />
      </div>

    </div>
  )
}

/** One exposure: its name (and any too-hard reasons), a cell per day of the plan, then its totals. */
function ExposureRow({ name, cols, days }: { name: string; cols: Column[]; days: string[] }) {
  const c = countsOf(cols)
  const feared = fearedOf(cols)
  const reasons = cols.filter(x => x.attempt === 'hard' && x.exp.too_hard_reason)
  return (
    <tr>
      <td style={{ ...cellBase, textAlign: 'left', paddingLeft: 20, verticalAlign: 'middle' }}>
        <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--float-text-strong)', lineHeight: 1.3 }}>{name}</div>
        {reasons.map(x => (
          <div key={x.exp.id} style={{ fontSize: 12, color: MARK.hard.color, marginTop: 2 }}>{dayHead(x.day)}, too hard: "{x.exp.too_hard_reason}"</div>
        ))}
      </td>
      {days.map(d => (
        <td key={d} style={cellBase}>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 6 }}>
            {cols.filter(x => x.day === d).map(x => <DayMark key={x.exp.id} col={x} />)}
          </div>
        </td>
      ))}
      <td style={cellBase}>{c.of > 0 && <span style={total}>{c.done}<span style={of}>/{c.of}</span></span>}</td>
      <td style={{ ...cellBase, paddingRight: 20 }}>
        {feared.of > 0 && <span style={{ ...total, color: feared.happened ? HAPPENED : 'var(--float-success)' }}>{feared.happened}<span style={of}>/{feared.of}</span></span>}
      </td>
    </tr>
  )
}

/** One time on one day: Belief bars when done, then a small mark. */
function DayMark({ col }: { col: Column }) {
  const before = pct(col.exp.bip_before), after = pct(col.exp.bip_after)
  const happened = col.attempt === 'done' && col.exp.feared_outcome_occurred
  const label = col.attempt === 'done'
    ? `Done${before != null ? `, belief ${before}%` : ''}${after != null ? ` to ${after}%` : ''}${happened ? ', feared outcome happened' : ''}`
    : MARK[col.attempt].label
  return (
    <div aria-label={label} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
      {col.attempt === 'done' && (before != null || after != null) && (
        <div style={{ height: 42, display: 'flex', alignItems: 'flex-end', gap: 3 }} aria-hidden="true">
          {before != null && <Bar value={before} color={BEFORE} />}
          {after != null && <Bar value={after} color={AFTER} />}
        </div>
      )}
      <span style={{ ...markText, color: happened ? HAPPENED : MARK[col.attempt].color }} aria-hidden="true">{happened ? 'Happened' : MARK[col.attempt].sign}</span>
    </div>
  )
}

function Bar({ value, color }: { value: number; color: string }) {
  return (
    <div style={{ width: 12, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, fontSize: 10, fontWeight: 700, color: 'var(--float-text)', fontVariantNumeric: 'tabular-nums' }}>
      {value}
      <i style={{ display: 'block', width: 12, height: Math.max(2, Math.round(value * PX_PER_POINT)), background: color, borderRadius: '2px 2px 0 0' }} />
    </div>
  )
}

type State = { sign: string; color: string; text: ReactNode }
const notYet = (text: string): State => ({ sign: '○', color: 'var(--float-text-hint)', text })

function tick(i: ActionPlanItem, doneWord?: string): State {
  return i.done
    ? { sign: '✓', color: 'var(--float-success)', text: `${doneWord ? `${doneWord} ` : ''}${i.done_at ? shortDay(i.done_at) : ''}`.trim() }
    : notYet(doneWord ? 'Not given' : 'Not yet')
}

/** An accommodation: each answer and who gave it. Anything else: its tick. */
function parentState(i: ActionPlanItem): State {
  if (i.kind === 'accommodation') {
    const answers = (i.answers ?? []).map(a => ({ who: a.by === 'parent' ? a.email ?? 'Parent' : 'Clinician', info: answerInfo(a.answer) }))
    if (answers.length === 0) return notYet('No answer yet')
    return {
      sign: '~', color: answers[0].info?.color ?? muted,
      text: answers.map((a, n) => <div key={n}>{a.who} <b style={{ color: a.info?.color }}>{a.info?.label}</b></div>),
    }
  }
  // Parents cannot tick a how-to-help line yet; a tick here is the clinician's.
  if (i.kind === 'parent_instruction' && !i.done) return notYet('No tick')
  return tick(i)
}

function ItemList({ title, color, items, render, first }: {
  title: string; color: string; items: ActionPlanItem[]; render: (i: ActionPlanItem) => State; first?: boolean
}) {
  return (
    <div style={{ padding: '12px 20px', borderLeft: first ? undefined : '1px solid var(--float-surface-sunken)' }}>
      <div style={{ ...panelLabel, color, marginBottom: 2 }}>{title}</div>
      {items.length === 0 && <p style={{ margin: '5px 0', fontSize: 12.5, color: 'var(--float-text-hint)' }}>None on this plan.</p>}
      {items.map((i, n) => {
        const s = render(i)
        return (
          <div key={i.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 0', fontSize: 13.5, borderBottom: n < items.length - 1 ? faint : undefined }}>
            <b style={{ width: 14, textAlign: 'center', fontSize: 12, flex: 'none', color: s.color }}>{s.sign}</b>
            <span style={{ flex: 1, color: 'var(--float-text)' }}>{i.label}</span>
            <span style={{ fontSize: 12, color: muted, textAlign: 'right' }}>{s.text}</span>
          </div>
        )
      })}
    </div>
  )
}
