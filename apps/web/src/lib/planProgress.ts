/**
 * The Progress tab's reading of the action plans: each exposure's days, and how each went.
 * docs/plans/progress-tab-action-plan.md
 */
import type { ActionPlan } from '../api/action_plans'
import type { PlannedExperiment } from '../api/treatment'

/** done ✓, hard ◐ (tried, too hard), missed ✗ (the day passed, nothing recorded), soon ○. */
export type Attempt = 'done' | 'hard' | 'missed' | 'soon'

export interface Column {
  day: string // yyyy-mm-dd, local
  attempt: Attempt
  exp: PlannedExperiment
}

export interface Counts { done: number; hard: number; missed: number; soon: number; of: number }

/** yyyy-mm-dd in the viewer's own time, which is how plan dates are kept. */
export function localDay(at: string | Date): string {
  const d = new Date(at)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

const PENDING = new Set(['planned', 'committed'])
/** The exposures on a rung the child has not started, newest first. */
export const pendingOn = (rungId: string, experiments: PlannedExperiment[]) =>
  experiments.filter(e => e.avoidance_behavior_id === rungId && PENDING.has(e.status))
    .sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))
/** Set up: answered up to the child's confidence, at any level (Peter, 2026-12-03). */
export const setUpOn = (rungId: string, experiments: PlannedExperiment[]) =>
  pendingOn(rungId, experiments).find(e => !!e.confidence_level) ?? null

/** The day an exposure belongs to: when it was done or found too hard, else when it is due. */
export function dayOf(e: PlannedExperiment): string | null {
  if (e.status === 'completed') return e.completed_date ? localDay(e.completed_date) : null
  if (e.status === 'too_hard') {
    const at = e.too_hard_at ?? e.scheduled_date
    return at ? localDay(at) : null
  }
  return e.scheduled_date ? localDay(e.scheduled_date) : null
}

export function attemptOf(e: PlannedExperiment, today: string): Attempt | null {
  if (e.status === 'completed') return 'done'
  if (e.status === 'too_hard') return 'hard'
  const day = dayOf(e)
  if (!day) return null // set up with no day and not done: no column
  return day < today ? 'missed' : 'soon'
}

/** Shared plans only, oldest first. */
export function sharedPlans(plans: ActionPlan[]): ActionPlan[] {
  return plans.filter(p => p.state !== 'draft').sort((a, b) => a.starts_on.localeCompare(b.starts_on))
}

/** The plan a day belongs to. On the day one ends and the next starts, the newer one. */
export function planForDay(day: string, plans: ActionPlan[]): ActionPlan | null {
  let found: ActionPlan | null = null
  for (const p of sharedPlans(plans)) if (day >= p.starts_on && day <= p.ends_on) found = p
  return found
}

/** A rung's exposures that fall in this plan, as columns in date order. */
export function columnsFor(rungId: string, plan: ActionPlan, plans: ActionPlan[], experiments: PlannedExperiment[], today: string): Column[] {
  const out: Column[] = []
  for (const e of experiments) {
    if (e.avoidance_behavior_id !== rungId) continue
    const day = dayOf(e)
    const attempt = attemptOf(e, today)
    if (!day || !attempt || planForDay(day, plans)?.id !== plan.id) continue
    out.push({ day, attempt, exp: e })
  }
  return out.sort((a, b) => a.day.localeCompare(b.day) || a.exp.created_at.localeCompare(b.exp.created_at))
}

/** Every day of a plan, its first to its last, as yyyy-mm-dd. `max` keeps a half-typed end date short. */
export function planDays(plan: { starts_on: string; ends_on: string }, max = Infinity): string[] {
  const out: string[] = []
  for (const d = new Date(`${plan.starts_on}T00:00:00`); localDay(d) <= plan.ends_on && out.length < max; d.setDate(d.getDate() + 1)) out.push(localDay(d))
  return out
}

/** How often the feared outcome happened, of the times it was answered. */
export function fearedOf(cols: Column[]): { happened: number; of: number } {
  const answered = cols.filter(c => c.attempt === 'done' && c.exp.feared_outcome_occurred != null)
  return { happened: answered.filter(c => c.exp.feared_outcome_occurred).length, of: answered.length }
}

export function countsOf(cols: Column[]): Counts {
  const n = (a: Attempt) => cols.filter(c => c.attempt === a).length
  const done = n('done'), hard = n('hard'), missed = n('missed')
  return { done, hard, missed, soon: n('soon'), of: done + hard + missed }
}

/** Every rung on any shared plan, in the order it first appeared, with its name. */
export function exposureRungs(plans: ActionPlan[]): { id: string; name: string }[] {
  const seen = new Map<string, string>()
  for (const p of sharedPlans(plans)) {
    for (const i of p.items) {
      if (i.kind === 'exposure' && i.avoidance_behavior_id && !seen.has(i.avoidance_behavior_id)) {
        seen.set(i.avoidance_behavior_id, i.rung_name || i.label)
      }
    }
  }
  return [...seen].map(([id, name]) => ({ id, name }))
}

/** The plan the Progress tab opens on: the one running now, else the next, else the latest. */
export function planToShow(plans: ActionPlan[]): ActionPlan | null {
  // Newest first: on the day one plan ends and the next starts, both read as current.
  const shared = sharedPlans(plans).reverse()
  return shared.find(p => p.state === 'current') ?? shared.find(p => p.state === 'upcoming') ?? shared[0] ?? null
}
