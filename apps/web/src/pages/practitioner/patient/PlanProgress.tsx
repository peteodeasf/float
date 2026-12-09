/**
 * The Progress tab's action plan view. One plan at a time. The exposures come first, one row each,
 * with a column for every day of the plan. Each scheduled day is one round icon: done, too hard, not
 * done or coming up; a day with nothing scheduled is blank. Clicking a day shows that day's scores
 * under the row. Below: the parent's items and the rewards.
 * Simplified with Peter, 2026-12-09, after Dr. Walker found the earlier version overwhelming.
 * Mockup: https://claude.ai/artifact/H3G324nWke4nf4MS4X1u6Q
 * docs/plans/progress-tab-action-plan.md
 */
import { useState, type CSSProperties, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getActionPlans, type ActionPlanItem } from '../../../api/action_plans'
import type { PlannedExperiment } from '../../../api/treatment'
import { btn, panelLabel } from '../../../components/ui/buttons'
import { participantColors } from '../../../components/ui/participantColors'
import { FearBadge } from '../../../components/practitioner/MonitoringLog'
import {
  columnsFor, countsOf, exposureRungs, fearedOf, localDay, planDays, planToShow, sharedPlans,
  type Attempt, type Column,
} from '../../../lib/planProgress'
import { card, cardHeader, pill, range } from './actionPlanCardStyle'

const LABEL: Record<Attempt, string> = { done: 'Done', hard: 'Too hard', missed: 'Not done', soon: 'Coming up' }

const muted = 'var(--float-text-secondary)'
const line = '1px solid var(--float-border)'
const faint = '1px solid var(--float-surface-sunken)'
const head: CSSProperties = { fontSize: 11, fontWeight: 700, color: muted, textAlign: 'center', padding: '8px 2px 6px', borderBottom: line, background: 'var(--float-surface)', lineHeight: 1.3 }
const cellBase: CSSProperties = { padding: '10px 2px', borderBottom: faint, verticalAlign: 'middle', textAlign: 'center' }

const date = (day: string) => new Date(`${day}T00:00:00`)
const longDay = (day: string) => date(day).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
const shortDay = (iso: string) => {
  const d = localDay(iso)
  return `${date(d).toLocaleDateString('en-US', { weekday: 'short' })} ${Number(d.slice(8))}`
}
const pct = (v: number | null | undefined) => (v == null ? null : Math.round(Number(v)))

