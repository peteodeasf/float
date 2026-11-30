/**
 * The ladder, flat — every rung on the plan in one list, easiest first.
 *
 * A rung is a sentence and a score; the situation is a quiet label you can change, not a folder
 * you open first. See docs/plans/flat-ladder-grouped-situations.md.
 *
 * Moved out of PatientPage.tsx unchanged.
 */
import { btn, chip } from '../../../components/ui/buttons'
import { Button } from '../../../components/ui/primitives'
import { Switch } from '../../../components/ui/Switch'
import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'

import {
  getPlanRungs, updatePlanRung, deletePlanRung,
  setLadderActive, getPatientExperiments, listPatientDownwardArrows,
  type AvoidanceBehavior,
  type TriggerSituation,
  type PlannedExperiment,
} from '../../../api/treatment'
import { clampDt, clampDtInput } from './shared'
import { SessionSetupSheet } from './SessionSetupSheet'
import { arrowDoneOn, bySituationFear } from '../ladderEditor'

/** Whether the situation shows under each rung. A display preference, so it lives in the browser
 *  rather than on the plan — it says how this clinician likes to read the list, not anything about
 *  the patient. Reads and writes are wrapped because storage throws outright in some browsers. */
const SHOW_SITUATIONS_KEY = 'float.ladder.showSituations'

function readShowSituations(): boolean {
  try {
    return window.localStorage.getItem(SHOW_SITUATIONS_KEY) !== '0'
  } catch {
    return true
  }
}

function writeShowSituations(on: boolean) {
  try {
    window.localStorage.setItem(SHOW_SITUATIONS_KEY, on ? '1' : '0')
  } catch {
    // A browser with storage blocked still gets the toggle for this visit.
  }
}

/** Which situations the list is narrowed to, by id. Empty means all of them. Like the switch above,
 *  it only changes what this clinician sees here, so it lives in the browser — but per patient,
 *  because the ids belong to one patient's plan. See docs/plans/ladder-situation-filter.md. */
const situationFilterKey = (patientId: string) => `float.ladder.situations.${patientId}`

