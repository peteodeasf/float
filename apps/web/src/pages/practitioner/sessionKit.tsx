/**
 * Session kit — the shared register for the co-located (clinician + child) capture flows.
 *
 * Session mode and the downward arrow are two different interviews that have to feel like the
 * same app talking. The rules they share live here so they can't drift:
 *
 *   - one loud question per screen (`Ask`), everything else quiet
 *   - the subject of the question gets a block, not a line (`Context`)
 *   - what's been said is a transcript of one-line exchanges (`Exchange`), never a form
 *   - text answers send on Enter with a quiet arrow (`SayIt`) — never a labelled "Add" button
 *   - no progress counters, no section eyebrows, no internal mechanics on screen
 *
 * Design record: docs/plans/session-situation-screen-focus.md
 */
import { btn } from '../../components/ui/buttons'
import FeedbackLink from '../../components/ui/FeedbackLink'
import { useState, type CSSProperties, type ReactNode } from 'react'

// Fear scores are a fixed 1–10 scale (see docs/solutions — enforced backend + here).
export const clampDt = (n: number) => Math.min(10, Math.max(1, Math.round(n)))
export const dtColor = (v: number | null | undefined) =>
  v == null ? 'var(--float-border-strong)' : v >= 7 ? '#ef6b53' : v >= 4 ? '#f2a33f' : '#4bb98a'
export const dtOf = (v: number | string | null | undefined) => (v != null ? Number(v) : null)
export const article = (n: number) => (n === 8 ? 'an' : 'a')

// ── styles ──────────────────────────────────────────────────────
export const screenSurface: CSSProperties = { background: 'linear-gradient(180deg,#f2fbf8,#ffffff 55%)', border: '1px solid #d7ebe5', borderRadius: 'var(--float-radius-card)', padding: '22px 24px' }
export const card: CSSProperties = { background: 'var(--float-surface)', border: '1px solid #dde8e6', borderRadius: 'var(--float-radius-card)', padding: 22, boxShadow: '0 8px 24px rgba(13,61,58,.06)' }
// The session screens' three buttons now come from the one set (components/ui/buttons.ts) rather
// than being their own shape and weight. Peter, 2026-09-15.
export const primaryBtn: CSSProperties = { ...btn('primary', 'md'), marginTop: 14 }
export const ghostBtn: CSSProperties = { ...btn('secondary', 'md'), marginTop: 14 }
export const bigQ: CSSProperties = { fontSize: 20, fontWeight: 800, color: 'var(--float-primary-dark)', lineHeight: 1.3 }
export const lead: CSSProperties = { fontSize: 14, color: '#4b5a59', lineHeight: 1.5, marginTop: 6 }
export const eyebrow: CSSProperties = { fontSize: 11, fontWeight: 800, color: 'var(--float-text-hint)', letterSpacing: '.04em', marginBottom: 4 }
export const quietLink: CSSProperties = btn('quiet', 'sm')
/** The row an editor's Save sits in: bottom right, on the ladder and on accommodations. */
export const panelFooter: CSSProperties = {
  display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 10, flexWrap: 'wrap',
}

