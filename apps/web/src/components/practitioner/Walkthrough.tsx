import { useState, type CSSProperties } from 'react'
import { PLACE_LABEL, type Flag, type Place, type Progress, type StepState } from '../../lib/walkthroughProgress'
import { findTarget, type Step, type Walkthrough as WalkthroughData } from '../../lib/walkthroughs'
import { btn, panelLabel } from '../ui/buttons'

/**
 * One "How this works" walkthrough, inside the guide's side panel. docs/plans/how-this-works.md
 *
 * "Show me" scrolls the step's control into view and makes it pulse. A step whose control is not
 * on the screen right now has no Show me.
 */

const label = { ...panelLabel, margin: '18px 0 6px' }
const para = { fontSize: '13px', lineHeight: 1.5, color: 'var(--float-text)', margin: 0 }
const PULSE_MS = 3600 // three pulses, index.css .float-show-me
const pulseTimers = new WeakMap<HTMLElement, number>()

/** The control itself, or the nearest box around it that does not cut its ring off. The Access
 *  buttons sit in a group with overflow: hidden, which would hide the ring entirely. */
function pulseBox(el: HTMLElement): HTMLElement {
  let box = el
  while (box.parentElement && getComputedStyle(box.parentElement).overflow === 'hidden') box = box.parentElement
  return box
}

const overlaps = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

function showMe(el: HTMLElement, panel: HTMLElement | null) {
  el.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
  const box = pulseBox(el)
  window.clearTimeout(pulseTimers.get(box))
  box.classList.remove('float-show-me')
  void box.offsetWidth // restart the animation if it is already running
  box.classList.add('float-show-me')
  // A control under the panel (on a narrow window) would pulse out of sight: fade the panel
  // until the pulse is over.
  const hidden = !!panel && overlaps(box.getBoundingClientRect(), panel.getBoundingClientRect())
  if (hidden) panel!.style.opacity = '0.12'
  pulseTimers.set(box, window.setTimeout(() => {
    box.classList.remove('float-show-me')
    if (hidden) panel!.style.opacity = ''
  }, PULSE_MS))
}

/** The "How this works" link: at the end of the patient page's tab bar, and above Access. */
export function HowThisWorksLink({ onClick, style }: { onClick: () => void; style?: CSSProperties }) {
  return (
    <button type="button" aria-haspopup="dialog" onClick={onClick}
      style={{ ...btn('quiet', 'sm'), textDecoration: 'underline', textUnderlineOffset: '3px', ...style }}>
      How this works
    </button>
  )
}

const mark = (size: number): CSSProperties => ({
  width: `${size}px`, height: `${size}px`, borderRadius: '50%', flexShrink: 0, boxSizing: 'border-box',
  display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700,
})
const doneMark: CSSProperties = { background: 'var(--float-primary)', color: 'var(--float-surface)' }

/** The two buttons that go with something missing: do it, or say this patient does not need it. */
function GoAndSkip({ go, skipKey, onGo, onSkip }: { go?: Place; skipKey?: string; onGo?: (p: Place) => void; onSkip: (key: string) => void }) {
  return <>
    {go && onGo && <button type="button" onClick={() => onGo(go)} style={btn('secondary', 'sm')}>{PLACE_LABEL[go]}</button>}
    {skipKey && <button type="button" onClick={() => onSkip(skipKey)} style={btn('quiet', 'sm')}>Not needed for this patient</button>}
  </>
}

/** The one line on a screen when something should come first. It never blocks anything. */
export function WalkthroughFlag({ flag, onGo, onSkip }: { flag: Flag; onGo: (p: Place) => void; onSkip: (key: string) => void }) {
  return (
    <div style={{
      display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '14px', padding: '8px 10px 8px 12px',
      background: 'var(--float-warning-bg)', border: '1px solid var(--float-warning-border)', borderRadius: 'var(--float-radius-control)',
    }}>
      <span style={{ flex: '1 1 200px', fontSize: '13px', color: 'var(--float-warning)' }}>{flag.text}</span>
      <GoAndSkip go={flag.go} skipKey={flag.skipKey} onGo={onGo} onSkip={onSkip} />
    </div>
  )
}