function readSituationFilter(patientId: string): string[] {
  try {
    const v = JSON.parse(window.localStorage.getItem(situationFilterKey(patientId)) ?? '[]')
    return Array.isArray(v) ? v.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

function writeSituationFilter(patientId: string, ids: string[]) {
  try {
    // All leaves nothing behind, so the browser only keeps a patient's id while one is filtered.
    if (ids.length === 0) window.localStorage.removeItem(situationFilterKey(patientId))
    else window.localStorage.setItem(situationFilterKey(patientId), JSON.stringify(ids))
  } catch {
    // A browser with storage blocked still gets the filter for this visit.
  }
}

// Every rung on the plan in one list, easiest first. A rung is a sentence and a score; the
// situation is a quiet label you can change, not a folder you open first. See
// docs/plans/flat-ladder-grouped-situations.md.
export function FlatLadder({
  planId,
  patientId,
  triggers,
  ladderActive,
  recommendedRungId,
  onStartConversation,
  flag,
}: {
  planId: string
  patientId: string
  triggers: TriggerSituation[]
  ladderActive: boolean
  recommendedRungId: string | null
  /** Opens the setup and edit conversation. It hangs off this view rather than sitting beside it. */
  onStartConversation?: () => void
  /** One line above the ladder when something should come first. docs/plans/how-this-works-dynamic.md */
  flag?: ReactNode
}) {
  const qc = useQueryClient()
  const [showSituations, setShowSituations] = useState(readShowSituations)
  // Read once per patient: PatientPage keys this component by patient, so a new patient remounts it.
  const [savedFilter, setSavedFilter] = useState(() => readSituationFilter(patientId))

  const { data: rungs, isLoading } = useQuery({
    queryKey: ['plan-rungs', planId],
    queryFn: () => getPlanRungs(planId),
  })

  // Which rungs already have an exposure set up — by the clinician in a past session, or by the
  // child in their own app. A rung is "set up" when it has a planned/committed experiment that
  // hasn't been done yet. Keyed with the shared 'experiments' prefix, so the setup sheet's save
  // (which invalidates ['experiments']) refreshes this too.
  const { data: experiments } = useQuery({
    queryKey: ['experiments', patientId],
    queryFn: () => getPatientExperiments(patientId),
  })
  const pendingByBehavior = new Map<string, PlannedExperiment>()
  for (const e of experiments ?? []) {
    if (!e.avoidance_behavior_id) continue
    if (e.status !== 'planned' && e.status !== 'committed') continue
    const prev = pendingByBehavior.get(e.avoidance_behavior_id)
    if (!prev) { pendingByBehavior.set(e.avoidance_behavior_id, e); continue }
    // Keep the soonest scheduled; an undated one sorts last.
    const at = e.scheduled_date ? Date.parse(e.scheduled_date) : Infinity
    const pat = prev.scheduled_date ? Date.parse(prev.scheduled_date) : Infinity
    if (at < pat) pendingByBehavior.set(e.avoidance_behavior_id, e)
  }

  // Every arrow on this patient in one call, for the ✓ on each rung's Downward Arrow button. The
  // arrow page invalidates this key when it saves.
  const navigate = useNavigate()
  const { data: arrows } = useQuery({
    queryKey: ['patient-arrows', patientId],
    queryFn: () => listPatientDownwardArrows(patientId),
  })
  // Peter, 2026-11-02: the arrow opens from each rung here, not from the ladder editor, and all
  // rungs get one. The arrow page needs the situation, so a rung with none has no button.
  // docs/plans/downward-arrow-on-main-ladder.md
  const arrowFor = (r: AvoidanceBehavior) =>
    r.trigger_situation_id
      ? {
          done: arrowDoneOn(r.id, arrows ?? []),
          open: () => navigate(`/patients/${patientId}/arrow?situation=${r.trigger_situation_id}&rung=${r.id}`),
        }
      : null

  const refreshPlan = () => {
    qc.invalidateQueries({ queryKey: ['plan', patientId] })
    qc.invalidateQueries({ queryKey: ['patient', patientId] })
  }
  const activeMut = useMutation({
    mutationFn: (on: boolean) => setLadderActive(patientId, planId, on),
    onSuccess: refreshPlan,
  })

  // Easiest first. Unscored rungs sit at the end — they are not a zero, they are unanswered.
  const ordered = [...(rungs ?? [])].sort((a, b) => {
    const x = a.distress_thermometer_when_refraining
    const y = b.distress_thermometer_when_refraining
    if (x == null && y == null) return 0
    if (x == null) return 1
    if (y == null) return -1
    return Number(x) - Number(y)
  })

  // The situation chips: every situation with a rung on it, lowest Fear Level first like the
  // ladder editor. A selected situation stays even once its rungs are gone, so it can be
  // deselected. A remembered situation that no longer exists is ignored here and dropped from
  // storage on the next tap. Not pruned on load: the situations can arrive after the first render,
  // and an empty list then would wipe the saved selection.
  const live = new Set(triggers.map(t => t.id))
  const selected = savedFilter.filter(id => live.has(id))
  const isSelected = new Set(selected)
  const withRungs = new Set(ordered.map(r => r.trigger_situation_id))
  const situationChips = triggers
    .filter(t => !t.is_placeholder && (withRungs.has(t.id) || isSelected.has(t.id)))
    .sort(bySituationFear)
  const setFilter = (ids: string[]) => { setSavedFilter(ids); writeSituationFilter(patientId, ids) }
  const toggleSituation = (id: string) =>
    setFilter(isSelected.has(id) ? selected.filter(x => x !== id) : [...selected, id])
  // Only what is shown. "Visible to patient" and Build/Edit ladder still look at the whole ladder.
  const shown = selected.length === 0
    ? ordered
    : ordered.filter(r => r.trigger_situation_id != null && isSelected.has(r.trigger_situation_id))

  return (
    <div style={{ padding: '16px 20px 20px' }}>
      {flag}
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '10px', marginBottom: '12px' }}>
        <div>
          <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--float-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.07em' }}>Ladder</div>
          <div style={{ fontSize: '11px', color: 'var(--float-text-hint)', marginTop: '2px' }}>
            Start with the easiest
            {' · '}
            <button
              onClick={() => { const next = !showSituations; setShowSituations(next); writeShowSituations(next) }}
              title={showSituations ? 'Stop showing which situation each rung belongs to' : 'Show which situation each rung belongs to'}
              className="cursor-pointer bg-transparent border-none underline"
              style={{ fontSize: '11px', color: 'var(--float-text-hint)', padding: 0 }}
            >
              {showSituations ? 'Hide situations' : 'Show situations'}
            </button>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
          {/* One switch for the whole ladder — a state, not an action, so it's a switch and not a
              solid button that would compete with Build ladder. Peter, 2026-09-01: "the clinician
              can still activate or deactivate a ladder, but it's all or nothing." */}
          <span data-walkthrough="visible-to-patient" style={{ display: 'inline-flex' }}><Switch
            checked={ladderActive}
            onChange={next => activeMut.mutate(next)}
            label="Visible to patient"
            // Only turning it ON needs rungs. An empty ladder that is already on still has to be
            // switchable off, or a clinician who clears it is stuck.
            disabled={activeMut.isPending || (!ladderActive && ordered.length === 0)}
            title={!ladderActive && ordered.length === 0 ? 'Add a rung first' : undefined}
          /></span>
          {/* The conversation is how a ladder gets built with the child. It hangs off this view.
              Peter, 2026-10-16: once there is a rung on it, the same button says Edit ladder. */}
          {onStartConversation && (
            <Button kind="primary" size="sm" onClick={onStartConversation} data-walkthrough="edit-ladder">
              {ordered.length > 0 ? '▸ Edit ladder' : '▸ Build ladder'}
            </Button>
          )}
        </div>
      </div>

      {ordered.length > 0 && situationChips.length > 0 && (
        <div role="group" aria-label="Filter by situation" style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '12px' }}>
          <button onClick={() => setFilter([])} aria-pressed={selected.length === 0} style={chip(selected.length === 0)}>All</button>
          {situationChips.map(t => {
            const on = isSelected.has(t.id)
            return <button key={t.id} onClick={() => toggleSituation(t.id)} aria-pressed={on} style={chip(on)}>{t.name}</button>
          })}
        </div>
      )}

      {isLoading && <p style={{ fontSize: '12.5px', color: 'var(--float-text-hint)' }}>Loading…</p>}

      <div style={{ position: 'relative', paddingLeft: '22px' }}>
        {shown.length > 0 && (
          <div style={{ position: 'absolute', left: '6px', top: '12px', bottom: '12px', width: '3px', borderRadius: '2px', background: 'linear-gradient(#4bb98a, #f2a33f 55%, #ef6b53)' }} />
        )}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {/* Names the number column. Lined up with each row's score box: the row's padding plus
              border is 14px, and the two controls after the score are fixed at 64px and 16px. */}
          {shown.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: '10px', padding: '0 14px', marginBottom: '-2px' }}>
              <span style={{ flex: 1 }} />
              <span style={{ width: '46px', flexShrink: 0, textAlign: 'center', fontSize: '9.5px', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--float-text-secondary)', lineHeight: 1.15 }}>Fear Level</span>
              <span style={{ width: '64px', flexShrink: 0 }} />
              <span style={{ width: '16px', flexShrink: 0 }} />
            </div>
          )}
          {shown.map(r => (
            <LadderRow
              key={r.id}
              planId={planId}
              rung={r}
              triggers={triggers}
              isRecommended={recommendedRungId === r.id}
              showSituation={showSituations}
              experiment={pendingByBehavior.get(r.id) ?? null}
              arrow={arrowFor(r)}
            />
          ))}
          {!isLoading && ordered.length === 0 && (
            <div style={{ fontSize: '12.5px', color: 'var(--float-text-hint)', padding: '8px 2px' }}>
              Nothing on the ladder yet — use “Build ladder”.
            </div>
          )}
          {ordered.length > 0 && shown.length === 0 && (
            <div style={{ fontSize: '12.5px', color: 'var(--float-text-hint)', padding: '8px 2px' }}>
              No rungs in {selected.length === 1 ? 'this situation' : 'these situations'}.{' '}
              <button onClick={() => setFilter([])}
                className="cursor-pointer bg-transparent border-none underline"
                style={{ fontSize: '12.5px', color: 'var(--float-text-hint)', padding: 0 }}>
                Show all
              </button>
            </div>
          )}
        </div>
      </div>

    </div>
  )
}