// Module scope, deliberately: defined inside the page it would get a new identity every render,
// and React would remount the whole tree — losing step state and input focus mid-session.
export function Chrome({ onExit, exitLabel = '← Exit session', children }: {
  onExit: () => void
  /** What the way out says. A screen you reached by pressing Full screen needs to offer to leave
   *  full screen, not to end the session. */
  exitLabel?: string
  children: ReactNode
}) {
  return (
    <div style={{ minHeight: '100vh', background: 'var(--teen-canvas, #eef4f3)' }}>
      <div style={{ maxWidth: 760, margin: '0 auto', padding: '20px 20px 48px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
          <button onClick={onExit}
            style={{ fontSize: 13, fontWeight: 700, color: '#6b7a79', background: 'var(--float-surface)', border: '1px solid #dbe8e5', borderRadius: 'var(--float-radius-pill)', padding: '7px 14px', cursor: 'pointer' }}>
            {exitLabel}
          </button>
          <div style={{ marginLeft: 'auto' }}><FeedbackLink /></div>
        </div>
        {children}
      </div>
    </div>
  )
}

// Shared 1–10 fear scale — tappable, colour-graded. The one scoring object in the flow.
// `label` names each button for a screen reader, e.g. "Fear Level 6".
export function FearScale({ value, onPick, height = 44, label }: { value: number | null; onPick: (n: number) => void; height?: number; label?: string }) {
  return (
    <div>
      <div style={{ display: 'flex', gap: 4 }}>
        {Array.from({ length: 10 }, (_, i) => i + 1).map(n => {
          const active = value === n
          return (
            <button key={n} onClick={() => onPick(n)} aria-pressed={active} aria-label={label ? `${label} ${n}` : undefined}
              style={{ flex: 1, height, borderRadius: 'var(--float-radius-control)', cursor: 'pointer', fontWeight: 800, fontSize: height >= 38 ? 13.5 : 12,
                border: active ? '2px solid var(--float-primary-dark)' : '1px solid var(--float-border)',
                background: active ? dtColor(n) : 'var(--float-surface)',
                color: active ? '#fff' : 'var(--float-text-hint)' }}>
              {n}
            </button>
          )
        })}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, fontWeight: 700, marginTop: 5 }}>
        <span style={{ color: '#2f9e6f' }}>1 · no big deal</span><span style={{ color: '#ef6b53' }}>10 · the worst</span>
      </div>
    </div>
  )
}

/** One Fear Level, or a range: tap a number, tap a second for a range, tap again to start over.
 *  Used where the answer varies with the day — the accommodation ratings (the book's are 2–4, 5–9). */
export function FearRangeScale({ lo, hi, onChange }: { lo: number | null; hi: number | null; onChange: (lo: number, hi: number) => void }) {
  const pick = (n: number) => {
    if (lo == null || hi == null || lo !== hi) return onChange(n, n)
    onChange(Math.min(lo, n), Math.max(lo, n))
  }
  return (
    <div style={{ display: 'flex', gap: 4 }}>
      {Array.from({ length: 10 }, (_, i) => i + 1).map(n => {
        const on = lo != null && hi != null && n >= lo && n <= hi
        return (
          <button key={n} aria-label={`Fear Level ${n}`} aria-pressed={on} onClick={() => pick(n)}
            style={{ flex: 1, height: 36, borderRadius: 'var(--float-radius-control)', cursor: 'pointer', fontWeight: 800, fontSize: 13,
              border: on ? '2px solid var(--float-primary-dark)' : '1px solid var(--float-border)', background: on ? 'var(--float-primary)' : 'var(--float-surface)',
              color: on ? '#fff' : 'var(--float-text-hint)' }}>
            {n}
          </button>
        )
      })}
    </div>
  )
}

export const DTBadge = ({ v, size = 26 }: { v: number | null; size?: number }) => (
  v == null ? null : (
    <span style={{ minWidth: size, height: size, padding: `0 ${Math.round(size / 3.2)}px`, borderRadius: 'var(--float-radius-pill)', color: '#fff', fontWeight: 800, fontSize: Math.round(size * 0.46), display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: dtColor(v), flexShrink: 0 }}>{v}</span>
  )
)

// The thing being talked about. It gets a block of its own rather than a line of text, because it
// is the frame for every question on the screen — styled like body copy it reads as just more
// words. The score sits INSIDE the block, next to the name: a number parked at the far right edge
// doesn't read as belonging to anything.
export function Context({ text, dt, quiet }: { text: string; dt?: number | null; quiet?: boolean }) {
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 11, flexWrap: 'wrap',
      // `quiet` separates the two blocks by FILL, not by size. Shrinking the situation made it
      // slower to read the context you need to answer the question — the wrong thing to trade
      // away for visual hierarchy. Same type size, same colour; only the panel differs.
      background: quiet ? 'transparent' : '#e8f7f1',
      border: quiet ? 'none' : '1px solid #cdeee2',
      borderLeft: '4px solid var(--float-primary)',
      borderRadius: quiet ? 0 : 'var(--float-radius-card)',
      padding: quiet ? '1px 0 1px 12px' : '13px 16px',
      marginBottom: quiet ? 16 : 18,
    }}>
      <span style={{ fontSize: 19, fontWeight: 800, color: 'var(--float-primary-dark)', minWidth: 0, lineHeight: 1.25 }}>{text}</span>
      {dt != null && <DTBadge v={dt} size={quiet ? 30 : 34} />}
    </div>
  )
}

