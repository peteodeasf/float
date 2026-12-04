/**
 * Shared bits of the clinician patient page.
 *
 * Extracted from PatientPage.tsx, which had grown to 3,931 lines — long enough that two people
 * (or two agents) editing it collide on nearly every change. Behaviour is unchanged; this is a
 * move, not a rewrite.
 */
import { useEffect, useState } from 'react'

// Sub-behaviours ("+ step" under a ladder rung) are hidden pending a decision on sub-SITUATIONS,
// which is what Dr. Walker's method actually calls for — a sub-situation is a smaller trigger
// situation with its own distress rating, not a smaller behaviour. Existing sub-behaviour rows
// still render; only creating new ones is switched off. Flip to true to restore.
export const SUB_BEHAVIOR_ADD_ENABLED = false

// A ladder rung is a sentence and a number. `behavior_type` is a free string column, so a rung
// that describes a VERSION OF THE SITUATION rather than a thing the child does needs no migration.
// See docs/plans/ladder-rung-shape.md.
export const BEHAVIOR_TYPE_SCENARIO = 'scenario'
// The situation without one safety behaviour. Also a rung. docs/plans/ladder-combinations.md
export const BEHAVIOR_TYPE_COMBINATION = 'combination'
export const BEHAVIOR_TYPE_SAFETY = 'safety'
export const BEHAVIOR_TYPE_AVOIDANCE = 'avoidance'
export const BEHAVIOR_TYPE_RITUAL = 'ritual'
// What the exposure setup question "Which of these safety or avoidance behaviors or rituals might
// come up?" offers. Same as SAFETY_QUESTION_TYPES in backend/app/core/behavior_types.py, old spellings
// included; the child's app gets the backend's list.
export const SAFETY_QUESTION_TYPES: ReadonlySet<string> = new Set([
  BEHAVIOR_TYPE_SAFETY, BEHAVIOR_TYPE_AVOIDANCE, BEHAVIOR_TYPE_RITUAL, 'safety_behavior', 'safety_seeking',
])

// One reading width for the ladder and the editor that builds it. Without it they stretch to the
// browser, and on a wide screen a step's name sits at one end of the row with its thermometer
// score at the other — the two things that belong together, as far apart as the screen allows.
// Left-aligned, not centred (Peter, 2026-09-05).
// Widened 860 -> 1060 (Peter, 2026-09-20): the data tabs have room to use it. If the ladder rows
// on the Plan tab start to spread (name vs thermometer at opposite ends), cap FlatLadder itself
// rather than shrinking the whole page again.
export const LADDER_MAX_WIDTH = 1060


// Not a behaviour at all — a symptom, a thought, a distress response. Nine such rows arrived in
// this table from monitoring extraction ("Complained of stomach pain") and were showing as rungs.
// The backend now keeps them off the ladder; this is here so the chip can label one if it is ever
// reached another way. See backend/app/core/behavior_types.py.
export const BEHAVIOR_TYPE_OBSERVATION = 'observation'

// point so an out-of-range value (e.g. a typed "16", or an AI-extracted number)
// can never be stored. clampDt normalizes a value for sending to the API; DT_MIN/
// DT_MAX back the number inputs' live clamping.
export const DT_MIN = 1
export const DT_MAX = 10
export function clampDt(v: number | string | null | undefined): number | undefined {
  if (v === null || v === undefined || v === '') return undefined
  const n = Number(v)
  if (Number.isNaN(n)) return undefined
  return Math.min(DT_MAX, Math.max(DT_MIN, n))
}
// Live-clamp for a number <input>'s onChange: cap the upper bound as the clinician
// types (the reported bug), but leave partial/empty input alone so typing stays smooth.
export function clampDtInput(raw: string): string {
  if (raw === '') return ''
  const n = Number(raw)
  if (Number.isNaN(n)) return raw
  if (n > DT_MAX) return String(DT_MAX)
  return raw
}


export function DTBadge({ value, max, label }: { value: number | null | undefined; max?: number | null; label?: string }) {
  if (value == null) return null
  const v = Number(value)
  const hasRange = max != null && Number(max) > v
  const hi = hasRange ? Number(max) : v
  const color = hi >= 7 ? 'bg-red-100 text-red-700' : hi >= 4 ? 'bg-amber-100 text-amber-700' : 'bg-green-100 text-green-700'
  return <span className={`text-xs px-2 py-0.5 rounded-full font-bold whitespace-nowrap ${color}`}>{label ? `${label} ` : ''}{hasRange ? `${v}–${hi}` : v}</span>
}

// Shared teal section header for the Step-2 Preliminary Report

// Next school day (Mon-Fri) after today
export function getNextSchoolDayISO(): string {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1)
  return d.toISOString().split('T')[0]
}

export const CONFIDENCE_OPTIONS: { key: string; label: string; emoji: string }[] = [
  { key: 'low', label: 'Low', emoji: '\u{1F630}' },
  { key: 'medium', label: 'Medium', emoji: '\u{1F610}' },
  { key: 'high', label: 'High', emoji: '\u{1F4AA}' },
]

/**
 * The Fear Level score box — a number you type right beside the thing it belongs to (no separate
 * scale screen). Shared by the exposure ladder builder, the flat ladder and the parent
 * accommodation plan so the one control can't drift between them.
 */
export function ScoreBox({ value, onSet }: { value: number | null; onSet: (n: number) => void }) {
  const [draft, setDraft] = useState(value == null ? '' : String(value))
  // Follow the stored value when it changes underneath (another row saved, a refetch landed).
  useEffect(() => { setDraft(value == null ? '' : String(value)) }, [value])

  const commit = (raw: string) => {
    setDraft(raw)
    if (raw === '') return
    const parsed = Number(raw)
    if (Number.isNaN(parsed)) return
    // Fear Level is a whole 1–10; a typed decimal rounds (the ladder's score box always did).
    const n = clampDt(Math.round(parsed))
    if (n != null && n !== value) onSet(n)
  }

  return (
    <input
      type="number" min={DT_MIN} max={DT_MAX} value={draft}
      onChange={e => commit(clampDtInput(e.target.value))}
      placeholder="–" title="Fear Level, 1–10"
      style={{ width: 46, flexShrink: 0, textAlign: 'center', fontSize: 13, fontWeight: 700, color: 'var(--float-text)', padding: '5px 4px', border: '1px solid var(--float-border)', borderRadius: 'var(--float-radius-control)', background: 'var(--float-surface)' }}
    />
  )
}
