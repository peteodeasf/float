/**
 * The set-up questions, asked in session: the child answers out loud and the clinician types.
 * One form for both places it is asked: Set it up on the ladder (SessionSetupSheet) and Set up and
 * schedule on the action plan (SetupAndSchedule). The day is not asked here; it is picked on the
 * action plan (Peter, 2026-12-03).
 *
 * The look is the one Peter chose on 2026-12-03 ("2b"): the exposure's name once, as the heading;
 * the questions with one even gap and no lines between them; the buttons in a bar fixed to the
 * bottom of the screen. Mockup: https://claude.ai/artifact/BsREKKi4q3bpiQQxyRitNu
 * docs/plans/action-plan-scheduling.md
 */
import { useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useQuery } from '@tanstack/react-query'
import { chip } from '../../../components/ui/buttons'
import {
  getBehaviors, getSituationDownwardArrow, getStepArrows,
  type AvoidanceBehavior, type PlannedExperiment, type SessionSetupData,
} from '../../../api/treatment'
import { FearScale, clampDt, dtOf } from '../sessionKit'
import { CONFIDENCE, QUESTION, type ConfidenceKey } from '../../../lib/setupQuestions'
import { encodeSafetyBehaviors, readSafetyAnswer } from '../../../lib/temptingBehaviors'
import { useSafetyPicker } from '../../../lib/useSafetyPicker'
import { SAFETY_QUESTION_TYPES } from './shared'

const question: CSSProperties = { fontSize: 16, fontWeight: 800, color: 'var(--float-primary-dark)', marginBottom: 10, display: 'block' }
const textBox: CSSProperties = { width: '100%', boxSizing: 'border-box', fontSize: 15, padding: '10px 12px', borderRadius: 'var(--float-radius-control)', border: '1px solid var(--float-border-strong)', resize: 'vertical', fontFamily: 'inherit' }
const choice = (on: boolean): CSSProperties => chip(on, 'md')

/** The answers to one exposure's set-up, started from what is already known about the rung. */
export function useSetupForm(rung: AvoidanceBehavior, existing: PlannedExperiment | null | undefined) {
  // The fear starts as the one from this rung's downward arrow (or, for a sub-situation, its
  // combination's), then the situation's.
  const { data: arrow } = useQuery({
    queryKey: ['situation-da', rung.trigger_situation_id],
    queryFn: () => getSituationDownwardArrow(rung.trigger_situation_id!),
    enabled: !!rung.trigger_situation_id,
  })
  const { data: stepArrows } = useQuery({
    queryKey: ['step-arrows', rung.trigger_situation_id],
    queryFn: () => getStepArrows(rung.trigger_situation_id!),
    enabled: !!rung.trigger_situation_id,
  })
  const arrowOn = (rungId: string | null | undefined) => (stepArrows ?? []).find(a =>
    !!rungId && a.rung_id === rungId
    && a.facilitated_by !== 'parent' && !!(a.feared_outcome ?? '').trim(),
  )?.feared_outcome
  const stepFear = arrowOn(rung.id) ?? arrowOn(rung.parent_behavior_id)
  const [typedFear, setTypedFear] = useState<string | null>(null)
  const fear = typedFear ?? (existing?.prediction || null) ?? stepFear ?? arrow?.feared_outcome ?? ''

  // The safety and avoidance behaviors and rituals on this situation, to pick from.
  const { data: situationBehaviors } = useQuery({
    queryKey: ['behaviors', rung.trigger_situation_id],
    queryFn: () => getBehaviors(rung.trigger_situation_id!),
    enabled: !!rung.trigger_situation_id,
  })
  const planSafety = [...new Set((situationBehaviors ?? [])
    .filter(b => SAFETY_QUESTION_TYPES.has(b.behavior_type))
    .map(b => b.name.trim())
    .filter(Boolean))]
  const [know, setKnow] = useState(existing?.how_will_i_know ?? '')
  const safety = useSafetyPicker(planSafety, readSafetyAnswer(existing?.tempting_behaviors) ?? [])

  const stepDt = dtOf(rung.distress_thermometer_when_refraining)
  const [bip, setBip] = useState(existing?.bip_before != null ? Math.round(existing.bip_before) : 50)
  const [level, setLevel] = useState(
    existing?.distress_thermometer_expected != null
      ? clampDt(existing.distress_thermometer_expected)!
      : stepDt != null ? clampDt(stepDt) : 5,
  )
  const [confidence, setConfidence] = useState<ConfidenceKey | null>((existing?.confidence_level as ConfidenceKey) ?? null)
  const [touched, setTouched] = useState(false)
  const touch = <T,>(set: (v: T) => void) => (v: T) => { setTouched(true); set(v) }

  const complete = !!fear.trim() && !!confidence
  const body = (): SessionSetupData => ({
    prediction: fear.trim(),
    how_will_i_know: know.trim(),
    bip_before: bip,
    distress_thermometer_expected: level,
    tempting_behaviors: encodeSafetyBehaviors(safety.answer),
    confidence_level: confidence!,
  })
  return {
    fear, setFear: touch(setTypedFear), know, setKnow: touch(setKnow), safety, bip, setBip: touch(setBip),
    level, setLevel: touch(setLevel), confidence, setConfidence: touch(setConfidence),
    complete, body, markTouched: () => setTouched(true),
    /** Something was changed here, or it was never saved. */
    dirty: touched || !existing?.confidence_level,
  }
}

export type SetupForm = ReturnType<typeof useSetupForm>

