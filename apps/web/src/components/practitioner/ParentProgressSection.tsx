import { useQuery } from '@tanstack/react-query'
import { listAccommodations, listAccommodationCheckins } from '../../api/accommodations'
import { answerInfo, weekLabel } from '../../lib/checkin'

/**
 * The parent's progress, on the Progress tab: their weekly check-ins. Peter, 2026-09-13: tracking belongs here, not on the plan.
 * docs/plans/parent-accommodations-like-the-ladder.md
 */
export default function ParentProgressSection({ planId }: { planId: string }) {
  const { data: accommodations = [] } = useQuery({
    queryKey: ['accommodations', planId],
    queryFn: () => listAccommodations(planId),
    enabled: !!planId,
  })
  const { data: checkins = [] } = useQuery({
    queryKey: ['accommodation-checkins', planId],
    queryFn: () => listAccommodationCheckins(planId),
    enabled: !!planId,
  })
  // Who answered only matters when more than one parent does.
  const manyParents = new Set(checkins.map(c => c.parent_email)).size > 1

  if (accommodations.length === 0 && checkins.length === 0) return null

  const card: React.CSSProperties = {
    background: 'var(--float-surface)', borderRadius: 'var(--float-radius-card)', border: '1px solid var(--float-border-strong)',
    boxShadow: '0 2px 6px rgba(0,0,0,0.06), 0 1px 2px rgba(0,0,0,0.04)', padding: '16px 20px',
    display: 'flex', flexDirection: 'column', gap: '16px',
  }
  const heading: React.CSSProperties = { fontSize: '13px', fontWeight: 600, color: 'var(--float-text)' }
  const row: React.CSSProperties = {
    display: 'flex', alignItems: 'center', gap: '10px', fontSize: '13px',
    background: 'var(--float-surface)', border: '1px solid var(--float-border)',
    borderRadius: 'var(--float-radius-sm)', padding: '8px 12px',
  }

  return (
    <div style={card}>
      <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Parent</div>
      {/* The parent's weekly answer about each accommodation on the action plan. Whether they are
          ready to move on is the clinician's call, and this is what it rests on.
          docs/plans/weekly-checkin.md */}
      <div>
        <div style={{ ...heading, marginBottom: '8px' }} data-walkthrough="weekly-checkins">Weekly check-ins</div>
        {checkins.length === 0 ? (
          <div style={{ fontSize: '12.5px', color: 'var(--float-text-hint)' }}>None yet.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {checkins.slice(0, 12).map(c => {
              const info = answerInfo(c.answer)
              return (
                <div key={c.id} style={row}>
                  <span style={{ flex: 'none', width: '104px', textAlign: 'center', fontSize: '11px', fontWeight: 700, borderRadius: 'var(--float-radius-pill)', padding: '2px 8px', background: info?.bg, color: info?.color }}>
                    {info?.clinicianLabel ?? c.answer}
                  </span>
                  <span style={{ flex: 1, minWidth: 0, color: 'var(--float-text)' }}>
                    {c.accommodation_name}
                    {manyParents && c.parent_email && (
                      <span style={{ color: 'var(--float-text-hint)' }}> · {c.parent_email}</span>
                    )}
                  </span>
                  <span style={{ flex: 'none', fontSize: '12px', color: 'var(--float-text-hint)' }}>
                    {weekLabel(c.week_start)}
                  </span>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
