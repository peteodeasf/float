import { describe, expect, it } from 'vitest'
import type { ActionPlan } from '../api/action_plans'
import type { Accommodation } from '../api/accommodations'
import type { ChildParent } from '../api/patients'
import type { AvoidanceBehavior, DownwardArrow, PlannedExperiment } from '../api/treatment'
import { progressFor, type Facts } from './walkthroughProgress'
import { WALKTHROUGHS, type WalkthroughId } from './walkthroughs'

const form = (entries: number, opened = 0) => ({
  entries_count: entries,
  recipients: [0, 1].map(i => ({ id: `${i}`, label: `Parent ${i + 1}`, email: null, link: '', full_link: '', opened_at: i < opened ? '2026-11-01' : null })),
}) as Facts['form']
const rung = (id: string, fear: number | null) => ({ id, trigger_situation_id: 't1', distress_thermometer_when_refraining: fear }) as AvoidanceBehavior
const arrow = (rungId: string) => ({ rung_id: rungId, facilitated_by: 'practitioner', feared_outcome: 'They laugh' }) as DownwardArrow
const exposure = (over: Partial<PlannedExperiment> = {}) => ({ id: 'e1', avoidance_behavior_id: 'r1', status: 'planned', confidence_level: 'high', ...over }) as PlannedExperiment
const plan = (state: ActionPlan['state'], items: unknown[] = []) => ({ id: state, state, starts_on: '2026-11-01', ends_on: '2026-11-08', items }) as ActionPlan
const parent = (signedIn: boolean) => ({ parent_user_id: 'p', email: 'p@example.com', has_signed_in: signedIn }) as ChildParent
const acc = (over: Partial<Accommodation>) => ({ id: 'a', distress_min: 3, distress_max: null, child_rated_at: null, ...over }) as Accommodation

/** A new patient: everything has loaded and nothing has been done. */
const NEW: Facts = {
  childName: 'Sam Rivera', form: null, hasCaseSummary: false, notes: [], situations: [], rungs: [], arrows: [], experiments: [],
  ladderVisible: false, accommodations: [], plans: [], access: { invitedAt: null, consentAt: null }, parents: [], ticks: {},
}
const at = (id: WalkthroughId, over: Partial<Facts> = {}) => progressFor(id, { ...NEW, ...over })!
const ids = Object.keys(WALKTHROUGHS) as WalkthroughId[]

describe('what is not known', () => {
  it.each(ids)('%s says nothing until the saved ticks have loaded', id => {
    expect(progressFor(id, { ...NEW, ticks: undefined })).toBeNull()
  })

  const needs: [WalkthroughId, (keyof Facts)[]][] = [
    ['monitoring', ['form']], ['sessions', ['notes']], ['ladder', ['form', 'rungs', 'experiments', 'ladderVisible']],
    ['accommodations', ['situations', 'accommodations']], ['action-plan', ['plans', 'rungs', 'experiments']],
    ['progress', ['plans', 'experiments']], ['chat', ['access', 'parents']], ['summary', ['form', 'notes', 'hasCaseSummary']], ['access', ['access', 'parents']],
  ]
  it.each(needs.flatMap(([id, keys]) => keys.map(k => [id, k] as const)))('%s says nothing without %s', (id, key) => {
    expect(progressFor(id, { ...NEW, [key]: undefined })).toBeNull()
  })

  it('every step it speaks about exists', () => {
    const busy: Partial<Facts> = {
      form: form(2, 1), rungs: [rung('r1', 3)], plans: [plan('draft')], experiments: [exposure()], accommodations: [acc({})],
      situations: [{ id: 't1' }], parents: [parent(false)], notes: [{ is_draft: true, content: 'x' }],
    }
    for (const id of ids) for (const over of [{}, busy]) {
      for (const i of Object.keys(at(id, over).steps)) expect(WALKTHROUGHS[id].steps.map(s => s.id), id).toContain(i)
    }
  })
})

