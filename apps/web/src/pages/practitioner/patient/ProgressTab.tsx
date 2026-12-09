/**
 * The Progress tab (called Exposures until 2026-10-21). One action plan at a time (PlanProgress.tsx).
 * The "Progress over time" graph was removed on 2026-12-09: Peter wants the plan's grid to carry it.
 * docs/plans/progress-tab-action-plan.md
 *
 * Everything is derived from the patient's experiments and action plans, so it reflects work done in
 * any session or by the child in their own app.
 */
import type { PlannedExperiment } from '../../../api/treatment'
import { PlanProgress } from './PlanProgress'

export function ProgressTab({ patientId, experiments }: { patientId: string; experiments: PlannedExperiment[] }) {
  return <PlanProgress patientId={patientId} experiments={experiments} />
}