/** The reminder under the confidence question. A reminder only: nothing is stopped (Peter,
 *  2026-12-03). The warning box is the one on the ladder's experiment form (BehaviorPanel.tsx). */
export function ConfidenceReminder({ confidence }: { confidence: ConfidenceKey | null }) {
  if (confidence !== 'low' && confidence !== 'medium') return null
  return (
    <div role="status" style={{ marginTop: 12, background: 'var(--float-warning-bg)', border: '1px solid var(--float-warning-border)', borderRadius: 'var(--float-radius-card)', padding: '10px 12px' }}>
      <p style={{ fontSize: 13, color: 'var(--float-warning)', margin: 0, lineHeight: 1.45 }}>
        Confidence is {confidence === 'low' ? 'Low' : 'Medium'}. We recommend that it is High. Think about adjusting the exposure to make it more doable.
      </p>
    </div>
  )
}

/** The questions, in the order the child app asks them, less the day. */
export function SetupQuestions({ rung, form, first }: { rung: AvoidanceBehavior; form: SetupForm; first: boolean }) {
  const { safety } = form
  const addOwn = () => { form.markTouched(); safety.addOwn() }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 32 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: 'var(--float-primary-dark)', lineHeight: 1.3 }}>{rung.name}</h1>
        {first && <p style={{ fontSize: 13.5, color: 'var(--float-text-secondary)', margin: 0 }}>Ask them each question and type what they say.</p>}
      </div>

      <div>
        <label htmlFor="setup-fear" style={question}>{QUESTION.fear}</label>
        <textarea id="setup-fear" rows={2} value={form.fear} onChange={e => form.setFear(e.target.value)} placeholder="In their words" style={textBox} />
      </div>

      <div>
        <label htmlFor="setup-know" style={question}>{QUESTION.know}</label>
        <textarea id="setup-know" rows={2} value={form.know} onChange={e => form.setKnow(e.target.value)} placeholder="In their words" style={textBox} />
      </div>

      <div>
        <label htmlFor="setup-believe" style={question}>{QUESTION.believe}</label>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <input id="setup-believe" type="range" min={0} max={100} value={form.bip}
            onChange={e => form.setBip(Number(e.target.value))} style={{ flex: 1, accentColor: 'var(--float-primary)' }} />
          <span style={{ fontSize: 22, fontWeight: 800, color: 'var(--float-primary)', width: 60, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{form.bip}%</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: 'var(--float-text-secondary)', marginTop: 4, paddingRight: 76 }}>
          <span>Not at all</span><span>Completely</span>
        </div>
      </div>

      <div>
        <span style={question}>{QUESTION.level}</span>
        <FearScale value={form.level} onPick={form.setLevel} label="Fear Level" />
      </div>

      <div>
        <span style={question}>{QUESTION.safety}</span>
        {safety.options.length > 0 && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            {safety.options.map(name => (
              <button key={name} aria-pressed={safety.picked.includes(name)} onClick={() => { form.markTouched(); safety.toggle(name) }} style={choice(safety.picked.includes(name))}>
                {name}
              </button>
            ))}
          </div>
        )}
        <div style={{ display: 'flex', gap: 8 }}>
          <input value={safety.own} onChange={e => { form.markTouched(); safety.setOwn(e.target.value) }}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addOwn() } }}
            placeholder="Another, in their words" aria-label="Add another"
            style={{ flex: 1, fontSize: 14, padding: '8px 10px', borderRadius: 'var(--float-radius-control)', border: '1px solid var(--float-border-strong)' }} />
          <button onClick={addOwn} disabled={!safety.own.trim()} style={choice(false)}>Add</button>
        </div>
      </div>

      <div>
        <span style={question}>{QUESTION.confident}</span>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {CONFIDENCE.map(c => (
            <button key={c.key} aria-pressed={form.confidence === c.key} onClick={() => form.setConfidence(c.key)} style={choice(form.confidence === c.key)}>
              {c.label}
            </button>
          ))}
        </div>
        <ConfidenceReminder confidence={form.confidence} />
      </div>
    </div>
  )
}

/** Full screen, so the child can see it: a way out at the top, the page scrolling in the middle,
 *  and the buttons in a bar fixed to the bottom. */
export function SetupScreen({ label, onExit, exitLabel, bar, children }: {
  label: string; onExit: () => void; exitLabel: string; bar: ReactNode; children: ReactNode
}) {
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={label}
      style={{ position: 'fixed', inset: 0, zIndex: 1000, display: 'flex', flexDirection: 'column', background: 'var(--float-bg)' }}>
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
        <div style={{ maxWidth: 760, margin: '0 auto', padding: '20px 20px 24px' }}>
          <button onClick={onExit}
            style={{ fontSize: 13, fontWeight: 700, color: 'var(--float-text-secondary)', background: 'var(--float-surface)', border: '1px solid var(--float-border)', borderRadius: 'var(--float-radius-pill)', padding: '7px 14px', cursor: 'pointer', marginBottom: 16 }}>
            {exitLabel}
          </button>
          <div style={{ background: 'var(--float-surface)', border: '1px solid var(--float-border)', borderRadius: 'var(--float-radius-card)', padding: 24 }}>
            {children}
          </div>
        </div>
      </div>
      <div style={{ background: 'var(--float-surface)', borderTop: '1px solid var(--float-border)' }}>
        <div style={{ maxWidth: 760, margin: '0 auto', padding: '12px 20px', display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          {bar}
        </div>
      </div>
    </div>,
    document.body,
  )
}