/** The round icon for one time on one day. The same shape for every state. */
export function AttemptIcon({ attempt, size = 18 }: { attempt: Attempt; size?: number }) {
  const ring = (color: string, fill: string): CSSProperties => ({
    width: size, height: size, borderRadius: '50%', boxSizing: 'border-box', border: `2px solid ${color}`, background: fill, display: 'inline-block',
  })
  if (attempt === 'done') {
    return (
      <span aria-hidden="true" style={{ width: size, height: size, borderRadius: '50%', background: 'var(--float-primary)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
        <svg width={size * 0.56} height={size * 0.56} viewBox="0 0 10 10"><path d="M2 5.2l2 2 4-4.4" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </span>
    )
  }
  if (attempt === 'hard') return <span aria-hidden="true" style={ring('var(--float-accent-purple)', 'linear-gradient(90deg, var(--float-accent-purple) 50%, #fff 50%)')} />
  if (attempt === 'missed') return <span aria-hidden="true" style={ring('var(--float-warning)', '#fff')} />
  return <span aria-hidden="true" style={ring('var(--float-border-strong)', '#fff')} />
}

export function PlanProgress({ patientId, experiments }: {
  patientId: string; experiments: PlannedExperiment[]
}) {
  const { data: plans } = useQuery({ queryKey: ['action-plans', patientId], queryFn: () => getActionPlans(patientId) })
  const [picked, setPicked] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null) // the experiment whose day is showing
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
  const tools = items(i => i.kind === 'tool' && !i.parent_only)

  // Each total centered in its own half; the number in color, the words grey (Peter, 2026-12-09).
  const stat = (n: ReactNode, label: string, color: string) => (
    <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'center', gap: 8, padding: '14px 20px' }}>
      <b style={{ fontSize: 22, fontWeight: 700, color, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{n}</b>
      <span style={{ fontSize: 13, color: muted }}>{label}</span>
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
              return <button key={label} disabled={!to} onClick={() => { setPicked(to.id); setOpen(null) }} style={btn('secondary', 'sm')}>{label}</button>
            })}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', borderBottom: line }}>
          {stat(`${c.done} of ${c.of}`, 'exposures done', 'var(--float-primary)')}
          {feared.of > 0 && stat(`${feared.happened} of ${feared.of}`, 'times the feared outcome happened', 'var(--float-warning)')}
        </div>

        {rows.length === 0
          ? <p style={{ margin: 0, padding: '14px 20px', fontSize: 13, color: 'var(--float-text-hint)' }}>No exposures on this plan.</p>
          : (
            <>
              <div style={{ overflowX: 'auto', padding: '4px 20px 8px' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    {/* The how-to over the exposure names; the legend over the day columns (Peter, 2026-12-09). */}
                    <tr>
                      <td style={{ padding: '10px 12px 10px 0', fontSize: 12, fontStyle: 'italic', color: 'var(--float-primary)' }}>Click any day to see the detail.</td>
                      <td colSpan={days.length} style={{ padding: '10px 0' }}>
                        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', gap: '8px 20px', fontSize: 12, color: 'var(--float-text)' }}>
                          {(Object.keys(LABEL) as Attempt[]).map(a => (
                            <span key={a} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><AttemptIcon attempt={a} size={16} />{LABEL[a]}</span>
                          ))}
                          <span>Blank: nothing scheduled</span>
                        </div>
                      </td>
                    </tr>
                    <tr>
                      <th style={{ ...head, textAlign: 'left', minWidth: 200 }}>Exposure</th>
                      {days.map(d => (
                        <th key={d} style={{ ...head, minWidth: 36 }}>
                          {date(d).toLocaleDateString('en-US', { weekday: 'short' })}<br />{Number(d.slice(8))}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(r => (
                      <ExposureRow key={r.id} name={r.name} cols={r.cols} days={days} open={open}
                        onPick={id => setOpen(open === id ? null : id)} />
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
      </div>

      <div style={{ ...card, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
        {tools.length > 0 && (
          <ItemList title="Tools and strategies" color={participantColors('child').text} items={tools} render={i => tick(i)} />
        )}
        <ItemList title="Parent work" color={participantColors('parent').text}
          items={items(i => i.kind === 'accommodation' || i.kind === 'parent_instruction' || (i.kind === 'tool' && !!i.parent_only))} render={parentState} />
        <ItemList title="Rewards" color="var(--float-primary)" items={items(i => i.kind === 'reward')} render={i => tick(i, 'Given')} />
      </div>
    </div>
  )
}

/** One exposure: its name, an icon per scheduled time on each day, and the picked day's scores. */
function ExposureRow({ name, cols, days, open, onPick }: {
  name: string; cols: Column[]; days: string[]; open: string | null; onPick: (expId: string) => void
}) {
  const picked = cols.find(x => x.exp.id === open)
  return (
    <>
      <tr>
        <td style={{ ...cellBase, textAlign: 'left', fontSize: 13.5, fontWeight: 600, color: 'var(--float-text-strong)', lineHeight: 1.3, paddingRight: 12 }}>{name}</td>
        {days.map(d => (
          <td key={d} style={cellBase}>
            <div style={{ display: 'flex', justifyContent: 'center', gap: 2 }}>
              {cols.filter(x => x.day === d).map(x => (
                <button key={x.exp.id} type="button" onClick={() => onPick(x.exp.id)} aria-pressed={open === x.exp.id}
                  aria-label={`${longDay(x.day)}: ${LABEL[x.attempt].toLowerCase()}`}
                  style={{ border: 0, padding: 0, width: 28, height: 28, borderRadius: '50%', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: open === x.exp.id ? 'var(--float-border)' : 'transparent' }}>
                  <AttemptIcon attempt={x.attempt} />
                </button>
              ))}
            </div>
          </td>
        ))}
      </tr>
      {picked && (
        <tr>
          <td colSpan={days.length + 1} style={{ padding: '0 0 12px' }}>
            <DayDetail col={picked} />
          </td>
        </tr>
      )}
    </>
  )
}

/** One day's scores, or why there are none. */
function DayDetail({ col }: { col: Column }) {
  const e = col.exp
  const before = pct(e.bip_before), after = pct(e.bip_after)
  const expected = e.distress_thermometer_expected, felt = e.distress_thermometer_actual
  return (
    <div role="region" aria-label={`${longDay(col.day)} details`} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 20px', background: 'var(--float-surface-muted)', border: line, borderRadius: 8, padding: '10px 14px', fontSize: 13, color: 'var(--float-text)' }}>
      <b style={{ color: 'var(--float-text-strong)' }}>{longDay(col.day)}</b>
      {col.attempt === 'done' && (
        <>
          {(expected != null || felt != null) && (
            <span>Fear Level: {expected != null && <>expected {Number(expected)}, </>}felt {felt != null && <span style={{ marginLeft: 4, verticalAlign: 'middle' }}><FearBadge value={Number(felt)} /></span>}</span>
          )}
          {(before != null || after != null) && (
            <span>Belief in the prediction: {before != null ? `${before}% before` : ''}{before != null && after != null ? ', ' : ''}{after != null ? `${after}% after` : ''}</span>
          )}
          {e.feared_outcome_occurred != null && <span>Feared outcome happened: <b>{e.feared_outcome_occurred ? 'Yes' : 'No'}</b></span>}
          {e.what_learned && <span style={{ flexBasis: '100%' }}>What I learned: <i>“{e.what_learned}”</i></span>}
        </>
      )}
      {col.attempt === 'hard' && <span><b style={{ color: 'var(--float-accent-purple-text)' }}>Too hard.</b>{e.too_hard_reason ? ` “${e.too_hard_reason}”` : ''}</span>}
      {col.attempt === 'missed' && <span style={{ color: 'var(--float-warning)' }}>Scheduled, not done.</span>}
      {col.attempt === 'soon' && <span style={{ color: muted }}>Scheduled.</span>}
    </div>
  )
}

type State = { text: ReactNode; color?: string }

function tick(i: ActionPlanItem, doneWord?: string): State {
  return i.done
    ? { text: `${doneWord ?? 'Done'}${i.done_at ? ` ${shortDay(i.done_at)}` : ''}`, color: 'var(--float-success)' }
    : { text: doneWord ? 'Not given' : 'Not yet' }
}

const HELD: Record<string, { words: string; color: string }> = {
  every_time: { words: 'every time', color: 'var(--float-success)' },
  mostly: { words: 'most of the time', color: 'var(--float-warning)' },
}

/** An accommodation: who answered and how often they held the line. Anything else: its tick. */
function parentState(i: ActionPlanItem): State {
  if (i.kind === 'accommodation') {
    const answers = i.answers ?? []
    if (answers.length === 0) return { text: 'No answer yet' }
    return {
      text: answers.map((a, n) => {
        const who = a.by === 'parent' ? (a.name?.trim().split(/\s+/)[0] || 'The parent') : 'The clinician recorded:'
        const held = HELD[a.answer]
        return (
          <div key={n}>
            {held
              ? <>{who} held the line <b style={{ color: held.color }}>{held.words}</b></>
              : <>{who.replace(/:$/, '')}: <b>not yet</b></>}
          </div>
        )
      }),
    }
  }
  // Parents cannot tick a how-to-help line yet; a tick here is the clinician's.
  if (i.kind === 'parent_instruction' && !i.done) return { text: 'No tick' }
  return tick(i)
}

function ItemList({ title, color, items, render }: {
  title: string; color: string; items: ActionPlanItem[]; render: (i: ActionPlanItem) => State
}) {
  return (
    <div style={{ padding: '14px 20px', borderLeft: '1px solid var(--float-surface-sunken)', marginLeft: -1 }}>
      <div style={{ ...panelLabel, color, marginBottom: 4 }}>{title}</div>
      {items.length === 0 && <p style={{ margin: '5px 0', fontSize: 12.5, color: 'var(--float-text-hint)' }}>None on this plan.</p>}
      {items.map((i, n) => {
        const s = render(i)
        return (
          <div key={i.id} style={{ padding: '6px 0', borderBottom: n < items.length - 1 ? faint : undefined }}>
            <div style={{ fontSize: 13.5, color: 'var(--float-text)' }}>{i.label}</div>
            <div style={{ fontSize: 12.5, color: s.color ?? muted, marginTop: 2 }}>{s.text}</div>
          </div>
        )
      })}
    </div>
  )
}
