/**
 * The action plan on the Plan tab's Action plan sub-tab: a view for checking in, and an edit view
 * with Save. Both copy the patient page's cards (the Treatment Plan card's header, the ladder's rows
 * and labels, the shared buttons and chips), per CLAUDE.md "Match the existing design".
 * Mockup agreed with Peter 2026-11-27: https://claude.ai/artifact/1N6pVXRJUCJg6HZS9PKC7x.
 * docs/plans/action-plans-build.md
 */
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  deleteActionPlan,
  type ActionPlan, type ActionPlanItem, type ItemIn, type PlanIn,
} from '../../../api/action_plans'
import {
  getPatientExperiments, getPlanRungs, getTreatmentPlan,
  type AvoidanceBehavior, type PlannedExperiment,
} from '../../../api/treatment'
import { listAccommodations } from '../../../api/accommodations'
import { listTools, type ToolPage } from '../../../api/tools'
import { btn, iconBtn, menuItem, menuPanel } from '../../../components/ui/buttons'
import { SetupAndSchedule } from './SetupAndSchedule'
import { localDay, pendingOn, setUpOn } from '../../../lib/planProgress'
import { card, cardHeader, pill, range } from './actionPlanCardStyle'
import { DTBadge } from './shared'
import { participantColors } from '../../../components/ui/participantColors'
import { ToolIcon, toneOf } from '../../../components/ui/ToolIcon'

