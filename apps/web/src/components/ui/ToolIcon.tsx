/**
 * A tool's or strategy's icon on its rounded tinted square: the child's purple or the parent's teal
 * (participantColors), or the child app's mint. Peter picks the icon on each Library page in the
 * admin app. A page with none, and a line the clinician wrote in, shows a pencil.
 * Mockup agreed with Peter 2026-12-11: https://claude.ai/artifact/GyTMmWeH5D73FZFTLW19px
 * docs/plans/action-plan-tool-icons.md
 */
import { participantColors } from './participantColors'
import teen from '../../styles/teenTokens'

const BUBBLE = 'M20 11.5a7.5 7.5 0 0 1-10.9 6.7L4 19.5l1.3-4.2A7.5 7.5 0 1 1 20 11.5Z'

/** Each icon's drawing, on a 24×24 grid. The keys are the ones the server keeps (Tool.icon). */
export const TOOL_ICONS = {
  mottos: `${BUBBLE} M9.5 9.5c-1 .3-1.5 1-1.5 2.2 M13.5 9.5c-1 .3-1.5 1-1.5 2.2`,
  nickname: 'M5 6h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Z M3 10.5h18 M7 15h7 M10 6V4h4v2',
  thermometer: 'M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0Z M12 9v7',
  take5: 'M18.5 12V8.5a1.5 1.5 0 0 0-3 0 M15.5 11V6a1.5 1.5 0 0 0-3 0v5 M12.5 10V4.5a1.5 1.5 0 0 0-3 0V12 M9.5 12V7a1.5 1.5 0 0 0-3 0v7l-1.6-1.6a1.5 1.5 0 0 0-2.1 2.1L7 19a5 5 0 0 0 4 2h2.5a5 5 0 0 0 5-5v-4',
  team: 'M6 8a3 3 0 1 0 6 0a3 3 0 1 0-6 0 M3.5 19a5.5 5.5 0 0 1 11 0 M14.5 9a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0 M15.5 14.2A4.5 4.5 0 0 1 21 18.5',
  ignoring: `${BUBBLE} M4 4l16 16`,
  rewards: 'm12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9Z',
} as const

export type ToolIconKey = keyof typeof TOOL_ICONS

/** What each drawing is, for the admin's icon picker. */
export const TOOL_ICON_LABEL: Record<ToolIconKey, string> = {
  mottos: 'Speech bubble', nickname: 'Name tag', thermometer: 'Thermometer', take5: 'Open hand',
  team: 'Two people', ignoring: 'Speech bubble, crossed out', rewards: 'Star',
}

/** The pencil: a line written in, or a page with no icon. */
const OWN = 'M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z'

/** Whose it is: the child's purple, the parent's teal, or the child app's own mint. */
export type ToolIconTone = 'child' | 'parent' | 'teen'

/** A plan line's tone: the parent's when it is in Parent work. */
export const toneOf = (line: { parent_only?: boolean | null }): ToolIconTone => (line.parent_only ? 'parent' : 'child')

function tint(tone: ToolIconTone) {
  if (tone === 'teen') return { bg: teen.color.mintSoft, text: teen.color.teal }
  const c = participantColors(tone)
  return { bg: c.bg, text: c.text }
}

/** `size` is the square's side; `glyph` the drawing's; `radius` its corners. */
export function ToolIcon({ icon, tone, size = 32, glyph = 18, radius = 8 }: {
  icon: string | null | undefined; tone: ToolIconTone; size?: number; glyph?: number; radius?: number
}) {
  const { bg, text } = tint(tone)
  const key = icon && icon in TOOL_ICONS ? (icon as ToolIconKey) : null
  return (
    <span data-icon={key ?? 'own'} aria-hidden="true"
      style={{ width: size, height: size, flex: 'none', borderRadius: radius, background: bg, color: text, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
      <svg width={glyph} height={glyph} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
        <path d={key ? TOOL_ICONS[key] : OWN} />
      </svg>
    </span>
  )
}