// ── The transcript: what's already been said, quiet and above the live question ──
// This is the difference between a conversation and a form. Answers accumulate as spoken lines
// rather than as rows in a table, and tapping one reopens it — so there are no edit affordances
// (× buttons, "score it" links) cluttering the child-facing surface.
export function Exchange({ q, a, onReopen, onRename, onRemove }: {
  q: string; a: string; onReopen?: () => void; onRename?: (next: string) => void; onRemove?: () => void
}) {
  // One line per exchange, question and answer together — a spoken record, not stacked form rows.
  // Compactness matters: five behaviours is ten exchanges, and the live question has to stay
  // on screen underneath them.
  //
  // `onRename` and `onRemove` are what let a child say something and then say it better. Until
  // 2026-09-01 only a score could be reopened, so the wording stayed wrong unless the clinician
  // left the session for the builder.
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(a)

  const commit = () => {
    const next = draft.trim()
    setEditing(false)
    if (next && next !== a) onRename?.(next)
    else setDraft(a)
  }

  if (editing) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 0' }}>
        <span style={{ fontSize: 13, color: 'var(--float-text-secondary)', flexShrink: 0 }}>{q}</span>
        <input
          value={draft}
          autoFocus
          onChange={e => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={e => {
            if (e.key === 'Enter') commit()
            if (e.key === 'Escape') { setDraft(a); setEditing(false) }
          }}
          style={{ flex: 1, minWidth: 0, fontSize: 13.5, fontWeight: 700, color: '#3d5451', padding: '3px 6px', border: '1px solid #cfe3de', borderRadius: 'var(--float-radius-control)', background: 'var(--float-surface)' }}
        />
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, padding: '5px 0', flexWrap: 'wrap' }}>
      <button onClick={onReopen} disabled={!onReopen}
        style={{ display: 'flex', alignItems: 'baseline', gap: 8, flex: 1, minWidth: 0, textAlign: 'left', background: 'none', border: 'none', padding: 0, cursor: onReopen ? 'pointer' : 'default', flexWrap: 'wrap' }}>
        <span style={{ fontSize: 13, color: 'var(--float-text-secondary)', flexShrink: 0 }}>{q}</span>
        <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--float-text)' }}>{a}</span>
      </button>
      {onRename && (
        <button onClick={() => { setDraft(a); setEditing(true) }} title="Change the wording"
          style={{ fontSize: 11.5, color: '#a8b6b4', background: 'none', border: 0, padding: 0, cursor: 'pointer', flexShrink: 0 }}>
          reword
        </button>
      )}
      {onRemove && (
        <button onClick={onRemove} title="Take this out"
          style={{ fontSize: 14, lineHeight: 1, color: '#cbd8d6', background: 'none', border: 0, padding: 0, cursor: 'pointer', flexShrink: 0 }}>
          ×
        </button>
      )}
    </div>
  )
}

// The live question. One per screen, and the only loud thing on it.
export function Ask({ children }: { children: ReactNode }) {
  return <div style={{ ...bigQ, marginTop: 4, marginBottom: 12 }}>{children}</div>
}

// A text answer: Enter sends it. The submit control is a quiet arrow, not an "Add" button —
// a labelled button beside a field reads as data entry.
export function SayIt({ value, onChange, onSend, placeholder, pending }: {
  value: string; onChange: (v: string) => void; onSend: () => void; placeholder: string; pending?: boolean
}) {
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
      <input autoFocus value={value} onChange={e => onChange(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && value.trim()) onSend() }}
        placeholder={placeholder}
        style={{ flex: 1, border: '1.5px solid #cfe0db', borderRadius: 'var(--float-radius-control)', padding: '12px 14px', fontSize: 14.5, minWidth: 0, background: 'var(--float-surface)' }} />
      <button onClick={onSend} disabled={!value.trim() || pending} aria-label="Send"
        style={{ width: 42, height: 42, borderRadius: '50%', flexShrink: 0, border: 'none', background: 'var(--float-primary)', color: '#fff', fontSize: 17, fontWeight: 800, cursor: 'pointer', opacity: !value.trim() ? 0.35 : 1 }}>→</button>
    </div>
  )
}


