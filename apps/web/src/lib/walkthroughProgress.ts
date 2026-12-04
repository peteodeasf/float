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
import { columnsFor, countsOf, exposureRungs, localDay, planToShow, setUpOn, sharedPlans } from './planProgress'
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

// Every line is a whole sentence that makes sense without its heading: what is true, then what to do
// (Peter, 2026-11-30: "we need to be more clear").
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']
const num = (n: number) => WORDS[n] ?? String(n)
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const count = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`
/** One parent or more, by how many have the form. */
const who = (f: Facts) => (f.form?.recipients?.length === 1 ? { has: 'The parent has', hasnt: "The parent hasn't" } : { has: 'The parents have', hasnt: "The parents haven't" })
const observationsSoFar = (f: Facts) => {
  const n = f.form?.entries_count ?? 0
  return n ? `${who(f).has} added ${count(n, 'observation')} so far.` : `${who(f).hasnt} added any observations yet.`
}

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
            ...(parents.length ? { opened: { done: opened === parents.length || n >= OBSERVATIONS_NEEDED, partial: opened > 0 || n > 0, status: opened === parents.length ? (parents.length === 1 ? 'The parent has opened their link.' : 'Every parent has opened their link.') : opened ? `${cap(num(opened))} of the ${num(parents.length)} parents ${opened === 1 ? 'has' : 'have'} opened their link.` : 'No parent has opened their link yet.' } } : {}),
            observations: { done: n >= OBSERVATIONS_NEEDED, status: observationsSoFar(f) },
          } : {}),
        },
      })
    }

    case 'sessions': {
      if (!f.notes) return null
      const drafts = f.notes.filter(n => n.is_draft).length
      return progress(id, f, { steps: drafts ? { approve: { done: false, status: `You have ${count(drafts, 'draft note')} to check and approve.` } } : {} })
    }

    case 'ladder': {
      if (f.form === undefined || !f.rungs || !f.experiments || f.ladderVisible === undefined) return null
      const n = f.form?.entries_count ?? 0
      const total = f.rungs.length
      const unrated = f.rungs.filter(r => r.distress_thermometer_when_refraining == null).length
      // Only a rung with a situation has a Downward Arrow button.
      const withArrow = f.rungs.filter(r => r.trigger_situation_id)
      // Say which rungs are counted when some have no situation.
      const some = withArrow.length < total ? ' that have a situation' : ''
      const all = withArrow.length < total ? (withArrow.length === 1 ? 'the rung that has a situation' : 'every rung that has a situation') : total === 1 ? 'the only rung' : 'every rung'
      // The arrows only matter to their own step: without them the rest still stands.
      const known = f.arrows
      const arrows = withArrow.filter(r => known && arrowDoneOn(r.id, known)).length
      const pending = f.experiments.filter(isPending).length
      const past = total > 0 || f.experiments.length > 0
      return progress(id, f, {
        past, go: 'monitoring',
        flag: {
          skip: 'ladder.monitoring',
          text: !f.form ? "You haven't done your monitoring yet." : `${observationsSoFar(f)} Wait until there are at least ${num(OBSERVATIONS_NEEDED)} before you build the ladder.`,
        },
        before: [
          { title: 'Make the monitoring form', detail: f.form ? 'You have made the monitoring form.' : "You haven't made the monitoring form yet.", done: !!f.form },
          { title: `Get at least ${num(OBSERVATIONS_NEEDED)} observations from the parents`, detail: observationsSoFar(f), done: n >= OBSERVATIONS_NEEDED },
        ],
        steps: total === 0 ? { build: { done: false } } : {
          build: { done: total >= MIN_RUNGS, partial: true, status: `You have ${count(total, 'rung')} on this ladder.${total < MIN_RUNGS ? ` Add at least ${num(MIN_RUNGS - total)} more.` : ''}` },
          'fear-level': { done: unrated === 0, status: unrated === total ? (total === 1 ? "The only rung doesn't have a Fear Level yet. Add one." : "None of the rungs has a Fear Level yet. Add one to each.") : unrated ? `${cap(num(unrated))} of the ${num(total)} rungs ${unrated === 1 ? "doesn't" : "don't"} have a Fear Level yet. Add ${unrated === 1 ? 'it' : 'one to each'}.` : 'Every rung has a Fear Level.' },
          ...(known && withArrow.length ? { arrow: { done: arrows === withArrow.length, partial: arrows > 0, status: arrows === withArrow.length ? `You've done the downward arrow on ${all}.`
            : arrows ? `You've done the downward arrow on ${num(arrows)} of the ${num(withArrow.length)} rungs${some}.`
            : `You haven't done the downward arrow on ${withArrow.length === 1 ? all : `any rung${some && ' that has a situation'}`} yet.` } } : {}),
          'set-up': { done: f.experiments.length > 0, status: pending ? `${cap(name)} has ${count(pending, 'exposure')} set up to do.` : f.experiments.length ? `${cap(name)} has no exposures left to do. Set up the next one.` : "You haven't set up an exposure yet." },
          visible: { done: f.ladderVisible, status: f.ladderVisible ? `This ladder is turned on in ${name}'s app.` : `This ladder isn't turned on in ${name}'s app yet.` },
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
        before: [{ title: 'Add situations to the plan', detail: f.situations.length ? `You have ${count(f.situations.length, 'situation')} on the plan.` : "You haven't added any situations yet. Add them on the Ladder.", done: f.situations.length > 0 }],
        steps: total === 0 ? { add: { done: false } } : {
          add: { done: unrated === 0, partial: true, status: unrated ? `You have added ${count(total, 'accommodation')}. ${unrated === total ? (total === 1 ? "It doesn't" : "They don't") : `${cap(num(unrated))} ${unrated === 1 ? "doesn't" : "don't"}`} have a Fear Level yet.` : `You have added ${count(total, 'accommodation')}, ${total === 1 ? 'with a Fear Level' : 'each with a Fear Level'}.` },
          'child-ratings': { done: byChild === total, partial: byChild > 0, status: byChild === total ? `${cap(name)} has rated ${total === 1 ? 'the accommodation' : 'every accommodation'}.` : byChild ? `${cap(name)} has rated ${num(byChild)} of the ${num(total)} accommodations.` : `${cap(name)} hasn't rated any accommodations yet.` },
        },
      })
    }

    case 'action-plan': {
      if (!f.plans || !f.rungs || !f.experiments) return null
      const draft = f.plans.find(p => p.state === 'draft')
      const shared = sharedPlans(f.plans)
      const live = shared.some(p => p.state === 'current' || p.state === 'upcoming')
      const experiments = f.experiments
      const notReady = draft?.items.filter(i => i.kind === 'exposure' && i.avoidance_behavior_id
        && !setUpOn(i.avoidance_behavior_id, experiments)).length ?? 0
      const blank = draft?.items.filter(isBlank).length ?? 0
      const gone = draft?.items.filter(i =>
        (i.kind === 'exposure' && !i.avoidance_behavior_id) || (i.kind === 'accommodation' && !i.accommodation_behavior_id)).length ?? 0
      const empty = !!draft && draft.items.length === 0
      const gaps = [
        empty && 'The draft has nothing on it yet. Add at least one line.',
        blank > 0 && `${cap(count(blank, 'line is', 'lines are'))} blank. Fill ${blank === 1 ? 'it' : 'them'} in or remove ${blank === 1 ? 'it' : 'them'}.`,
        gone > 0 && `${cap(count(gone, 'line points', 'lines point'))} to a rung or accommodation that was deleted. Remove ${gone === 1 ? 'it' : 'them'}.`,
      ].filter(Boolean).join(' ')
      return progress(id, f, {
        past: !!draft || live, go: 'ladder',
        before: [{ title: 'Put a rung on the ladder', detail: f.rungs.length ? `You have ${count(f.rungs.length, 'rung')} on the ladder.` : 'The ladder has no rungs yet. Add one before you start a plan.', done: f.rungs.length > 0 }],
        steps: {
          start: { done: !!draft || live, status: !draft && !live && shared.length ? 'The last plan has ended. Start the next one.' : undefined },
          ...(draft ? { fill: { done: !gaps, status: gaps || undefined } } : {}),
          // Says what to click, under its own step (Peter, 2026-12-04).
          ...(draft ? { setup: { done: notReady === 0, status: notReady > 0 ? `${cap(count(notReady, "exposure isn't", "exposures aren't"))} set up yet. Click Edit, then Set up and schedule.` : undefined } } : {}),
          ...(draft ? { share: { done: false, status: "This plan is a draft. The family can't see it yet." } } : live ? { share: { done: true, status: shared.some(p => p.state === 'current') ? 'The family can see this plan.' : 'You have shared this plan. The family will see it when it starts.' } } : {}),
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
        before: [{ title: 'Share an action plan with the family', detail: plan ? 'You have shared an action plan.' : "You haven't shared an action plan yet. Progress shows here once you do.", done: !!plan }],
        steps: missed ? { exposures: { status: `${cap(count(missed, 'scheduled exposure'))} passed with nothing recorded.` } } : {},
      })
    }

    case 'chat': {
      if (!f.access || !f.parents) return null
      return progress(id, f, {
        go: 'access',
        flag: f.access.invitedAt ? undefined : { skip: 'chat.invite', text: `${first || 'The child'} hasn't been invited to Float yet.` },
        before: [
          { title: `Invite ${name}`, detail: f.access.invitedAt ? `You have invited ${name}.` : `You haven't invited ${name} yet.`, done: !!f.access.invitedAt },
          { title: 'Invite a parent', detail: f.parents.length ? `You have invited ${count(f.parents.length, 'parent')}.` : "You haven't invited a parent yet.", done: f.parents.length > 0 },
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
          title: `Get at least ${num(OBSERVATIONS_NEEDED)} observations, or approve a session note`,
          detail: `${observationsSoFar(f)} ${approved ? `You have approved ${count(approved, 'session note')}.` : "You haven't approved a session note yet."}`, done: canBuildSummary(n, f.notes),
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
        before: [{ title: "Record the parent's permission to invite the child", detail: f.access.consentAt ? "The parent's permission is recorded." : "The parent's permission isn't recorded yet.", done: !!f.access.consentAt }],
        steps: {
          child: { done: !!f.access.invitedAt, status: f.access.invitedAt ? `You have invited ${name}.` : undefined },
          parent: { done: total > 0, status: total ? `You have invited ${count(total, 'parent')}.` : undefined },
          ...(total ? { 'signed-in': { done: signedIn === total, status: signedIn === total ? (total === 1 ? 'The parent has signed in.' : 'Every parent has signed in.') : signedIn ? `${cap(num(signedIn))} of the ${num(total)} parents ${signedIn === 1 ? 'has' : 'have'} signed in.` : 'No parent has signed in yet.' } } : {}),
        },
      })
    }
  }
}