/**
 * One rung on the ladder, editable in place.
 *
 * This is the only ladder now (Peter, 2026-09-01): the conversation is a setup flow that hangs off
 * it rather than a second view of the same thing, so everything you could do on the conversation's
 * own review ladder has to be doable here — including agreeing an exposure with the child in front
 * of you.
 */
/** A short "when" for a set-up exposure — the scheduled day and time of day, or that the child
 *  still picks the day at home. */
function setupWhen(e: PlannedExperiment): string {
  if (!e.scheduled_date) return 'day at home'
  const d = new Date(e.scheduled_date)
  const day = d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
  const h = d.getHours()
  const bucket = h < 12 ? 'Morning' : h < 17 ? 'Afternoon' : 'Evening'
  return `${day} · ${bucket}`
}

/** The look of a row's two buttons, Downward Arrow and Set it up. Peter, 2026-11-25: the next
 *  step on a row has a dark green outline (not filled, which would look like Edit ladder), a done
 *  step is pale green, and Set it up is grey until the arrow is done. */
type PillState = 'next' | 'done' | 'waiting'
function pill(state: PillState, width: string): React.CSSProperties {
  const look = {
    next: { color: '#135450', background: 'var(--float-surface)', border: '1.5px solid #135450' },
    done: { color: '#3f8a78', background: '#eef7f4', border: '1px solid #bcdfd4' },
    waiting: { color: '#94a3b8', background: '#f1f5f4', border: '1px solid #e2e8f0', cursor: 'not-allowed' },
  }[state]
  return {
    fontSize: '11px', fontWeight: 700, flexShrink: 0, whiteSpace: 'nowrap',
    width, textAlign: 'center',
    borderRadius: 'var(--float-radius-pill)', padding: '3px 0',
    ...look,
  }
}