/** A step's explanation. Finished steps fold theirs away, one click from coming back. */
function StepText({ step, state, next, target }: { step: Step; state?: StepState; next: boolean; target: HTMLElement | null }) {
  const [openDone, setOpenDone] = useState(false)
  const title = { fontSize: '13px', fontWeight: 600, color: 'var(--float-text-strong)' }
  const shown = !state?.done || openDone
  return (
    <span style={{ flex: 1 }}>
      <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        {state?.done
          ? <button type="button" aria-expanded={openDone} onClick={() => setOpenDone(o => !o)}
              style={{ ...title, fontFamily: 'inherit', textAlign: 'left', background: 'none', border: 0, padding: 0, cursor: 'pointer' }}>
              {step.title}<span className="sr-only"> (done)</span>
            </button>
          : <span style={title}>{step.title}</span>}
        {next && <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--float-surface)', background: 'var(--float-primary)', borderRadius: 'var(--float-radius-pill)', padding: '1px 8px' }}>Next</span>}
      </span>
      {state?.status && <span style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--float-primary)', marginTop: '2px' }}>{state.status}</span>}
      {shown && <span style={{ display: 'block', fontSize: '13px', lineHeight: 1.5, color: 'var(--float-text-secondary)', marginTop: '2px' }}>{step.body}</span>}
      {shown && target && (
        <button type="button" onClick={e => showMe(target, e.currentTarget.closest<HTMLElement>('[role="dialog"]'))} style={btn('secondary', 'sm', { marginTop: '6px' })}>
          Show me
        </button>
      )}
    </span>
  )
}

export default function Walkthrough({ walkthrough, open, progress, onGo, onTick }: {
  walkthrough: WalkthroughData
  /** Whether the panel is showing; which controls are on screen is checked as it opens. */
  open: boolean
  /** Where this patient is. null: not known, so nothing is called done or missing. */
  progress: Progress | null
  onGo?: (place: Place) => void
  onTick: (key: string, value: boolean) => void
}) {
  const targets = open ? walkthrough.steps.map(s => (s.show ? findTarget(s.show) : null)) : []
  const { skipKey, skipped } = progress ?? {}

  return (
    <div>
      <div style={{ ...label, marginTop: '4px' }}>Before you start</div>
      {!progress || progress.before.length === 0 ? <p style={para}>{walkthrough.before}</p> : <>
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {progress.before.map(b => (
            <li key={b.title} style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', padding: '6px 0' }}>
              <span aria-hidden="true" style={{ ...mark(18), marginTop: '1px', fontSize: '11px', ...(b.done ? doneMark : { border: '2px solid var(--float-primary)' }) }}>{b.done ? '✓' : ''}</span>
              <span style={{ flex: 1 }}>
                <span style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--float-text)' }}>{b.title}<span className="sr-only">{b.done ? ' (done)' : ' (to do)'}</span></span>
                <span style={{ display: 'block', fontSize: '12px', color: 'var(--float-text-secondary)' }}>{b.detail}</span>
              </span>
            </li>
          ))}
        </ul>
        {skipKey && skipped ? (
          <div style={{ padding: '4px 0 0 28px', fontSize: '12px', color: 'var(--float-text-secondary)' }}>
            You marked this as not needed for this patient. <button type="button" onClick={() => onTick(skipKey, false)} style={btn('quiet', 'sm')}>Undo</button>
          </div>
        ) : (progress.go || skipKey) && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', padding: '4px 0 0 28px' }}>
            <GoAndSkip go={progress.go} skipKey={skipKey} onGo={onGo} onSkip={key => onTick(key, true)} />
          </div>
        )}
      </>}

      <div style={label}>Steps</div>
      <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {walkthrough.steps.map((s, i) => {
          const state = s.id ? progress?.steps[s.id] : undefined
          const next = !!s.id && progress?.next === s.id
          return (
            <li key={s.title} aria-current={next ? 'step' : undefined}
              style={{ display: 'flex', gap: '10px', ...(next ? { background: 'var(--float-primary-light)', borderRadius: 'var(--float-radius-card)', padding: '12px', margin: '0 -12px' } : {}) }}>
              <span aria-hidden="true" style={{ ...mark(22), fontSize: '12px', ...(state?.done ? doneMark : { background: next ? 'var(--float-surface)' : 'var(--float-primary-light)', color: 'var(--float-primary-dark)' }) }}>
                {state?.done ? '✓' : i + 1}
              </span>
              <StepText step={s} state={state} next={next} target={targets[i] ?? null} />
            </li>
          )
        })}
      </ol>

      <div style={label}>What it's for</div>
      <p style={para}>{walkthrough.for}</p>

      <div style={label}>{walkthrough.seesLabel}</div>
      <p style={para}>{walkthrough.sees}</p>

      <div style={label}>Things to know</div>
      <ul style={{ margin: 0, paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '13px', lineHeight: 1.5, color: 'var(--float-text)' }}>
        {walkthrough.know.map(k => <li key={k}>{k}</li>)}
      </ul>
    </div>
  )
}
