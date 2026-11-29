/**
 * How it went with an accommodation over an action plan. The same answers and words in the parent
 * app and the clinician's. Never worded as failing: "a parent will never want to say they 'gave in'"
 * (Peter, 2026-11-29). docs/plans/accommodation-check-off.md
 */
export type AccommodationAnswer = 'every_time' | 'mostly' | 'not_yet'

export const ANSWERS: { key: AccommodationAnswer; label: string; color: string }[] = [
  { key: 'every_time', label: 'Every time', color: 'var(--float-success)' },
  { key: 'mostly', label: 'Mostly', color: 'var(--float-warning)' },
  { key: 'not_yet', label: 'Not yet', color: 'var(--float-text-secondary)' },
]

export const answerInfo = (key: string) => ANSWERS.find(a => a.key === key) ?? null
