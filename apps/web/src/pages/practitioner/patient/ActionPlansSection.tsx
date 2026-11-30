/**
 * The Plan tab's Action plan sub-tab: a draft not yet shared (docs/plans/action-plan-drafts.md),
 * the current plan in its check-in view (Edit and New open the edit view, which saves the whole
 * plan), and the closed plans below, each opening in the same view.
 * Peter, 2026-11-27. docs/plans/action-plans-build.md
 */
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createActionPlan, getActionPlans, saveActionPlan, shareActionPlan, type ActionPlan, type PlanIn } from '../../../api/action_plans'
import { getPatient } from '../../../api/patients'
import { getPlanRungs, getTreatmentPlan } from '../../../api/treatment'
import { btn } from '../../../components/ui/buttons'
import { PlanEditor, PlanView } from './ActionPlanCard'
import { card, range } from './actionPlanCardStyle'

const LADDER_EMPTY = 'The ladder is empty. Add a rung before making an action plan.'

export default function ActionPlansSection({ patientId }: { patientId: string }) {
  const qc = useQueryClient()
  const { data: plans } = useQuery({ queryKey: ['action-plans', patientId], queryFn: () => getActionPlans(patientId) })
  const { data: patient } = useQuery({ queryKey: ['patient', patientId], queryFn: () => getPatient(patientId) })
  const { data: tp, isSuccess: tpLoaded } = useQuery({ queryKey: ['plan', patientId], queryFn: () => getTreatmentPlan(patientId) })
  const { data: rungs } = useQuery({ queryKey: ['plan-rungs', tp?.id], queryFn: () => getPlanRungs(tp!.id), enabled: !!tp?.id })
  // No new plan until the ladder has a rung (Peter, 2026-11-30). The server refuses it too.
  const canMakeNew = !!rungs?.length
  const ladderEmpty = rungs ? rungs.length === 0 : tpLoaded && !tp
  const childName = patient?.name?.split(' ')[0] || 'Child'
  // null: the view. 'new': a new plan. Otherwise the plan being edited.
  const [editing, setEditing] = useState<null | 'new' | ActionPlan>(null)
  const [openClosed, setOpenClosed] = useState<string | null>(null)

  const done = () => { qc.invalidateQueries({ queryKey: ['action-plans', patientId] }); setEditing(null) }
  const saveMut = useMutation({
    mutationFn: (body: PlanIn) => (editing === 'new' || editing === null
      ? createActionPlan(patientId, body)
      : saveActionPlan(editing.id, body)),
    onSuccess: done,
  })
  const shareMut = useMutation({
    mutationFn: (planId: string) => shareActionPlan(planId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['action-plans', patientId] }),
  })

  if (!plans) return null
  const drafts = plans.filter(p => p.state === 'draft')
  const shared = plans.filter(p => p.state !== 'draft')
  // Newest first, so when one plan ends the day the next begins, the new one is current.
  const current = shared.find(p => p.state === 'current') ?? shared.find(p => p.state === 'upcoming') ?? null
  // What the family's apps show: the newest that has started, even one that has ended.
  const familyPlan = shared.find(p => p.state !== 'upcoming')
  // Everything but the one shown above: closed plans, and one that ended today when a new one began.
  const closed = shared.filter(p => p.id !== current?.id)
  // One draft at a time: New is offered only when there is none to finish.
  const onNew = drafts.length ? undefined : () => setEditing('new')

  return (
    <>
      {editing !== null ? (
        <PlanEditor key={editing === 'new' ? 'new' : editing.id} patientId={patientId} childName={childName}
          plan={editing === 'new' ? null : editing} saving={saveMut.isPending} error={saveMut.error}
          onSave={body => saveMut.mutate(body)} onCancel={() => { saveMut.reset(); setEditing(null) }} />
      ) : <>
        {drafts.map(d => (
          <PlanView key={d.id} patientId={patientId} childName={childName} plan={d} onEdit={() => setEditing(d)}
            onShare={() => shareMut.mutate(d.id)} sharing={shareMut.isPending && shareMut.variables === d.id}
            shareError={shareMut.variables === d.id ? shareMut.error : null} />
        ))}
        {current ? (
          <PlanView key={current.id} patientId={patientId} childName={childName} plan={current} inFamilyApps={current.id === familyPlan?.id}
            onEdit={() => setEditing(current)} onNew={onNew} newDisabled={!canMakeNew} newTitle={ladderEmpty ? LADDER_EMPTY : undefined} />
        ) : drafts.length === 0 && (
          <div style={{ ...card, padding: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span className="text-sm font-semibold text-slate-700">Action plan</span>
              {onNew && <button onClick={onNew} disabled={!canMakeNew} style={{ ...btn('primary', 'sm'), opacity: canMakeNew ? 1 : 0.45 }}>+ New action plan</button>}
            </div>
            <p style={{ fontSize: 12, color: 'var(--float-text-hint)', margin: '10px 0 0' }}>
              {ladderEmpty ? LADDER_EMPTY : closed.length > 0 ? 'No plan is running now.' : `None yet. Make one in the last part of the session, with ${childName}.`}
            </p>
          </div>
        )}
      </>}

      {closed.length > 0 && (
        <div style={{ ...card, padding: '14px 20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <span className="text-sm font-semibold text-slate-700">Earlier action plans</span>
            <span className="text-xs px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-500 font-medium">{closed.length}</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {closed.map(p => {
              const open = openClosed === p.id
              return (
                <div key={p.id}>
                  <button onClick={() => setOpenClosed(open ? null : p.id)} aria-expanded={open}
                    style={{ width: '100%', textAlign: 'left', fontFamily: 'inherit', background: 'none', border: 'none', borderBottom: '1px solid var(--float-surface-sunken)', padding: '7px 0', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--float-text)' }}>{range(p)}</span>
                    <span style={{ fontSize: 12, color: 'var(--float-text-secondary)' }}>{p.done_count} of {p.items.length} done</span>
                    <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--float-text-secondary)', background: 'var(--float-surface-sunken)', borderRadius: 'var(--float-radius-pill)', padding: '2px 8px' }}>Closed</span>
                    <span style={{ marginLeft: 'auto', color: 'var(--float-text-hint)' }} aria-hidden="true">{open ? '▾' : '›'}</span>
                  </button>
                  {open && <div style={{ margin: '8px 0' }}><PlanView patientId={patientId} childName={childName} plan={p} inFamilyApps={p.id === familyPlan?.id} onDeleted={() => setOpenClosed(null)} /></div>}
                </div>
              )
            })}
          </div>
        </div>
      )}
    </>
  )
}
