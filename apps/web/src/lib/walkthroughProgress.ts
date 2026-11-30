/**
 * Where this patient is with each "How this works" walkthrough: what has to come first, which steps
 * are done, what is missing. It only flags. Blocks live on the screens themselves (Peter,
 * 2026-11-30). docs/plans/how-this-works-dynamic.md
 *
 * Pure functions of what the patient page already loaded. A fact that has not loaded, or failed to,
 * is undefined, and then nothing is said that depends on it.
 */
import type { Accommodation } from '../api/accommodations'
import type { ActionPlan, ActionPlanItem } from '../api/action_plans'
import type { MonitoringFormData } from '../api/monitoring'
import type { ChildParent } from '../api/patients'
import type { SessionNote } from '../api/session_notes'
import type { AvoidanceBehavior, DownwardArrow, PlannedExperiment, TriggerSituation } from '../api/treatment'
import { arrowDoneOn } from '../pages/practitioner/ladderEditor'
import { canBuildSummary, isApproved, MIN_RUNGS, OBSERVATIONS_NEEDED } from './clinicianGuide'
import { columnsFor, countsOf, exposureRungs, localDay, planToShow, sharedPlans } from './planProgress'
import { WALKTHROUGHS, type WalkthroughId } from './walkthroughs'

export interface Facts {
  childName: string
  /** null: no form made. */
  form?: Pick<MonitoringFormData, 'entries_count' | 'recipients'> | null
  hasCaseSummary?: boolean
  notes?: Pick<SessionNote, 'is_draft' | 'content'>[]
  situations?: Pick<TriggerSituation, 'id'>[]
  rungs?: AvoidanceBehavior[]
  arrows?: DownwardArrow[]
  experiments?: PlannedExperiment[]
  ladderVisible?: boolean
  accommodations?: Accommodation[]
  plans?: ActionPlan[]
  access?: { invitedAt: string | null; consentAt: string | null }
  parents?: ChildParent[]
  /** The patient's saved guide ticks, which also hold what was marked not needed. */
  ticks?: Record<string, boolean>
}

export type Place = 'monitoring' | 'ladder' | 'action-plan' | 'access'
interface Check { title: string; detail: string; done: boolean }
export interface StepState {
  done?: boolean
  /** Started: shown as not done, but a later step that is untouched comes first as Next. */
  partial?: boolean
  status?: string
}
type Steps = { [id: string]: StepState | undefined }
export interface Flag { text: string; go: Place; skipKey: string }
export interface Progress {
  before: Check[]
  /** By the step's id in the walkthrough. A step Float cannot see has no entry. */
  steps: Steps
  /** A step's id. */
  next: string | null
  /** Where to do what is missing under "Before you start". */
  go?: Place
  /** Set when "Not needed for this patient" applies; `skipped` when it has been used. */
  skipKey?: string
  skipped: boolean
  /** The one line on the screen itself. */
  flag: Flag | null
}