describe('the ladder', () => {
  it('flags monitoring before anything else, and names no next step', () => {
    const p = at('ladder')
    expect(p.flag).toEqual({ text: "You haven't done your monitoring yet.", go: 'monitoring', skipKey: 'skip:ladder.monitoring' })
    expect(p.before.map(b => b.done)).toEqual([false, false])
    expect(p.next).toBeNull()
  })

  it('counts the observations so far', () => {
    expect(at('ladder', { form: form(2) }).flag?.text).toBe('The parents have added two observations so far. Wait until there are at least three before you build the ladder.')
    expect(at('ladder', { form: form(3) }).flag).toBeNull()
    expect(at('ladder', { form: form(3) }).next).toBe('build')
  })

  it('drops the flag once it is marked not needed, and moves on to building', () => {
    const p = at('ladder', { ticks: { 'skip:ladder.monitoring': true } })
    expect([p.flag, p.skipped, p.next]).toEqual([null, true, 'build'])
  })

  it.each<[string, Partial<Facts>]>([
    ['a rung is on the ladder', { rungs: [rung('r1', 3)] }],
    ['an exposure exists', { experiments: [exposure({ status: 'completed' })] }],
  ])('does not flag monitoring once %s', (_, over) => {
    const p = at('ladder', over)
    expect([p.flag, p.go, p.skipKey]).toEqual([null, undefined, undefined])
  })

  it('puts each gap on its step', () => {
    const p = at('ladder', { form: form(6), rungs: [rung('r1', 3), rung('r2', 4), rung('r3', 5), rung('r4', null), rung('r5', null)], arrows: [arrow('r1'), arrow('r2')] })
    expect(p.steps['build']).toMatchObject({ done: true, status: 'You have five rungs on this ladder.' })
    expect(p.steps['fear-level']).toMatchObject({ done: false, status: "Two of the five rungs don't have a Fear Level yet. Add one to each." })
    expect(p.steps['arrow']).toMatchObject({ done: false, status: "You've done the downward arrow on two of the five rungs." })
    expect(p.next).toBe('fear-level')
  })

  it('goes on to setting up an exposure when some rungs still have no downward arrow', () => {
    const rungs = [rung('r1', 3), rung('r2', 4), rung('r3', 5)]
    expect(at('ladder', { rungs, arrows: [] }).next).toBe('arrow')
    expect(at('ladder', { rungs, arrows: [arrow('r1')] }).next).toBe('set-up')
  })

  it('leaves only the downward arrow step out when the arrows did not load', () => {
    expect(at('ladder', { arrows: undefined }).flag).not.toBeNull()
    const p = at('ladder', { arrows: undefined, rungs: [rung('r1', 3), rung('r2', 4), rung('r3', 5)] })
    expect(p.steps['arrow']).toBeUndefined()
    expect(p.next).toBe('set-up')
  })

  it.each([
    [1, 'You have one rung on this ladder. Add at least two more.'],
    [2, 'You have two rungs on this ladder. Add at least one more.'],
    [3, 'You have three rungs on this ladder.'],
    [12, 'You have 12 rungs on this ladder.'],
  ])('says how many rungs there are and what to add: %i', (n, text) => {
    const rungs = Array.from({ length: n }, (_, i) => rung(`r${i}`, 3))
    expect(at('ladder', { rungs }).steps['build']?.status).toBe(text)
  })

  it.each([
    [[3], 'Every rung has a Fear Level.'],
    [[null], "The only rung doesn't have a Fear Level yet. Add one."],
    [[null, null], 'None of the rungs has a Fear Level yet. Add one to each.'],
    [[3, null], "One of the two rungs doesn't have a Fear Level yet. Add it."],
  ])('says which Fear Levels are missing: %j', (levels, text) => {
    expect(at('ladder', { rungs: levels.map((f, i) => rung(`r${i}`, f)) }).steps['fear-level']?.status).toBe(text)
  })

  it('has no next step when everything is done', () => {
    const rungs = [rung('r1', 3), rung('r2', 4), rung('r3', 5)]
    expect(at('ladder', { rungs, arrows: rungs.map(r => arrow(r.id)), experiments: [exposure()], ladderVisible: true }).next).toBeNull()
  })
})