/**
 * Where you are in the interview.
 *
 * Peter, 2026-09-01: "the current session flow feels like you have no context at all… it's quite
 * hard to know where you are in the process." It was deliberate — one question per screen, nothing
 * else on it — and it went too far. This is orientation, not a form: four stages, the one you are
 * on, and how far through the situations this pass has got.
 */
export function SessionProgress({
  stage,
  situationIndex,
  situationCount,
  rungCount,
  onSeeLadder,
}: {
  stage: 'list' | 'build'
  situationIndex?: number
  situationCount?: number
  rungCount?: number
  onSeeLadder?: () => void
}) {
  // Two. Scoring happens on the situations screen now, not as its own pass, and the ladder is
  // where the flow ends up rather than a step inside it.
  const stages: { key: typeof stage; label: string }[] = [
    { key: 'list', label: 'Situations' },
    { key: 'build', label: 'Rungs' },
  ]
  const current = stages.findIndex(s => s.key === stage)

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        {stages.map((s, i) => {
          const done = i < current
          const now = i === current
          return (
            <span key={s.key} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              {i > 0 && <span style={{ width: 12, height: 1, background: done ? '#7fb3a7' : '#dbe8e5' }} />}
              <span
                style={{
                  fontSize: 11.5,
                  fontWeight: now ? 800 : 600,
                  color: now ? 'var(--float-primary-dark)' : done ? '#6b9a90' : '#b3c4c1',
                  padding: '3px 9px',
                  borderRadius: 'var(--float-radius-pill)',
                  background: now ? '#dff3ed' : 'transparent',
                  whiteSpace: 'nowrap',
                }}
              >
                {s.label}
              </span>
            </span>
          )
        })}
      </div>

      {/* How far through this pass. Only while walking situations — everywhere else it would be
          a number with nothing to count. */}
      {stage === 'build' && situationCount != null && situationCount > 0 && situationIndex != null && (
        <span style={{ fontSize: 11.5, fontWeight: 700, color: '#6b7a79', whiteSpace: 'nowrap' }}>
          {situationIndex + 1} of {situationCount}
        </span>
      )}

      {/* The ladder so far, without losing your place. */}
      {onSeeLadder && (
        <button onClick={onSeeLadder} style={{ ...quietLink, marginLeft: 'auto', whiteSpace: 'nowrap' }}>
          {rungCount ? `View ladder (${rungCount}) ›` : 'View ladder ›'}
        </button>
      )}
    </div>
  )
}

/**
 * A thermometer score on a row: the number, tap it to change.
 *
 * The scale itself is the tappable 1–10 above; this keeps it out of the way until it is wanted, so
 * a screen can hold a whole list of scored things instead of one question. "Thermometer score" is
 * the wording throughout — Peter, 2026-09-01: the distress thermometer is a concept they learn
 * outside the app, so the app can name it rather than inventing "how big does it feel".
 *
 * Open, it takes its own line: the scale needs the full width, and sharing a flex row with the
 * thing being scored squashed the name into the left edge. Rows that use it wrap.
 */
export function ScorePicker({ value, onPick, label }: {
  value: number | null
  onPick: (n: number) => void
  label?: string
}) {
  const [open, setOpen] = useState(false)

  if (open) {
    return (
      <div style={{ width: '100%', flexBasis: '100%', minWidth: 0, marginTop: 4 }}>
        <div style={{ fontSize: 12.5, color: '#6b7a79', marginBottom: 7 }}>
          {label ?? 'Fear Level'}
        </div>
        <FearScale value={value} onPick={n => { onPick(n); setOpen(false) }} height={38} />
        <button onClick={() => setOpen(false)} style={{ ...quietLink, marginTop: 8 }}>Cancel</button>
      </div>
    )
  }

  return (
    <button
      onClick={() => setOpen(true)}
      title="Set the Fear Level"
      style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', flexShrink: 0, display: 'flex', alignItems: 'center', gap: 6 }}
    >
      {value == null && (
        <span style={{ fontSize: 11.5, fontWeight: 700, color: '#b3c4c1', whiteSpace: 'nowrap' }}>score it</span>
      )}
      <DTBadge v={value} />
    </button>
  )
}