export const PLACE_LABEL: Record<Place, string> = {
  monitoring: 'Go to Monitoring', ladder: 'Go to Ladder',
  'action-plan': 'Go to Action plan', access: 'Open Access',
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** The first step Float can see that nobody has touched, else the first one only partly done. */
function nextStep(id: WalkthroughId, steps: Steps): string | null {
  const open = WALKTHROUGHS[id].steps.flatMap(s => (s.id && steps[s.id]?.done === false ? [s.id] : []))
  return open.find(i => !steps[i]?.partial) ?? open[0] ?? null
}

function progress(id: WalkthroughId, f: Facts, p: {
  before?: Check[]; steps?: Steps; go?: Place
  /** Later work exists, so what should have come first no longer matters. */
  past?: boolean
  flag?: { text: string; skip: string }
}): Progress {
  const before = p.before ?? []
  const steps = p.steps ?? {}
  const missing = before.some(b => !b.done) && !p.past
  const skipKey = missing && p.flag ? `skip:${p.flag.skip}` : undefined
  const skipped = !!skipKey && !!f.ticks?.[skipKey]
  return {
    before, steps,
    next: missing && !skipped ? null : nextStep(id, steps),
    go: missing && !skipped ? p.go : undefined,
    skipKey, skipped,
    flag: p.flag && p.go && skipKey && !skipped ? { text: p.flag.text, go: p.go, skipKey } : null,
  }
}

const isBlank = (i: ActionPlanItem) =>
  (i.kind === 'parent_instruction' || i.kind === 'reward' || (i.kind === 'tool' && !i.tool_id)) && !(i.text ?? '').trim()

const isPending = (e: PlannedExperiment) => e.status === 'planned' || e.status === 'committed'

/** null while anything this walkthrough depends on has not loaded. */
export function progressFor(id: WalkthroughId, f: Facts): Progress | null {
  if (!f.ticks) return null
  const first = f.childName.split(' ')[0]
  const name = first || 'the child'

  switch (id) {
    case 'monitoring': {
      if (f.form === undefined) return null
      const n = f.form?.entries_count ?? 0
      const parents = f.form?.recipients ?? []
      const opened = parents.filter(r => r.opened_at).length
      return progress(id, f, {
        steps: {
          create: { done: !!f.form },
          ...(f.form ? {
            share: { done: opened > 0 || n > 0 },
            ...(parents.length ? { opened: { done: opened === parents.length || n >= OBSERVATIONS_NEEDED, partial: opened > 0 || n > 0, status: `${opened} of ${parents.length} opened` } } : {}),
            observations: { done: n >= OBSERVATIONS_NEEDED, status: n ? `${n} so far` : 'None yet' },
          } : {}),
        },
      })
    }

    case 'sessions': {
      if (!f.notes) return null
      const drafts = f.notes.filter(n => n.is_draft).length
      return progress(id, f, { steps: drafts ? { approve: { done: false, status: `${count(drafts, 'draft note')} not approved` } } : {} })
    }

    case 'ladder': {
      if (f.form === undefined || !f.rungs || !f.experiments || f.ladderVisible === undefined) return null
      const n = f.form?.entries_count ?? 0
      const total = f.rungs.length
      const unrated = f.rungs.filter(r => r.distress_thermometer_when_refraining == null).length
      // Only a rung with a situation has a Downward Arrow button.
      const withArrow = f.rungs.filter(r => r.trigger_situation_id)
      // The arrows only matter to their own step: without them the rest still stands.
      const known = f.arrows
      const arrows = withArrow.filter(r => known && arrowDoneOn(r.id, known)).length
      const pending = f.experiments.filter(isPending).length
      const past = total > 0 || f.experiments.length > 0
      return progress(id, f, {
        past, go: 'monitoring',
        flag: {
          skip: 'ladder.monitoring',
          text: n === 0 ? "You haven't done your monitoring yet." : `Monitoring has ${n} of ${OBSERVATIONS_NEEDED} observations so far.`,
        },
        before: [
          { title: 'Send the monitoring form', detail: f.form ? 'Sent' : 'Not sent', done: !!f.form },
          { title: `Get ${OBSERVATIONS_NEEDED} observations`, detail: n ? `${n} so far` : 'None yet', done: n >= OBSERVATIONS_NEEDED },
        ],
        steps: total === 0 ? { build: { done: false } } : {
          build: { done: total >= MIN_RUNGS, partial: true, status: total >= MIN_RUNGS ? count(total, 'rung') : `${count(total, 'rung')}. Aim for at least ${MIN_RUNGS}.` },
          'fear-level': { done: unrated === 0, status: unrated ? `${unrated} of ${count(total, 'rung')} ${unrated === 1 ? 'has' : 'have'} no Fear Level` : undefined },
          ...(known && withArrow.length ? { arrow: { done: arrows === withArrow.length, partial: arrows > 0, status: `Done on ${arrows} of ${count(withArrow.length, 'rung')}` } } : {}),
          'set-up': { done: f.experiments.length > 0, status: pending ? `${pending} set up` : f.experiments.length ? 'None waiting to be done' : 'None set up yet' },
          visible: { done: f.ladderVisible, status: f.ladderVisible ? 'Visible' : 'Not visible yet' },
        },
      })
    }

    case 'accommodations': {
      if (!f.situations || !f.accommodations) return null
      const total = f.accommodations.length
      const unrated = f.accommodations.filter(a => a.distress_min == null && a.distress_max == null).length
      const byChild = f.accommodations.filter(a => a.child_rated_at).length
      return progress(id, f, {
        past: total > 0, go: 'ladder',
        before: [{ title: 'Add situations to the plan', detail: f.situations.length ? count(f.situations.length, 'situation') : 'None yet', done: f.situations.length > 0 }],
        steps: total === 0 ? { add: { done: false } } : {
          add: { done: unrated === 0, partial: true, status: unrated ? `${unrated} of ${total} ${unrated === 1 ? 'has' : 'have'} no Fear Level` : `${total} added` },
          'child-ratings': { done: byChild === total, partial: byChild > 0, status: `${byChild} of ${total} rated by ${name}` },
        },
      })
    }

    case 'action-plan': {
      if (!f.plans || !f.rungs || !f.experiments) return null
      const draft = f.plans.find(p => p.state === 'draft')
      const shared = sharedPlans(f.plans)
      const live = shared.some(p => p.state === 'current' || p.state === 'upcoming')
      const experiments = f.experiments
      const notReady = draft?.items.filter(i => i.kind === 'exposure' && i.avoidance_behavior_id && !experiments.some(e =>
        e.avoidance_behavior_id === i.avoidance_behavior_id && isPending(e) && e.confidence_level === 'high')).length ?? 0
      const blank = draft?.items.filter(isBlank).length ?? 0
      const gone = draft?.items.filter(i =>
        (i.kind === 'exposure' && !i.avoidance_behavior_id) || (i.kind === 'accommodation' && !i.accommodation_behavior_id)).length ?? 0
      const empty = !!draft && draft.items.length === 0
      const gaps = [
        empty && 'Nothing on it yet',
        blank > 0 && count(blank, 'blank line'),
        gone > 0 && `${count(gone, 'line')} whose rung or accommodation was deleted`,
        notReady > 0 && `${count(notReady, 'exposure')} without High confidence`,
      ].filter(Boolean).join(', ')
      return progress(id, f, {
        past: !!draft || live, go: 'ladder',
        before: [{ title: 'Put a rung on the ladder', detail: f.rungs.length ? count(f.rungs.length, 'rung') : 'None yet', done: f.rungs.length > 0 }],
        steps: {
          start: { done: !!draft || live, status: !draft && !live && shared.length ? 'The last plan has ended' : undefined },
          ...(draft ? { fill: { done: !gaps, status: gaps || undefined } } : {}),
          ...(draft ? { share: { done: false, status: 'Draft, not shared' } } : live ? { share: { done: true, status: 'Shared' } } : {}),
        },
      })
    }

    case 'progress': {
      if (!f.plans || !f.experiments) return null
      const plan = planToShow(f.plans)
      const today = localDay(new Date().toISOString())
      const missed = plan ? exposureRungs([plan]).reduce((n, r) => n + countsOf(columnsFor(r.id, plan, f.plans!, f.experiments!, today)).missed, 0) : 0
      return progress(id, f, {
        go: 'action-plan',
        before: [{ title: 'Share an action plan with the family', detail: plan ? 'Shared' : 'Not yet', done: !!plan }],
        steps: missed ? { exposures: { status: `${count(missed, 'scheduled exposure')} with nothing recorded` } } : {},
      })
    }

    case 'chat': {
      if (!f.access || !f.parents) return null
      return progress(id, f, {
        go: 'access',
        flag: f.access.invitedAt ? undefined : { skip: 'chat.invite', text: `${first || 'The child'} hasn't been invited to Float yet.` },
        before: [
          { title: `Invite ${name}`, detail: f.access.invitedAt ? 'Invited' : 'Not invited', done: !!f.access.invitedAt },
          { title: 'Invite a parent', detail: f.parents.length ? `${f.parents.length} invited` : 'None invited', done: f.parents.length > 0 },
        ],
      })
    }

    case 'summary': {
      if (f.form === undefined || !f.notes || f.hasCaseSummary === undefined) return null
      const n = f.form?.entries_count ?? 0
      const approved = f.notes.filter(isApproved).length
      return progress(id, f, {
        past: f.hasCaseSummary, go: 'monitoring',
        before: [{
          title: `Get ${OBSERVATIONS_NEEDED} observations, or approve a session note`,
          detail: `${count(n, 'observation')}, ${count(approved, 'approved note')}`, done: canBuildSummary(n, f.notes),
        }],
        steps: { update: { done: f.hasCaseSummary } },
      })
    }

    case 'access': {
      if (!f.access || !f.parents) return null
      const signedIn = f.parents.filter(p => p.has_signed_in).length
      const total = f.parents.length
      return progress(id, f, {
        past: !!f.access.invitedAt,
        before: [{ title: "Record the parent's permission to invite the child", detail: f.access.consentAt ? 'Recorded' : 'Not recorded', done: !!f.access.consentAt }],
        steps: {
          child: { done: !!f.access.invitedAt, status: f.access.invitedAt ? 'Invited' : undefined },
          parent: { done: total > 0, status: total ? `${total} invited` : undefined },
          ...(total ? { 'signed-in': { done: signedIn === total, status: `${signedIn} of ${total} signed in` } } : {}),
        },
      })
    }
  }
}
