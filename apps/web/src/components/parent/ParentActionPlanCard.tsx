// The current action plan in the parent's app, with "was it given?" on each reward and how it went
// with each accommodation (docs/plans/accommodation-check-off.md).
// docs/plans/action-plans-build.md
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { getParentActionPlan, parentAnswer, parentTick, type ActionPlan, type ActionPlanItem } from '../../api/action_plans'
import { ANSWERS, type AccommodationAnswer } from '../../lib/accommodationAnswers'
import teen from '../../styles/teenTokens'

const GROUPS: { kinds: ActionPlanItem['kind'][]; title: (child: string) => string }[] = [
  { kinds: ['exposure', 'tool'], title: c => `For ${c}` },
  { kinds: ['accommodation', 'parent_instruction'], title: () => 'For you' },
  { kinds: ['reward'], title: () => 'Rewards' },
]

const small = { ...teen.type.body, fontSize: 13.5, color: teen.color.inkSoft, marginTop: 3 }

function choice(on: boolean): React.CSSProperties {
  return {
    minHeight: 36, padding: '6px 16px', borderRadius: 999, cursor: 'pointer',
    fontFamily: teen.font.sans, fontSize: 13.5, fontWeight: 700,
    border: `1.5px solid ${on ? teen.color.teal : teen.color.lineCard}`,
    background: on ? teen.color.teal : '#fff', color: on ? '#fff' : teen.color.ink,
  }
}

function RewardAnswer({ item }: { item: ActionPlanItem }) {
  const qc = useQueryClient()
  const mut = useMutation({
    mutationFn: (given: boolean) => parentTick(item.id, given),
    onSuccess: p => qc.setQueryData<ActionPlan | null>(['parent-action-plan'], p),
  })
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
      <span style={{ ...teen.type.body, fontSize: 13.5, color: teen.color.inkSoft }}>Did you give it?</span>
      <button aria-pressed={item.done} onClick={() => mut.mutate(true)} style={choice(item.done)}>Yes</button>
      <button aria-pressed={!item.done} onClick={() => mut.mutate(false)} style={choice(!item.done)}>Not yet</button>
      {mut.isError && <span role="alert" style={{ fontSize: 13, color: '#b91c1c' }}>That didn't save.</span>}
    </div>
  )
}

function HowItWent({ item }: { item: ActionPlanItem }) {
  const qc = useQueryClient()
  const mut = useMutation({
    mutationFn: (answer: AccommodationAnswer | null) => parentAnswer(item.id, answer),
    // Only this line: another line's answer may still be on its way.
    onSuccess: p => qc.setQueryData<ActionPlan | null>(['parent-action-plan'], old =>
      old && { ...old, items: old.items.map(i => (i.id === item.id ? p.items.find(x => x.id === i.id) ?? i : i)) }),
  })
  return (
    <div role="group" aria-label={item.label} style={{ marginTop: 8 }}>
      <div style={{ ...teen.type.body, fontSize: 13.5, color: teen.color.inkSoft }}>Did you hold the line?</div>
      <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
        {ANSWERS.map(a => (
          <button key={a.key} aria-pressed={item.answer === a.key} disabled={mut.isPending}
            onClick={() => mut.mutate(item.answer === a.key ? null : a.key)}
            style={{ ...choice(item.answer === a.key), minHeight: 44, padding: '6px 14px' }}>{a.label}</button>
        ))}
      </div>
      {mut.isError && <div role="alert" style={{ fontSize: 13, color: '#b91c1c', marginTop: 6 }}>That didn't save.</div>}
    </div>
  )
}

export default function ParentActionPlanCard({ childName }: { childName: string }) {
  const { data: plan } = useQuery({ queryKey: ['parent-action-plan'], queryFn: getParentActionPlan })
  if (!plan) return null

  return (
    <div className="teen-card" style={{ marginTop: 16, padding: '18px 18px 8px' }}>
      <div style={teen.type.eyebrow}>Action plan</div>
      <div style={{ ...small, marginTop: 4 }}>
        {new Date(plan.starts_on + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
        {' – '}
        {new Date(plan.ends_on + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
      </div>
      {GROUPS.map(g => {
        const items = plan.items.filter(i => g.kinds.includes(i.kind))
        if (items.length === 0) return null
        return (
          <div key={g.title(childName)} style={{ marginTop: 14 }}>
            <div style={{ fontFamily: teen.font.sans, fontSize: 14, fontWeight: 800, color: teen.color.ink }}>{g.title(childName)}</div>
            <ul style={{ listStyle: 'none', margin: '4px 0 0', padding: 0 }}>
              {items.map(i => (
                <li key={i.id} style={{ padding: '10px 0', borderTop: `1px solid ${teen.color.lineCard}` }}>
                  <div style={{ fontFamily: teen.font.sans, fontSize: 14.5, fontWeight: 600, color: teen.color.ink, lineHeight: 1.4 }}>{i.label}</div>
                  {i.reward_for && <div style={small}>For: {i.reward_for}</div>}
                  {(i.example_how_used || (!i.tool_name && i.tool_summary)) && <div style={small}>{i.example_how_used || i.tool_summary}</div>}
                  {i.note && <div style={small}>{i.note}</div>}
                  {i.kind === 'accommodation' && <HowItWent item={i} />}
                  {i.kind === 'reward' && <RewardAnswer item={i} />}
                </li>
              ))}
            </ul>
          </div>
        )
      })}
    </div>
  )
}