// The editor's sections: a pale band with the Case Summary's teal heading, then named groups.
// Mockup agreed with Peter 2026-11-27: https://claude.ai/artifact/3bRyryh7o8z9KDdaQ7TmqY.
const sectionBand: CSSProperties = { padding: '12px 20px', background: 'var(--float-surface-muted)', borderBottom: '1px solid var(--float-border)' }
const sectionTitle: CSSProperties = { fontSize: 12, fontWeight: 700, color: 'var(--float-primary)', textTransform: 'uppercase', letterSpacing: '0.06em' }
// A group's title sits in a gray bar, and its lines are plain text indented under it, so the two
// never read alike (Peter, 2026-12-04; mockup https://claude.ai/artifact/YYt9YL9HqiUGAPYeU2Yz4y).
const groupBar: CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, background: 'var(--float-surface-sunken)', borderRadius: 'var(--float-radius-sm)', padding: '8px 12px' }
const groupTitle: CSSProperties = { fontSize: 14, fontWeight: 700, color: 'var(--float-text-strong)' }
// Plain rows with a line between them, not cards inside the card (Peter, 2026-12-03).
// Mockup: https://claude.ai/artifact/PDG74t1uvKiZfuxyPapMx6
const row: CSSProperties = { padding: '10px 0', borderBottom: '1px solid var(--float-border)', display: 'flex', flexDirection: 'column', gap: 4 }
const rowTitle: CSSProperties = { flex: 1, fontSize: 14, fontWeight: 400, color: 'var(--float-text)' }
const field: CSSProperties = { fontFamily: 'inherit', fontSize: 12, padding: '6px 8px', border: '1px solid var(--float-border)', borderRadius: 6, boxSizing: 'border-box', color: 'var(--float-text)', background: 'var(--float-surface)' }
const hint: CSSProperties = { fontSize: 12, color: 'var(--float-text-hint)', margin: 0 }
const removeBtn: CSSProperties = { background: 'none', border: 'none', color: 'var(--float-text-hint)', cursor: 'pointer', fontSize: 14, padding: '0 2px' }
const linkBtn: CSSProperties = { background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', fontSize: 12, fontWeight: 600, color: 'var(--float-primary)' }

// White, so it stands out on the gray group bar.
const notSetUpPill: CSSProperties = { ...pill('none'), background: 'var(--float-surface)' }
const errText = (e: unknown) => (e as { response?: { data?: { detail?: string } } } | null)?.response?.data?.detail ?? "That didn't save. Try again."

const CANNOT_SHARE = 'Every line needs text, and every exposure has to be set up'

/** A line with nothing written on it yet. */
const isBlank = (i: ItemIn) =>
  (i.kind === 'parent_instruction' || i.kind === 'reward' || (i.kind === 'tool' && !i.tool_id)) && !(i.text ?? '').trim()

/** A tool's or strategy's page in the Library. A new tab, so an unsaved edit is not lost.
 *  Mockup agreed with Peter 2026-11-30: https://claude.ai/artifact/EGS1hueu6JwBK3N39pvHtd */
function LibraryLink({ page, children }: { page: ToolPage; children: ReactNode }) {
  return (
    <a href={`/education/tools/${page.id}`} target="_blank" rel="noopener"
      style={{ color: 'var(--float-primary)', textDecoration: 'underline', textUnderlineOffset: '3px' }}>
      {children}
    </a>
  )
}

/** The published page a line comes from. One unpublished since has nothing to open. */
const pageOf = (toolId: string | null | undefined, pages: ToolPage[]) => pages.find(p => p.id === toolId)

// ── The view: the plan as it was set up ──────────────────────────────────────
// The same sections and groups as the edit view, with nothing to tick, record or answer: the plan is
// for setting up and sharing, and how it went is on the Progress tab (Peter, 2026-12-03).
// Mockup: https://claude.ai/artifact/XHKJTi5y1b5VdQ2mA3t6My

/** "Thu, Sat": the days an exposure is scheduled on, inside the plan's dates. */
function daysOn(rungId: string, experiments: PlannedExperiment[], startsOn: string, endsOn: string) {
  const days = [...new Set(pendingOn(rungId, experiments).map(e => e.scheduled_date).filter((x): x is string => !!x)
    .map(x => localDay(x)).filter(x => x >= startsOn && x <= endsOn))].sort()
  return days.map(x => new Date(`${x}T00:00:00`).toLocaleDateString('en-US', { weekday: 'short' })).join(', ')
}

const aside: CSSProperties = { fontSize: 12, color: 'var(--float-text-secondary)', whiteSpace: 'nowrap' }
const grayLine: CSSProperties = { fontSize: 12.5, color: 'var(--float-text-secondary)' }
const nothingYet = <p style={{ margin: 0, padding: '10px 0', fontSize: 13, color: 'var(--float-text-hint)' }}>Nothing added yet.</p>

/** One line as it reads on the plan: its words, what sits beside them, and the gray lines below. */
function ViewRow({ title, side, below, icon }: { title: ReactNode; side?: ReactNode; below?: ReactNode[]; icon?: ReactNode }) {
  const lines = <>
    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
      <span style={rowTitle}>{title}</span>
      {side}
    </div>
    {below?.filter(Boolean).map((b, n) => <span key={n} style={grayLine}>{b}</span>)}
  </>
  if (!icon) return <div style={row}>{lines}</div>
  return (
    <div style={{ ...row, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      {icon}
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>{lines}</div>
    </div>
  )
}

/** The plan's sections, read only. Shared by the card and its printed copy. */
function PlanBody({ childName, plan, pages, experiments, print }: {
  childName: string; plan: ActionPlan; pages: ToolPage[]; experiments: PlannedExperiment[]; print?: boolean
}) {
  const of = (match: (i: ActionPlanItem) => boolean) => plan.items.filter(match)
  const words = (i: ActionPlanItem) => i.label || <span style={{ fontWeight: 400, color: 'var(--float-text-hint)' }}>Blank line</span>
  const note = (i: ActionPlanItem) => i.note?.trim() ? `Note: ${i.note}` : null
  const lines = (items: ActionPlanItem[], render: (i: ActionPlanItem) => ReactNode) =>
    items.length ? <Lines>{items.map(render)}</Lines> : nothingYet
  // The Library page it comes from, then what it is, on one gray line, as in the edit view.
  const toolRow = (i: ActionPlanItem) => {
    const page = pageOf(i.tool_id, pages)
    const from = page ? <LibraryLink page={page}>{page.name}</LibraryLink> : i.tool_name
    const summary = i.example_how_used || (!i.tool_name ? i.tool_summary : null)
    return <ViewRow key={i.id} title={words(i)} icon={<ToolIcon icon={i.tool_icon} tone={toneOf(i)} />}
      below={[(from || summary) && <>{from}{from && summary && ' · '}{summary}</>, note(i)]} />
  }
  const exposures = of(i => i.kind === 'exposure')
  const notSetUp = plan.state === 'draft' && exposures.some(i => i.avoidance_behavior_id && !setUpOn(i.avoidance_behavior_id, experiments))
  return <>
    <Section label={`${childName}'s work`} who="child" first print={print}>
      <Group label="Exposures" status={notSetUp && <span style={notSetUpPill}>Not set up</span>}>
        {lines(exposures, i => {
          const days = i.avoidance_behavior_id ? daysOn(i.avoidance_behavior_id, experiments, plan.starts_on, plan.ends_on) : ''
          return <ViewRow key={i.id} title={words(i)} below={[note(i)]}
            side={<>{days && <span style={aside}>{days}</span>}<DTBadge value={i.fear_level} label="Fear Level" /></>} />
        })}
      </Group>
      <Group label="Tools and strategies">{lines(of(i => i.kind === 'tool' && !i.parent_only), toolRow)}</Group>
    </Section>
    <Section label="Parent work" who="parent" print={print}>
      <Group label="Accommodations">
        {lines(of(i => i.kind === 'accommodation'), i => <ViewRow key={i.id} title={words(i)} below={[note(i)]} />)}
      </Group>
      <Group label="Tools and strategies">{lines(of(i => i.kind === 'tool' && !!i.parent_only), toolRow)}</Group>
      <Group label={`How to support ${childName}`}>
        {lines(of(i => i.kind === 'parent_instruction'), i => (
          <ViewRow key={i.id} title={words(i)} below={[note(i)]} side={i.share_with_child && <span style={aside}>{childName} sees this too</span>} />
        ))}
      </Group>
    </Section>
    <Section label="Rewards" print={print}>
      {lines(of(i => i.kind === 'reward'), i => (
        <ViewRow key={i.id} title={words(i)} side={i.reward_for && <span style={aside}>For {i.reward_for}</span>} />
      ))}
    </Section>
  </>
}

/** The printed copy: the child's name, the dates, the plan, and when it was printed. Only shown
 *  while printing (index.css, .plan-print), so the rest of the page is left off the PDF. Its layout
 *  copies the monitoring report's (MonitoringReportPage.tsx). */
function PrintedPlan(props: { childName: string; plan: ActionPlan; pages: ToolPage[]; experiments: PlannedExperiment[] }) {
  return createPortal(
    <div className="plan-print">
      <h1 style={{ fontSize: 20, fontWeight: 700, margin: '0 0 4px', color: 'var(--float-text-strong)' }}>{props.childName}</h1>
      <h2 style={{ fontSize: 16, fontWeight: 500, margin: '0 0 24px', color: 'var(--float-text-secondary)' }}>Action plan · {range(props.plan)}</h2>
      <PlanBody {...props} print />
      <p style={{ margin: '24px 0 0', paddingTop: 12, borderTop: '1px solid var(--float-border)', fontSize: 12, color: 'var(--float-text-hint)' }}>
        Generated by Float &middot; {new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}
      </p>
    </div>,
    document.body,
  )
}

export function PlanView({ patientId, childName, plan, onEdit, onNew, newDisabled, newTitle, onShare, sharing, shareError, onDeleted, inFamilyApps }: {
  patientId: string; childName: string; plan: ActionPlan; onEdit?: () => void; onNew?: () => void
  newDisabled?: boolean; newTitle?: string
  /** A draft's Share with family. docs/plans/action-plan-drafts.md */
  onShare?: () => void; sharing?: boolean; shareError?: unknown
  onDeleted?: () => void
  /** The plan the family's apps show now, which can be one that has ended. */
  inFamilyApps?: boolean
}) {
  const qc = useQueryClient()
  // Deleting: behind ⋯ like a session note's Delete, then asks in place like a rung's Remove.
  // Mockup agreed with Peter 2026-11-30: https://claude.ai/artifact/EGS1hueu6JwBK3N39pvHtd
  const [menuOpen, setMenuOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const deleteMut = useMutation({
    mutationFn: () => deleteActionPlan(plan.id),
    // Taken off the screen here, not by the refetch, which can fail after the delete has worked.
    onSuccess: async () => {
      await qc.cancelQueries({ queryKey: ['action-plans', patientId] })
      qc.setQueryData<ActionPlan[]>(['action-plans', patientId], old => old?.filter(p => p.id !== plan.id))
      onDeleted?.()
      qc.invalidateQueries({ queryKey: ['action-plans', patientId] })
    },
  })
  // Print / Save PDF: the printed copy is on the page only while the browser prints.
  const [printing, setPrinting] = useState(false)
  useEffect(() => {
    if (!printing) return
    const done = () => { document.body.classList.remove('printing-plan'); setPrinting(false) }
    document.body.classList.add('printing-plan')
    window.addEventListener('afterprint', done)
    window.print()
    return () => { window.removeEventListener('afterprint', done); document.body.classList.remove('printing-plan') }
  }, [printing])

  const closed = plan.state === 'closed'
  const draft = plan.state === 'draft'
  const { data: experiments = [] } = useQuery({ queryKey: ['experiments', patientId], queryFn: () => getPatientExperiments(patientId) })
  const { data: pages = [] } = useQuery({ queryKey: ['tools'], queryFn: listTools, enabled: plan.items.some(i => !!i.tool_id) })
  const unready = draft ? plan.items.filter(i => i.kind === 'exposure' && i.avoidance_behavior_id && !setUpOn(i.avoidance_behavior_id, experiments)) : []

  // The same check the server makes when sharing (_share in action_plan_service.py).
  const missing = (i: ActionPlanItem) => isBlank(i)
    || (i.kind === 'exposure' && !i.avoidance_behavior_id) || (i.kind === 'accommodation' && !i.accommodation_behavior_id)
  const canShare = !sharing && plan.items.length > 0 && unready.length === 0 && !plan.items.some(missing)

  return (
    <div style={{ ...card, overflow: 'hidden' }}>
      <div style={cardHeader}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span className="text-sm font-semibold text-slate-700">Action plan</span>
          <span style={{ fontSize: 12, color: 'var(--float-border-strong)' }}>&middot;</span>
          <span style={{ fontSize: 13, color: 'var(--float-text-secondary)' }}>{range(plan)}</span>
          {draft
            ? <span style={pill('warn')}>Draft · not shared</span>
            : <span style={pill(closed ? 'none' : 'ready')}>{closed ? 'Closed' : plan.state === 'upcoming' ? 'Starts soon' : 'Current'}</span>}
          {unready.length > 0 && <span style={{ fontSize: 12, color: 'var(--float-text-secondary)' }}>Set up exposures to share.</span>}
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {onEdit && !closed && <button onClick={onEdit} disabled={deleteMut.isPending} style={btn('secondary', 'sm')}>Edit</button>}
          {onShare && <button onClick={onShare} disabled={!canShare || deleteMut.isPending} title={!sharing && !canShare ? CANNOT_SHARE : undefined}
            style={{ ...btn('primary', 'sm'), opacity: canShare ? 1 : 0.45 }}>{sharing ? 'Sharing…' : 'Share with family'}</button>}
          {onNew && <button onClick={onNew} disabled={newDisabled || deleteMut.isPending} title={newTitle} style={{ ...btn('primary', 'sm'), opacity: newDisabled ? 0.45 : 1 }}>+ New action plan</button>}
          <div style={{ position: 'relative' }}>
            <button aria-label="More actions" aria-haspopup="menu" aria-expanded={menuOpen} disabled={sharing || deleteMut.isPending} onClick={() => setMenuOpen(o => !o)} style={iconBtn('sm')}>⋯</button>
            {menuOpen && <>
              <div onClick={() => setMenuOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 10 }} />
              <div style={{ ...menuPanel, zIndex: 11 }} role="menu">
                <button role="menuitem" style={menuItem()} onClick={() => { setMenuOpen(false); setPrinting(true) }}>Print / Save PDF</button>
                <button role="menuitem" style={menuItem(true)} onClick={() => { setMenuOpen(false); setConfirmDelete(true) }}>Delete action plan</button>
              </div>
            </>}
          </div>
        </div>
      </div>
      {confirmDelete && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '10px 20px', borderBottom: '1px solid var(--float-border)' }}>
          <span style={{ flex: '1 1 240px', fontSize: 13, color: 'var(--float-text)' }}>
            {draft ? 'Delete this draft?' : inFamilyApps
              ? "Delete this plan? It leaves the family's apps, and its ticks, answers and notes are deleted. Recorded exposures are kept."
              : plan.state === 'upcoming' ? "Delete this plan? The family can't see it yet."
              : 'Delete this plan? Its ticks, answers and notes are deleted. Recorded exposures are kept.'}
          </span>
          <button onClick={() => deleteMut.mutate()} disabled={deleteMut.isPending || sharing} style={btn('danger', 'sm')}>{deleteMut.isPending ? 'Deleting…' : 'Yes, delete'}</button>
          <button onClick={() => { deleteMut.reset(); setConfirmDelete(false) }} disabled={deleteMut.isPending} style={btn('quiet', 'sm')}>Cancel</button>
          {deleteMut.isError && <p role="alert" style={{ flexBasis: '100%', margin: 0, fontSize: 13, color: 'var(--float-danger)' }}>That didn't delete. Try again.</p>}
        </div>
      )}
      <PlanBody childName={childName} plan={plan} pages={pages} experiments={experiments} />
      {!!shareError && (
        <p role="alert" style={{ margin: 0, padding: '0 20px 20px', fontSize: 13, color: 'var(--float-danger)' }}>{errText(shareError)}</p>
      )}
      {printing && <PrintedPlan childName={childName} plan={plan} pages={pages} experiments={experiments} />}
    </div>
  )
}

// ── The edit view: Save sends the whole plan ─────────────────────────────────

/** A line being edited. `label` and the display fields are for showing it; the rest is what is saved. */
type Draft = ItemIn & { key: string; label: string; tool_name?: string | null; summary?: string | null; fear_level?: number | null; icon?: string | null }

let nextKey = 0
const newKey = () => `new-${nextKey++}`

function draftsFrom(plan: ActionPlan | null): Draft[] {
  return (plan?.items ?? []).map(i => ({
    key: i.id, id: i.id, kind: i.kind, label: i.label,
    avoidance_behavior_id: i.avoidance_behavior_id, accommodation_behavior_id: i.accommodation_behavior_id,
    tool_id: i.tool_id, tool_example_id: i.tool_example_id, text: i.text ?? null, reward_for: i.reward_for,
    note: i.note, share_with_child: i.share_with_child, parent_only: i.parent_only,
    tool_name: i.tool_name, summary: i.example_how_used || (!i.tool_name ? i.tool_summary : null), fear_level: i.fear_level,
    icon: i.tool_icon,
  }))
}

/** Every rung not on the plan yet, easiest first, each with Add. An exposure is set up afterward,
 *  with Set up and schedule (Peter, 2026-12-03). */
function AddExposure({ patientId, onAdd, onClose, usedRungIds }: {
  patientId: string; onAdd: (rung: AvoidanceBehavior) => void; onClose: () => void; usedRungIds: Set<string>
}) {
  const { data: tp } = useQuery({ queryKey: ['plan', patientId], queryFn: () => getTreatmentPlan(patientId) })
  const planId = tp?.id
  const { data: rungs = [] } = useQuery({ queryKey: ['plan-rungs', planId], queryFn: () => getPlanRungs(planId!), enabled: !!planId })
  const steps = rungs.filter(r => !usedRungIds.has(r.id))
    .sort((a, b) => (a.distress_thermometer_when_refraining ?? 99) - (b.distress_thermometer_when_refraining ?? 99))

  return (
    <div style={{ marginTop: 8, border: '1px solid var(--float-primary)', borderRadius: 'var(--float-radius-card)', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center' }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--float-primary)' }}>Add an exposure</span>
        <button onClick={onClose} style={{ ...btn('quiet', 'sm'), marginLeft: 'auto' }}>Cancel</button>
      </div>
      {rungs.length === 0 && <p style={hint}>The ladder has no rungs yet.</p>}
      {rungs.length > 0 && steps.length === 0 && <p style={hint}>Every rung on the ladder is already on the plan.</p>}
      {steps.map(r => (
        <div key={r.id} style={{ border: '1px solid var(--float-border)', borderRadius: 10, padding: '8px 12px', display: 'flex', alignItems: 'center', gap: 10 }}>
          <span title="Fear Level" style={{ width: 28, textAlign: 'center', fontSize: 13, fontWeight: 700, color: 'var(--float-text)' }}>{r.distress_thermometer_when_refraining ?? '–'}</span>
          <span style={{ flex: 1, fontSize: 13.5, fontWeight: 600, color: 'var(--float-text)' }}>{r.name}</span>
          <button onClick={() => onAdd(r)} style={btn('primary', 'sm')}>Add</button>
        </div>
      ))}
    </div>
  )
}

/** One "+ Add" button that opens the Library's pages as a grid of tiles, each its icon and name,
 *  then "Write your own" at the bottom. A page with examples opens them, with its own "Write your own".
 *  (Peter, 2026-12-03; tiles 2026-12-11, mockup https://claude.ai/artifact/GyTMmWeH5D73FZFTLW19px) */
function ToolAdder({ pages, onAdd, parentOnly }: { pages: ToolPage[]; parentOnly: boolean; onAdd: (d: Draft) => void }) {
  const [open, setOpen] = useState(false)
  const [page, setPage] = useState<ToolPage | null>(null)
  const [own, setOwn] = useState('')
  const title = parentOnly ? 'Add a strategy' : 'Add a tool or strategy'
  const tone = parentOnly ? 'parent' : 'child'
  const close = () => { setOpen(false); setPage(null); setOwn('') }
  // The side it was added on, not the page's audience: a page for both can go on either side.
  const fromPage = (p: ToolPage, label: string, extra: Partial<Draft>) =>
    onAdd({ key: newKey(), kind: 'tool', tool_id: p.id, label, tool_name: label !== p.name ? p.name : null, parent_only: parentOnly, icon: p.icon, ...extra })
  if (!open) return <div><button onClick={() => setOpen(true)} style={btn('secondary', 'sm')}>+ {title}</button></div>

  const example = (key: string, name: string, sub: string | null | undefined, pick: () => void) => (
    <div key={key} style={{ border: '1px solid var(--float-border)', borderRadius: 10, padding: '8px 12px', display: 'flex', alignItems: 'center', gap: 10 }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--float-text)' }}>{name}</div>
        {sub && <div style={{ fontSize: 12, color: 'var(--float-text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{sub}</div>}
      </div>
      <button aria-label={`Add ${name}`} onClick={pick} style={btn('primary', 'sm')}>Add</button>
    </div>
  )
  const addOwn = () => {
    const v = own.trim()
    if (!v) return
    if (page) fromPage(page, v, { text: v })
    else onAdd({ key: newKey(), kind: 'tool', text: v, label: v, parent_only: parentOnly })
    close()
  }
  return (
    <div style={{ border: '1px solid var(--float-primary)', borderRadius: 'var(--float-radius-card)', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--float-primary)' }}>{page ? page.name : title}</span>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 4 }}>
          {page && <button onClick={() => { setPage(null); setOwn('') }} style={btn('quiet', 'sm')}>Back</button>}
          <button onClick={close} style={btn('quiet', 'sm')}>Cancel</button>
        </div>
      </div>
      {page
        ? <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {page.examples.map(ex => example(ex.id, ex.name, ex.how_used, () => { fromPage(page, ex.name, { tool_example_id: ex.id, summary: ex.how_used }); close() }))}
          </div>
        : pages.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {pages.map(p => (
              <button key={p.id} aria-label={`Add ${p.name}`} title={p.summary ?? undefined}
                onClick={() => { if (p.examples.length) { setPage(p); setOwn('') } else { fromPage(p, p.name, { summary: p.summary }); close() } }}
                style={{ width: 124, height: 96, border: '1px solid var(--float-border)', borderRadius: 10, background: 'var(--float-surface)', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 8, fontFamily: 'inherit' }}>
                <ToolIcon icon={p.icon} tone={tone} size={40} glyph={22} radius={10} />
                <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--float-text)', textAlign: 'center', lineHeight: 1.2 }}>{p.name}</span>
              </button>
            ))}
          </div>
        )}
      <div style={{ display: 'flex', gap: 8 }}>
        <input aria-label={page ? `Your own from ${page.name}` : parentOnly ? 'Write your own strategy' : 'Write your own tool or strategy'} value={own} placeholder="Write your own"
          onChange={e => setOwn(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') addOwn() }} style={{ ...field, flex: 1, fontSize: 13 }} />
        <button disabled={!own.trim()} onClick={addOwn} style={btn('secondary', 'sm')}>Add</button>
      </div>
    </div>
  )
}

/** A section of the plan. The child's work is the child's purple and the parent's the parent's teal,
 *  the colors the session notes use for them (participantColors.ts). Rewards keep the plain band. */
function Section({ label, who, children, first, print }: { label: string; who?: 'child' | 'parent'; children: ReactNode; first?: boolean; print?: boolean }) {
  const tone = who ? participantColors(who) : null
  // On paper the band is a colored rule, not a fill, so it prints without background colors.
  const band: CSSProperties = print
    ? { padding: '8px 0', borderBottom: `2px solid ${tone?.bg ?? 'var(--float-border)'}` }
    : { ...sectionBand, ...(tone ? { background: tone.bg } : {}), ...(first ? {} : { borderTop: '1px solid var(--float-border)' }) }
  return (
    <section style={print ? { breakInside: 'avoid-page' } : undefined}>
      <div style={band}>
        <span style={{ ...sectionTitle, ...(tone ? { color: tone.text } : {}) }}>{label}</span>
      </div>
      <div style={{ padding: print ? '14px 0 24px' : 20, display: 'flex', flexDirection: 'column', gap: print ? 18 : 28 }}>{children}</div>
    </section>
  )
}

/** A named group in a section: its title, its lines, then the controls that add to it. */
function Group({ label, status, children }: { label: string; status?: ReactNode; children: ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={groupBar}><span style={groupTitle}>{label}</span>{status}</div>
      <div style={{ paddingLeft: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>{children}</div>
    </div>
  )
}

/** The lines in a group, or nothing when there are none, so an empty group has no extra gap. */
function Lines({ children }: { children: ReactNode[] }) {
  return children.length ? <div>{children}</div> : null
}

/** Text that reads as text, and turns into a box when clicked. */
function EditableText({ value, label, placeholder, onChange, small }: {
  value: string; label: string; placeholder?: string; onChange: (v: string) => void; small?: boolean
}) {
  const [editing, setEditing] = useState(false)
  const look: CSSProperties = small
    ? { fontSize: 12, fontWeight: 400, color: 'var(--float-text-secondary)' }
    : { fontSize: 14, fontWeight: 400, color: 'var(--float-text)' }
  if (editing) {
    return <input aria-label={label} autoFocus value={value} placeholder={placeholder} onChange={e => onChange(e.target.value)}
      onBlur={() => setEditing(false)} onKeyDown={e => { if (e.key === 'Enter' || e.key === 'Escape') setEditing(false) }}
      style={{ ...field, ...look, width: '100%', padding: '4px 8px' }} />
  }
  return (
    <button onClick={() => setEditing(true)} aria-label={`${label}: ${value || placeholder || ''}`} title="Click to change it"
      style={{ ...look, background: 'none', border: 'none', padding: 0, margin: 0, fontFamily: 'inherit', textAlign: 'left', cursor: 'text', ...(value.trim() ? {} : { color: 'var(--float-text-hint)', fontWeight: 400 }) }}>
      {value.trim() ? value : placeholder}
    </button>
  )
}

/** The × on a line. It asks first, in place, as removing a rung on the ladder does (FlatLadder.tsx):
 *  the × sat one stray click from taking a line out (Peter, 2026-12-04). */
function RemoveLine({ label, onRemove }: { label: string; onRemove: () => void }) {
  const [asking, setAsking] = useState(false)
  if (!asking) return <button aria-label={`Remove ${label}`} title="Remove" onClick={() => setAsking(true)} style={removeBtn}>×</button>
  return (
    <span style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0, whiteSpace: 'nowrap' }}>
      <span style={{ fontSize: 11, color: 'var(--float-text-secondary)' }}>Remove?</span>
      <button onClick={onRemove} style={btn('danger', 'sm')}>Yes, remove</button>
      <button onClick={() => setAsking(false)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', fontSize: 11, color: 'var(--float-text-secondary)' }}>Cancel</button>
    </span>
  )
}

/** One line on the plan: what it is, what sits beside it, and its note. The note is a "+ Note" link
 *  until there is one; then it is one gray line, clicked to change. */
function LineRow({ title, aside, below, note, onNote, remove, forParent, icon }: {
  title: ReactNode; aside?: ReactNode; below?: ReactNode; note?: string | null; onNote?: (v: string) => void; remove: ReactNode
  /** A tool's icon, before its wording. */
  icon?: ReactNode
  /** A line in Parent work: its note is for the parent (Peter, 2026-12-04). */
  forParent?: boolean
}) {
  const [noting, setNoting] = useState(false)
  const hasNote = !!(note ?? '').trim()
  return (
    <div style={row}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        {icon}
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>{title}{icon && below}</div>
        {aside}
        {onNote && !hasNote && !noting && <button onClick={() => setNoting(true)} style={linkBtn}>+ Note</button>}
        {/* Set apart from + Note, so a click meant for one does not land on the other (Peter, 2026-12-04). */}
        <span style={{ marginLeft: 24, display: 'flex' }}>{remove}</span>
      </div>
      {!icon && below}
      {onNote && (noting
        ? <input aria-label={`Note for the ${forParent ? 'parent' : 'patient'}`} autoFocus value={note ?? ''} placeholder={`Add a note for the ${forParent ? 'parent' : 'patient'}`} style={{ ...field, marginRight: 40 }}
            onChange={e => onNote(e.target.value)} onBlur={() => setNoting(false)} onKeyDown={e => { if (e.key === 'Enter' || e.key === 'Escape') setNoting(false) }} />
        : hasNote && (
          <button onClick={() => setNoting(true)} title="Click to change it"
            style={{ background: 'none', border: 'none', padding: 0, fontFamily: 'inherit', textAlign: 'left', cursor: 'text', fontSize: 12.5, color: 'var(--float-text-secondary)' }}>
            Note: {note}
          </button>
        ))}
    </div>
  )
}

/** A "+ Add …" button that opens the controls for adding, with a Cancel. */
function Adder({ label, children }: { label: string; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false)
  if (!open) return <div><button onClick={() => setOpen(true)} style={btn('secondary', 'sm')}>{label}</button></div>
  const close = () => setOpen(false)
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
      {children(close)}
      <button onClick={close} style={btn('quiet', 'sm')}>Cancel</button>
    </div>
  )
}

export function PlanEditor({ patientId, childName, plan, saving, error, onSave, onCancel }: {
  patientId: string; childName: string; plan: ActionPlan | null; saving: boolean; error: unknown
  onSave: (body: PlanIn) => void; onCancel: () => void
}) {
  // A new plan or a draft saves as a draft; it is shared from its card. A shared plan just saves.
  const isDraft = !plan || plan.state === 'draft'
  const qc = useQueryClient()
  const [startsOn, setStartsOn] = useState(() => plan?.starts_on ?? localDay(new Date()))
  const [endsOn, setEndsOn] = useState(() => plan?.ends_on ?? localDay(new Date(Date.now() + 7 * 86400000)))
  const [items, setItems] = useState<Draft[]>(() => draftsFrom(plan))
  const [addingExposure, setAddingExposure] = useState(false)
  const [instruction, setInstruction] = useState('')
  const [reward, setReward] = useState({ text: '', reward_for: '' })
  const { data: tp } = useQuery({ queryKey: ['plan', patientId], queryFn: () => getTreatmentPlan(patientId) })
  const { data: accommodations = [] } = useQuery({ queryKey: ['accommodations', tp?.id], queryFn: () => listAccommodations(tp!.id), enabled: !!tp?.id })
  const { data: tools = [] } = useQuery({ queryKey: ['tools'], queryFn: listTools })
  const { data: experiments = [] } = useQuery({ queryKey: ['experiments', patientId], queryFn: () => getPatientExperiments(patientId) })
  const [settingUp, setSettingUp] = useState(false)

  const add = (d: Draft) => setItems(prev => [...prev, d])
  const patch = (k: string, p: Partial<Draft>) => setItems(prev => prev.map(i => (i.key === k ? { ...i, ...p } : i)))
  const remove = (k: string) => setItems(prev => prev.filter(i => i.key !== k))
  const of = (match: (i: Draft) => boolean) => items.filter(match)
  const usedRungs = new Set(items.filter(i => i.kind === 'exposure').map(i => i.avoidance_behavior_id).filter((x): x is string => !!x))
  // Counted per side: a page for both, used on the child's side, can still go on the parent's.
  const canAdd = (t: ToolPage, parentSide: boolean) =>
    t.examples.length > 0 || !items.some(i => i.kind === 'tool' && i.tool_id === t.id && !!i.parent_only === parentSide)
  const accChoices = accommodations.filter(a => !items.some(i => i.accommodation_behavior_id === a.id))
  const badDates = endsOn < startsOn
  const emptyText = items.some(isBlank)
  const exposures = items.filter(d => d.kind === 'exposure' && !!d.avoidance_behavior_id)
  const notSetUp = (d: Draft) => !setUpOn(d.avoidance_behavior_id!, experiments)
  // A draft saves as it is. A shared plan's new exposures must be set up first: the family sees
  // each save straight away. One the child has done since keeps its place (the server's rule too).
  const canSave = !saving && !badDates && (isDraft || (items.length > 0 && !emptyText && !exposures.some(d => !d.id && notSetUp(d))))
  /** "Thu, Sat": the days it is scheduled on, inside the plan. */
  const daysOf = (rungId: string) => daysOn(rungId, experiments, startsOn, endsOn)

  const removeX = (d: Draft) => <RemoveLine label={d.label} onRemove={() => remove(d.key)} />
  const onNote = (d: Draft) => (v: string) => patch(d.key, { note: v })
  // Rewording keeps the line's link; an example reworded becomes this plan's own words.
  const wording = (d: Draft) => (
    <EditableText label="Wording on this plan" value={d.label}
      onChange={v => patch(d.key, { label: v, text: v, tool_example_id: d.kind === 'tool' ? null : d.tool_example_id })} />
  )
  // The Library page it comes from, then what it is, on one gray line.
  const toolRow = (d: Draft) => {
    const page = pageOf(d.tool_id, tools)
    const from = page ? <LibraryLink page={page}>{page.name}</LibraryLink> : d.tool_name
    return (
      <LineRow key={d.key} title={wording(d)} note={d.note} onNote={onNote(d)} remove={removeX(d)} forParent={!!d.parent_only}
        icon={<ToolIcon icon={d.icon} tone={toneOf(d)} />}
        below={(from || d.summary) && (
          <span style={{ fontSize: 12.5, color: 'var(--float-text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {from}{from && d.summary && ' · '}{d.summary}
          </span>
        )} />
    )
  }
  const body = (): ItemIn[] => items.map(d => ({
    id: d.id, kind: d.kind, avoidance_behavior_id: d.avoidance_behavior_id, accommodation_behavior_id: d.accommodation_behavior_id,
    tool_id: d.tool_id, tool_example_id: d.tool_example_id, text: d.text, reward_for: d.reward_for, note: d.note,
    share_with_child: d.share_with_child, parent_only: d.parent_only,
  }))

  return (
    <div style={{ ...card, overflow: 'hidden' }}>
      <div style={cardHeader}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span className="text-sm font-semibold text-slate-700">Action plan</span>
          {isDraft
            ? <span style={pill('warn')}>Draft · not shared</span>
            : <span style={pill('ready')}>{plan.state === 'upcoming' ? 'Starts soon' : 'Current'}</span>}
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'var(--float-text-secondary)' }}>
            From <input type="date" value={startsOn} onChange={e => setStartsOn(e.target.value)} style={{ ...field, padding: '3px 6px' }} />
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'var(--float-text-secondary)' }}>
            to <input type="date" value={endsOn} onChange={e => setEndsOn(e.target.value)} style={{ ...field, padding: '3px 6px' }} />
          </label>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={onCancel} style={btn('quiet', 'sm')}>Cancel</button>
          <button disabled={!canSave} title={!isDraft && !canSave && !saving ? CANNOT_SHARE : undefined}
            onClick={() => onSave({ starts_on: startsOn, ends_on: endsOn, items: body(), draft: isDraft })}
            style={{ ...btn('primary', 'sm'), opacity: canSave ? 1 : 0.45 }}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>

      <Section label={`${childName}'s work`} who="child" first>
        {/* One status for the group and one button below it; nothing beside each exposure (Peter,
            2026-12-03). docs/plans/action-plan-scheduling.md */}
        <Group label="Exposures" status={exposures.some(notSetUp) && <span style={notSetUpPill}>Not set up</span>}>
          <Lines>
            {of(i => i.kind === 'exposure').map(d => {
              const days = d.avoidance_behavior_id ? daysOf(d.avoidance_behavior_id) : ''
              return (
                <LineRow key={d.key} title={wording(d)} note={d.note} onNote={onNote(d)} remove={removeX(d)}
                  aside={<>
                    {days && <span style={{ fontSize: 12, color: 'var(--float-text-secondary)', whiteSpace: 'nowrap' }}>{days}</span>}
                    <DTBadge value={d.fear_level} label="Fear Level" />
                  </>} />
              )
            })}
          </Lines>
          {addingExposure
            ? <AddExposure patientId={patientId} usedRungIds={usedRungs} onClose={() => setAddingExposure(false)}
                onAdd={r => { add({ key: newKey(), kind: 'exposure', avoidance_behavior_id: r.id, label: r.name, fear_level: r.distress_thermometer_when_refraining }); setAddingExposure(false) }} />
            : <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button onClick={() => setAddingExposure(true)} style={btn('secondary', 'sm')}>+ Add an exposure</button>
                {exposures.length > 0 && <button onClick={() => setSettingUp(true)} disabled={badDates} style={{ ...btn('secondary', 'sm'), opacity: badDates ? 0.45 : 1 }}>Set up and schedule</button>}
              </div>}
        </Group>
        <Group label="Tools and strategies">
          <Lines>{of(i => i.kind === 'tool' && !i.parent_only).map(toolRow)}</Lines>
          <ToolAdder pages={tools.filter(t => t.audience !== 'parent' && canAdd(t, false))} parentOnly={false} onAdd={add} />
        </Group>
      </Section>

      <Section label="Parent work" who="parent">
        <Group label="Accommodations">
          <Lines>
            {of(i => i.kind === 'accommodation').map(d => (
              <LineRow key={d.key} title={<span style={rowTitle}>{d.label}</span>} note={d.note} onNote={onNote(d)} remove={removeX(d)} forParent />
            ))}
          </Lines>
          {accommodations.length === 0
            ? <p style={hint}>None yet. Add accommodations on the Accommodations sub-tab first.</p>
            : accChoices.length > 0 && (
              <select aria-label="Add an accommodation" value=""
                onChange={e => { const a = accChoices.find(x => x.id === e.target.value); if (a) add({ key: newKey(), kind: 'accommodation', accommodation_behavior_id: a.id, label: a.name }) }}
                style={{ ...btn('secondary', 'sm'), alignSelf: 'flex-start', paddingRight: 6 }}>
                <option value="">+ Add an accommodation</option>
                {accChoices.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            )}
        </Group>
        <Group label="Tools and strategies">
          <Lines>{of(i => i.kind === 'tool' && !!i.parent_only).map(toolRow)}</Lines>
          <ToolAdder pages={tools.filter(t => t.audience !== 'child' && canAdd(t, true))} parentOnly onAdd={add} />
        </Group>
        <Group label={`How to support ${childName}`}>
          <Lines>
            {of(i => i.kind === 'parent_instruction').map(d => (
              <LineRow key={d.key} note={d.note} onNote={onNote(d)} remove={removeX(d)} forParent
                title={<EditableText label={`How to support ${childName}`} value={d.text ?? ''} onChange={v => patch(d.key, { text: v, label: v })} />}
                aside={
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--float-text-secondary)', whiteSpace: 'nowrap' }}>
                    <input type="checkbox" checked={!!d.share_with_child} onChange={e => patch(d.key, { share_with_child: e.target.checked })} />
                    {childName} sees this too
                  </label>
                } />
            ))}
          </Lines>
          <Adder label="+ Add a line for the parent">{close => <>
            <input aria-label="Add a line for the parent" autoFocus value={instruction} placeholder="Add a line for the parent" style={{ ...field, flex: 1 }} onChange={e => setInstruction(e.target.value)} />
            <button disabled={!instruction.trim()} onClick={() => { add({ key: newKey(), kind: 'parent_instruction', text: instruction.trim(), label: instruction.trim() }); setInstruction(''); close() }} style={btn('secondary', 'sm')}>Add</button>
          </>}</Adder>
        </Group>
      </Section>

      <Section label="Rewards">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <Lines>
            {of(i => i.kind === 'reward').map(d => (
              <LineRow key={d.key} remove={removeX(d)}
                title={<EditableText label="Reward" value={d.text ?? ''} onChange={v => patch(d.key, { text: v, label: v })} />}
                aside={<EditableText small label="What it is for" placeholder="What it is for" value={d.reward_for ?? ''} onChange={v => patch(d.key, { reward_for: v })} />} />
            ))}
          </Lines>
          <Adder label="+ Add a reward">{close => <>
            <input aria-label="New reward" autoFocus value={reward.text} placeholder="The reward" style={{ ...field, flex: '1 1 200px' }} onChange={e => setReward({ ...reward, text: e.target.value })} />
            <input aria-label="What the new reward is for" value={reward.reward_for} placeholder="What it is for" style={{ ...field, flex: '1 1 200px' }} onChange={e => setReward({ ...reward, reward_for: e.target.value })} />
            <button disabled={!reward.text.trim()}
              onClick={() => { add({ key: newKey(), kind: 'reward', text: reward.text.trim(), reward_for: reward.reward_for.trim() || null, label: reward.text.trim() }); setReward({ text: '', reward_for: '' }); close() }}
              style={btn('secondary', 'sm')}>Add</button>
          </>}</Adder>
        </div>
      </Section>

      {(badDates || !!error) && (
        <div style={{ padding: '0 20px 20px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          {badDates && <p role="alert" style={{ margin: 0, fontSize: 13, color: 'var(--float-danger)' }}>The plan has to end after it starts.</p>}
          {!!error && <p role="alert" style={{ margin: 0, fontSize: 13, color: 'var(--float-danger)' }}>{errText(error)}</p>}
        </div>
      )}
      {settingUp && (
        <SetupAndSchedule patientId={patientId} childName={childName} startsOn={startsOn} endsOn={endsOn}
          exposures={exposures.map(d => ({ rungId: d.avoidance_behavior_id!, label: d.label }))}
          onClose={() => { setSettingUp(false); qc.invalidateQueries({ queryKey: ['experiments', patientId] }) }} />
      )}
    </div>
  )
}