describe('the other screens', () => {
  it('monitoring: make the form, then who has opened it', () => {
    expect(at('monitoring').next).toBe('create')
    expect(at('monitoring', { form: form(0) }).next).toBe('share')
    expect(at('monitoring', { form: form(1, 1) }).steps['opened']?.status).toBe('One of the two parents has opened their link.')
  })

  it('sessions: drafts waiting for approval', () => {
    expect(at('sessions').next).toBeNull()
    expect(at('sessions', { notes: [{ is_draft: true, content: 'x' }, { is_draft: false, content: 'x' }] }).steps['approve']?.status).toBe('You have one draft note to check and approve.')
  })

  it('accommodations: situations first, then Fear Levels and the child’s ratings', () => {
    expect(at('accommodations')).toMatchObject({ go: 'ladder', next: null })
    const p = at('accommodations', { accommodations: [acc({}), acc({ distress_min: null, child_rated_at: '2026-11-01' })] })
    expect(p.steps['add']?.status).toBe("You have added two accommodations. One doesn't have a Fear Level yet.")
    expect(p.steps['child-ratings']?.status).toBe('Sam has rated one of the two accommodations.')
  })

  it('action plan: what keeps a draft from being shared', () => {
    expect(at('action-plan')).toMatchObject({ go: 'ladder', next: null })
    const draft = plan('draft', [{ kind: 'reward', text: ' ' }, { kind: 'exposure', avoidance_behavior_id: 'r1' }, { kind: 'exposure', avoidance_behavior_id: 'r2' }])
    const p = at('action-plan', { rungs: [rung('r1', 3)], plans: [draft], experiments: [exposure(), exposure({ avoidance_behavior_id: 'r2', confidence_level: null })] })
    expect(p.steps['fill']?.status).toBe('One line is blank. Fill it in or remove it.')
    expect(p.steps['setup']?.status).toBe("One exposure isn't set up yet. Click Edit, then Set up and schedule.")
    expect(p.next).toBe('fill')
  })

  it('action plan: a line whose accommodation was deleted is a gap', () => {
    const p = at('action-plan', { rungs: [rung('r1', 3)], plans: [plan('draft', [{ kind: 'accommodation', accommodation_behavior_id: null }])] })
    expect(p.steps['fill']).toMatchObject({ done: false, status: 'One line points to a rung or accommodation that was deleted. Remove it.' })
  })

  it('action plan: with only closed plans and an empty ladder, the ladder comes first', () => {
    expect(at('action-plan', { plans: [plan('closed')] })).toMatchObject({ go: 'ladder', next: null })
  })

  it('monitoring: finished once there are 3 observations, even if one parent never opened it', () => {
    expect(at('monitoring', { form: form(3, 1) }).next).toBeNull()
  })

  it('action plan: the last one has ended', () => {
    const p = at('action-plan', { rungs: [rung('r1', 3)], plans: [plan('closed')] })
    expect(p.steps['start']).toMatchObject({ done: false, status: 'The last plan has ended. Start the next one.' })
    expect(p.next).toBe('start')
  })

  it('progress: share a plan first, then exposures that were missed', () => {
    expect(at('progress').go).toBe('action-plan')
    const shared = plan('closed', [{ kind: 'exposure', avoidance_behavior_id: 'r1', label: 'Order' }])
    const missed = exposure({ scheduled_date: '2026-11-03T12:00:00Z', created_at: '2026-11-01T00:00:00Z', completed_date: null })
    expect(at('progress', { plans: [shared], experiments: [missed] }).steps['exposures']?.status).toBe('One scheduled exposure passed with nothing recorded.')
  })

  it('chat: flags only a child who has not been invited', () => {
    expect(at('chat').flag?.text).toBe("Sam hasn't been invited to Float yet.")
    expect(at('chat', { access: { invitedAt: '2026-11-01', consentAt: null } }).flag).toBeNull()
  })

  it('summary: observations or an approved note, and a draft note does not count', () => {
    expect(at('summary', { notes: [{ is_draft: true, content: 'x' }] }).before[0].done).toBe(false)
    expect(at('summary', { notes: [{ is_draft: false, content: 'x' }] }).before[0].done).toBe(true)
    expect(at('summary', { form: form(3) }).before[0].done).toBe(true)
  })

  it('access: permission, invitations and who has signed in', () => {
    expect(at('access').before[0].done).toBe(false)
    expect(at('access', { access: { invitedAt: 'x', consentAt: 'x' }, parents: [parent(true), parent(false)] }).steps['signed-in']?.status).toBe('One of the two parents has signed in.')
  })

  it('never says the family can see a plan that has not started', () => {
    expect(at('action-plan', { plans: [plan('upcoming')] }).steps['share']?.status).toBe('You have shared this plan. The family will see it when it starts.')
    expect(at('action-plan', { plans: [plan('current')] }).steps['share']?.status).toBe('The family can see this plan.')
  })

  it('says which rungs the downward arrow count covers when some have no situation', () => {
    const loose = (id: string) => ({ ...rung(id, 3), trigger_situation_id: null })
    const status = (over: Partial<Facts>) => at('ladder', over).steps['arrow']?.status
    expect(status({ rungs: [rung('r1', 3), rung('r2', 3), loose('r3')], arrows: [arrow('r1'), arrow('r2')] })).toBe("You've done the downward arrow on every rung that has a situation.")
    expect(status({ rungs: [rung('r1', 3), rung('r2', 3), loose('r3')], arrows: [arrow('r1')] })).toBe("You've done the downward arrow on one of the two rungs that have a situation.")
    expect(status({ rungs: [rung('r1', 3), loose('r2')], arrows: [] })).toBe("You haven't done the downward arrow on the rung that has a situation yet.")
    expect(status({ rungs: [rung('r1', 3)], arrows: [arrow('r1')] })).toBe("You've done the downward arrow on the only rung.")
  })

  it('says what is missing once the form is made, for one parent or two', () => {
    expect(at('ladder', { form: form(0) }).flag?.text).toBe("The parents haven't added any observations yet. Wait until there are at least three before you build the ladder.")
    const one = { entries_count: 1, recipients: form(0)!.recipients!.slice(0, 1) } as Facts['form']
    expect(at('ladder', { form: one }).flag?.text).toMatch(/^The parent has added one observation so far\./)
  })

  it('every line is a whole sentence', () => {
    const busy: Partial<Facts> = {
      form: form(2, 1), rungs: [rung('r1', 3)], plans: [plan('draft')], experiments: [exposure()], accommodations: [acc({})],
      situations: [{ id: 't1' }], parents: [parent(false)], notes: [{ is_draft: true, content: 'x' }],
      access: { invitedAt: 'x', consentAt: 'x' },
    }
    for (const id of ids) for (const over of [{}, busy]) {
      const p = at(id, over)
      for (const line of [...p.before.map(b => b.detail), ...Object.values(p.steps).map(s => s?.status), p.flag?.text]) {
        if (line !== undefined) expect(line, id).toMatch(/^[A-Z].* .*\.$/)
      }
    }
  })

  it('only the ladder and chat put a line on the screen; the others already say it there', () => {
    expect(ids.filter(id => at(id).flag)).toEqual(['ladder', 'chat'])
  })
})