function LadderRow({
  planId,
  rung,
  triggers,
  isRecommended,
  showSituation,
  experiment,
  arrow,
}: {
  planId: string
  rung: AvoidanceBehavior
  triggers: TriggerSituation[]
  isRecommended: boolean
  /** Off hides the second line. The "Do this next" badge still shows — that is not a label, it is
   *  what the patient has been told to do. */
  showSituation: boolean
  /** A pending exposure already set up on this rung (by the clinician or the child), or null. */
  experiment: PlannedExperiment | null
  /** The Downward Arrow button, or null on a rung the arrow does not open on. */
  arrow: { done: boolean; open: () => void } | null
}) {
  const qc = useQueryClient()
  const [editingName, setEditingName] = useState(false)
  const [draft, setDraft] = useState(rung.name)
  // Peter, 2026-09-10: one button, Set it up, that opens the setup questions full screen. The
  // child answers and the clinician types.
  // There is no date-only plan any more: picking the day is more often the child's job.
  const [settingUp, setSettingUp] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)
  // Whether an exposure is already set up on this rung — from real data, so it reflects past
  // sessions and anything the child set up in their own app, not just this browser session.
  const isSetUp = !!experiment
  // Peter, 2026-11-25: testers didn't see that the downward arrow comes first. Set it up stays grey
  // until the arrow on this rung is done. A rung with no arrow button, or one already set up, is
  // not held back.
  const waitingOnArrow = !!arrow && !arrow.done && !isSetUp

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['plan-rungs', planId] })
    qc.invalidateQueries({ queryKey: ['behaviors'] })
  }
  const saveMut = useMutation({
    mutationFn: (data: Parameters<typeof updatePlanRung>[2]) => updatePlanRung(planId, rung.id, data),
    onSuccess: () => { invalidate(); setEditingName(false) },
  })
  const delMut = useMutation({
    mutationFn: () => deletePlanRung(planId, rung.id),
    onSuccess: invalidate,
  })
  const sit = triggers.find(t => t.id === rung.trigger_situation_id)?.name ?? null

  const rename = () => {
    const name = draft.trim()
    if (!name || name === rung.name) { setEditingName(false); setDraft(rung.name); return }
    saveMut.mutate({ name })
  }

  return (
    <div className="group" style={{ background: 'var(--float-surface)', border: '1px solid var(--float-border)', borderRadius: 'var(--float-radius-card)', padding: '10px 13px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
      {editingName ? (
        <input
          value={draft}
          autoFocus
          onChange={e => setDraft(e.target.value)}
          onBlur={rename}
          onKeyDown={e => {
            if (e.key === 'Enter') rename()
            if (e.key === 'Escape') { setDraft(rung.name); setEditingName(false) }
          }}
          className="text-sm border border-slate-200 rounded"
          style={{ flex: 1, minWidth: 0, padding: '4px 6px', fontWeight: 600 }}
        />
      ) : (
        <button
          onClick={() => { setDraft(rung.name); setEditingName(true) }}
          title="Change the wording"
          // Wraps rather than truncating, so a long rung reads in full and the buttons stay put.
          className="text-sm text-slate-700 bg-transparent border-none"
          style={{ flex: '0 1 auto', minWidth: 0, overflowWrap: 'anywhere', fontWeight: 600, textAlign: 'left', padding: 0, cursor: 'text' }}
        >
          {rung.name}
        </button>
      )}

      {/* Carries the eye from the step to its score, so the two read as one thing however wide
          the row is — and the scores still line up in a column you can read down. */}
      {!editingName && <span aria-hidden="true" style={{ flex: 1, minWidth: 12, alignSelf: 'flex-end', marginBottom: 7, borderBottom: '1px dotted #dde8e6' }} />}

      {/* Left of the score, so the score keeps its column: everything to its right is fixed width.
          A rung without one just has a longer dotted line. */}
      {arrow && (
        <button
          onClick={arrow.open}
          data-walkthrough="downward-arrow"
          data-todo={!arrow.done}
          title={arrow.done ? 'Downward arrow done — open it' : 'Do the downward arrow on this rung, with them'}
          className="cursor-pointer"
          style={pill(arrow.done ? 'done' : 'next', '116px')}>
          {arrow.done ? 'Downward Arrow ✓' : 'Downward Arrow'}
        </button>
      )}

      <input
        type="number" min="1" max="10"
        value={rung.distress_thermometer_when_refraining ?? ''}
        onChange={e => { const v = clampDt(clampDtInput(e.target.value)); if (v) saveMut.mutate({ distress_thermometer_when_refraining: v }) }}
        title="Fear Level, 1–10"
        data-walkthrough="fear-level"
        data-todo={rung.distress_thermometer_when_refraining == null}
        className="text-sm border border-slate-200 rounded"
        style={{ width: '46px', padding: '4px 6px', textAlign: 'center', flexShrink: 0, fontWeight: 700 }} />

      {/* One button. Setting up the exposure and telling them to do it next are the same decision,
          made in the same place — and it is always on screen. It used to appear on hover, which
          hid the main thing you come to this row to do. */}
      <button
        onClick={() => setSettingUp(true)}
        disabled={waitingOnArrow}
        data-walkthrough="set-it-up"
        data-todo={!waitingOnArrow && !isSetUp}
        title={waitingOnArrow ? 'Do the downward arrow first'
          : isSetUp ? 'Already set up — view it, edit it, or set up another' : 'Set up an exposure on this one, with them'}
        className={waitingOnArrow ? undefined : 'cursor-pointer'}
        // Fixed width so every row's score sits in the same column, under the Fear Level heading.
        style={pill(waitingOnArrow ? 'waiting' : isSetUp ? 'done' : 'next', '64px')}>
        {isSetUp ? 'Set up ✓' : 'Set it up'}
      </button>

      {/* Asks first. A rung is a sentence somebody wrote with a child in the room, and the × sat
          one stray click away from taking it. */}
      {confirmRemove ? (
        <span style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0, whiteSpace: 'nowrap' }}>
          <span style={{ fontSize: '11px', color: 'var(--float-text-secondary)' }}>Remove?</span>
          <button onClick={() => delMut.mutate()} disabled={delMut.isPending} style={btn('danger', 'sm')}>Yes, remove</button>
          <button onClick={() => setConfirmRemove(false)}
            className="bg-transparent border-none cursor-pointer"
            style={{ fontSize: '11px', color: 'var(--float-text-hint)', padding: 0 }}>Cancel</button>
        </span>
      ) : (
        <button onClick={() => setConfirmRemove(true)} title="Remove rung"
          className="opacity-0 group-hover:opacity-100 transition-opacity text-slate-400 hover:text-red-500 bg-transparent border-none cursor-pointer"
          style={{ fontSize: '14px', padding: 0, width: '16px', textAlign: 'center', flexShrink: 0 }}>×</button>
      )}
      </div>

      {/* Underneath, not beside. On the main line the situation was the thing that got truncated,
          and it competed with the step's own wording for the width. Here it has the whole row and
          it reads as part of the step rather than another column. */}
      {((sit && showSituation) || isRecommended || isSetUp) && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', marginTop: '3px' }}>
          {isRecommended && (
            <span style={{ fontSize: '10px', fontWeight: 800, color: 'var(--float-primary-dark)', background: 'var(--float-primary-light)', border: '1px solid var(--float-primary)', borderRadius: 'var(--float-radius-pill)', padding: '1px 7px', flexShrink: 0 }}>
              Do this next
            </span>
          )}
          {isSetUp && experiment && (
            <span style={{ fontSize: '10px', fontWeight: 800, color: '#3f8a78', background: '#eef7f4', border: '1px solid #bcdfd4', borderRadius: 'var(--float-radius-pill)', padding: '1px 8px', flexShrink: 0, whiteSpace: 'nowrap' }}>
              {experiment.scheduled_date ? `Scheduled · ${setupWhen(experiment)}` : 'Set up · day at home'}
            </span>
          )}
          {sit && showSituation && <span style={{ fontSize: '11px', color: '#8fa5a1', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sit}</span>}
        </div>
      )}

      {settingUp && (
        <SessionSetupSheet
          rung={rung}
          situationName={sit}
          existing={experiment}
          onClose={() => setSettingUp(false)}
          onSaved={() => setSettingUp(false)}
        />
      )}
    </div>
  )
}
