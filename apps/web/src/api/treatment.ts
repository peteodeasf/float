import { apiClient } from './client'

export interface TreatmentPlan {
  id: string
  patient_id: string
  practitioner_id: string
  clinical_track: string
  parent_visibility_level: string
  status: string
  nickname?: string | null
  /** The whole ladder is on for the child, or it is not. */
  ladder_active?: boolean
  /** The one rung the clinician suggests next. Advice — the child can do any of them. */
  recommended_rung_id?: string | null
  last_extracted_at?: string | null
  has_new_monitoring_entries?: boolean
  created_at: string
  updated_at: string
}

export const updatePlanNickname = async (patientId: string, planId: string, nickname: string): Promise<TreatmentPlan> => {
  const response = await apiClient.put(`/patients/${patientId}/plan/${planId}`, { nickname })
  return response.data
}

export interface TriggerSituation {
  id: string
  treatment_plan_id: string
  name: string
  description: string | null
  distress_thermometer_rating: number | null
  distress_thermometer_max: number | null
  situation_library_id: string | null
  display_order: number
  is_active: boolean
  is_placeholder?: boolean
  created_at: string
}

export const updateTrigger = async (
  planId: string,
  triggerId: string,
  data: Partial<CreateTriggerData & { is_active: boolean }>
): Promise<TriggerSituation> => {
  const response = await apiClient.put(`/plans/${planId}/triggers/${triggerId}`, data)
  return response.data
}

export const deleteTrigger = async (planId: string, triggerId: string): Promise<void> => {
  await apiClient.delete(`/plans/${planId}/triggers/${triggerId}`)
}

// ── Content tags (situation targeting for JIT tips) ──
export interface ContentTag {
  id: string
  slug: string
  label: string
}

export const getActiveTags = async (): Promise<ContentTag[]> => {
  const res = await apiClient.get('/tags')
  return res.data
}

export const getSituationTags = async (situationId: string): Promise<string[]> => {
  const res = await apiClient.get(`/situations/${situationId}/tags`)
  return res.data.tag_ids as string[]
}

export const setSituationTags = async (situationId: string, tagIds: string[]): Promise<void> => {
  await apiClient.put(`/situations/${situationId}/tags`, { tag_ids: tagIds })
}

export interface AvoidanceBehavior {
  id: string
  // Optional: the situation is a grouping applied to a rung, possibly after it was written.
  trigger_situation_id: string | null
  treatment_plan_id?: string | null
  name: string
  description: string | null
  behavior_type: string
  distress_thermometer_when_refraining: number | null
  behavior_library_id: string | null
  parent_behavior_id: string | null
  /** Set only on a combination: the safety behaviour it is "without". */
  without_behavior_id?: string | null
  created_at: string
}

export interface LadderRung {
  id: string
  ladder_id: string
  avoidance_behavior_id: string | null
  distress_thermometer_rating: number | null
  rung_order: number
  status: string
  created_at: string
}

export interface Ladder {
  id: string
  trigger_situation_id: string
  status: string
  review_status: string | null
  created_at: string
  updated_at: string
  rungs: LadderRung[]
}

export interface LadderFlag {
  id: string
  ladder_id: string
  flag_type: string
  flag_data: string
  description: string | null
  status: string
  created_at: string
}

export const getTreatmentPlan = async (patientId: string): Promise<TreatmentPlan | null> => {
  const response = await apiClient.get(`/patients/${patientId}/plan`)
  return response.data
}

export const getTriggers = async (planId: string): Promise<TriggerSituation[]> => {
  const response = await apiClient.get(`/plans/${planId}/triggers`)
  return response.data
}

export const getBehaviors = async (triggerId: string): Promise<AvoidanceBehavior[]> => {
  const response = await apiClient.get(`/triggers/${triggerId}/behaviors`)
  return response.data
}

export const getLadder = async (triggerId: string): Promise<Ladder> => {
  const response = await apiClient.get(`/triggers/${triggerId}/ladder`)
  return response.data
}

export const getLadderFlags = async (ladderId: string): Promise<LadderFlag[]> => {
  const response = await apiClient.get(`/ladders/${ladderId}/flags`)
  return response.data
}

export const reviewLadder = async (ladderId: string) => {
  const response = await apiClient.post(`/ladders/${ladderId}/review`)
  return response.data
}

export interface CreatePlanData {
  clinical_track: string
  parent_visibility_level: string
}

export const createTreatmentPlan = async (
  patientId: string,
  data: CreatePlanData
): Promise<TreatmentPlan> => {
  const response = await apiClient.post(`/patients/${patientId}/plan`, data)
  return response.data
}

export interface CreateTriggerData {
  name: string
  description?: string
  distress_thermometer_rating?: number
  distress_thermometer_max?: number
  situation_library_id?: string
  is_active?: boolean
  is_placeholder?: boolean
}

export interface CreateBehaviorData {
  name: string
  description?: string
  behavior_type: string
  distress_thermometer_when_refraining?: number
  behavior_library_id?: string
  parent_behavior_id?: string
  /** Required for a combination: the safety behaviour it is "without". */
  without_behavior_id?: string
}

// ── Library (select-from-list reuse) ──
export interface SituationLibraryItem { id: string; name: string }
export interface BehaviorLibraryItem { id: string; name: string; behavior_type: string | null }

export const searchSituationLibrary = async (q: string): Promise<SituationLibraryItem[]> => {
  const res = await apiClient.get('/situation-library', { params: q ? { q } : {} })
  return res.data
}

export const searchBehaviorLibrary = async (q: string): Promise<BehaviorLibraryItem[]> => {
  const res = await apiClient.get('/behavior-library', { params: q ? { q } : {} })
  return res.data
}

export interface CreateRungData {
  avoidance_behavior_id?: string
  distress_thermometer_rating?: number
  rung_order: number
}

export const createTrigger = async (
  planId: string,
  data: CreateTriggerData
): Promise<TriggerSituation> => {
  const response = await apiClient.post(`/plans/${planId}/triggers`, data)
  return response.data
}

export const createBehavior = async (
  triggerId: string,
  data: CreateBehaviorData
): Promise<AvoidanceBehavior> => {
  const response = await apiClient.post(`/triggers/${triggerId}/behaviors`, data)
  return response.data
}

export const updateBehavior = async (triggerId: string, behaviorId: string, data: Partial<CreateBehaviorData>): Promise<AvoidanceBehavior> => {
  const response = await apiClient.put(`/triggers/${triggerId}/behaviors/${behaviorId}`, data)
  return response.data
}

/** A suggested sentence for this situation without this safety behaviour. Saves nothing — the
 *  clinician edits it and saves it with `createBehavior` as a combination. */
export const draftCombination = async (
  triggerId: string,
  behaviorId: string,
): Promise<{ sentence: string; drafted_by: 'ai' | 'template' }> => {
  const response = await apiClient.post(`/triggers/${triggerId}/behaviors/${behaviorId}/combination-draft`)
  return response.data
}

export const deleteBehavior = async (triggerId: string, behaviorId: string): Promise<void> => {
  await apiClient.delete(`/triggers/${triggerId}/behaviors/${behaviorId}`)
}

export const createRung = async (
  ladderId: string,
  data: CreateRungData
): Promise<LadderRung> => {
  const response = await apiClient.post(`/ladders/${ladderId}/rungs`, data)
  return response.data
}

export const updatePlanStatus = async (
  patientId: string,
  planId: string,
  status: string
): Promise<TreatmentPlan> => {
  const response = await apiClient.put(`/patients/${patientId}/plan/${planId}`, { status })
  return response.data
}

/** Turn the child's whole ladder on or off. All of it — Peter, 2026-09-01. */
export const setLadderActive = async (
  patientId: string,
  planId: string,
  active: boolean
): Promise<TreatmentPlan> => {
  const response = await apiClient.put(`/patients/${patientId}/plan/${planId}`, {
    ladder_active: active,
  })
  return response.data
}

/** Say which rung to do next, or clear it. */
export const setRecommendedRung = async (
  patientId: string,
  planId: string,
  rungId: string | null
): Promise<TreatmentPlan> => {
  const response = await apiClient.put(
    `/patients/${patientId}/plan/${planId}`,
    rungId ? { recommended_rung_id: rungId } : { clear_recommended_rung: true }
  )
  return response.data
}

export interface ArrowStep {
  question: string
  response: string
}

export interface DownwardArrow {
  id: string
  trigger_situation_id: string | null
  /** Set when the arrow is on a ladder step (a combination) rather than a situation. */
  rung_id?: string | null
  patient_id?: string | null
  situation_text?: string | null
  arrow_steps: ArrowStep[]
  feared_outcome: string | null
  feared_outcome_approved: boolean
  bip_derived: number | null
  facilitated_by: string | null
  created_at: string
  updated_at: string
}

export const getSituationDownwardArrow = async (situationId: string): Promise<DownwardArrow | null> => {
  const response = await apiClient.get(`/trigger-situations/${situationId}/downward-arrow`)
  return response.data
}

// Every ad-hoc arrow across the clinician's patients, newest first, each tagged with who it's for —
// the Tools downward-arrow history.
export interface AdHocArrow extends DownwardArrow { patient_name: string }
export const listAdHocDownwardArrows = async (): Promise<AdHocArrow[]> => {
  const response = await apiClient.get('/downward-arrows/ad-hoc')
  return response.data
}

export const listPatientDownwardArrows = async (patientId: string, facilitatedBy?: string): Promise<DownwardArrow[]> => {
  const response = await apiClient.get(`/patients/${patientId}/downward-arrows`, {
    params: facilitatedBy ? { facilitated_by: facilitatedBy } : undefined,
  })
  return response.data
}

export const createSituationDownwardArrow = async (situationId: string, firstAnswer?: string, facilitatedBy: string = 'practitioner'): Promise<DownwardArrow> => {
  const response = await apiClient.post(`/trigger-situations/${situationId}/downward-arrow`, {
    facilitated_by: facilitatedBy,
    first_answer: firstAnswer
  })
  return response.data
}

/** Every arrow on this situation's steps — the editor shows which combinations are done. */
export const getStepArrows = async (triggerId: string): Promise<DownwardArrow[]> => {
  const response = await apiClient.get(`/triggers/${triggerId}/behaviors/downward-arrows`)
  return response.data
}

/** Get-or-create the arrow on one combination. docs/plans/ladder-combinations.md, step 3. */
export const openStepArrow = async (triggerId: string, behaviorId: string): Promise<DownwardArrow> => {
  const response = await apiClient.post(`/triggers/${triggerId}/behaviors/${behaviorId}/downward-arrow`, {
    facilitated_by: 'practitioner',
  })
  return response.data
}

export const updateDownwardArrow = async (
  arrowId: string,
  data: { arrow_steps?: ArrowStep[]; feared_outcome?: string; bip_derived?: number; is_approved?: boolean }
): Promise<DownwardArrow> => {
  const response = await apiClient.put(`/downward-arrows/${arrowId}`, data)
  return response.data
}

// Patient-level (situation-agnostic) arrow — the pre-ladder downward arrow whose
// feared_outcome anchors the ladder. Get-or-create per (patient, facilitated_by).
export const createPatientDownwardArrow = async (patientId: string, firstAnswer?: string, facilitatedBy: string = 'practitioner'): Promise<DownwardArrow> => {
  const response = await apiClient.post(`/patients/${patientId}/downward-arrows`, {
    facilitated_by: facilitatedBy,
    first_answer: firstAnswer,
  })
  return response.data
}

// Ad-hoc: a standalone downward arrow the therapist runs off the ladder, starting from a typed
// situation. Always creates a NEW arrow (many per patient), kept in the record but not on the plan.
export const createPatientAdHocDownwardArrow = async (patientId: string, situationText: string): Promise<DownwardArrow> => {
  const response = await apiClient.post(`/patients/${patientId}/downward-arrows/ad-hoc`, {
    facilitated_by: 'practitioner',
    situation_text: situationText,
  })
  return response.data
}

// Phrase the next downward-arrow probe (AI, confirm-first — clinician edits before asking aloud).
export const getNextProbe = async (startingThought: string, steps: ArrowStep[]): Promise<string> => {
  const response = await apiClient.post('/downward-arrows/next-probe', { starting_thought: startingThought, steps })
  return response.data.probe as string
}

// Draft the feared outcome from the whole arrow, when the clinician says it has reached the bottom
// (AI, confirm-first — the clinician edits it before saving). docs/plans/arrow-feared-outcome.md
export const draftFearedOutcome = async (startingThought: string, steps: ArrowStep[]): Promise<string> => {
  const response = await apiClient.post('/downward-arrows/feared-outcome', { starting_thought: startingThought, steps })
  return response.data.feared_outcome as string
}

export interface PlannedExperiment {
  id: string
  ladder_rung_id: string | null
  avoidance_behavior_id: string | null
  status: string
  scheduled_date: string | null
  /** morning, afternoon or evening; empty for any time. */
  scheduled_time_bucket?: string | null
  completed_date: string | null
  /** The child found it too hard: when, and their reason if they gave one. */
  too_hard_at?: string | null
  too_hard_reason?: string | null
  plan_description: string | null
  confidence_level: string | null
  bip_before: number | null
  bip_after: number | null
  distress_thermometer_expected: number | null
  distress_thermometer_actual: number | null
  feared_outcome_occurred: boolean | null
  what_learned: string | null
  /** The rest of Dr. Walker's worksheet. docs/plans/exposure-worksheet-questions.md */
  prediction?: string | null
  how_will_i_know?: string | null
  tempting_behaviors?: string | null
  what_happened?: string | null
  was_surprised?: boolean | null
  behavior_name: string | null
  situation_name: string | null
  trigger_situation_id: string | null
  created_at: string
}

export const getPatientExperiments = async (patientId: string): Promise<PlannedExperiment[]> => {
  const response = await apiClient.get(`/patients/${patientId}/experiments`)
  return response.data
}

export interface PlanExperimentData {
  confidence_level: string
  plan_description: string
  scheduled_date?: string
}

export const planExperimentForBehavior = async (
  behaviorId: string,
  data: PlanExperimentData
): Promise<PlannedExperiment> => {
  const response = await apiClient.post(`/behaviors/${behaviorId}/experiments`, data)
  return response.data
}

/** The child's answers, typed by the clinician in session. The clinician app no longer sends days
 *  here: they are picked on the action plan (scheduleExposures). Saving a rung already set up changes
 *  its answers. docs/plans/action-plan-scheduling.md */
export interface SessionSetupData {
  prediction: string
  how_will_i_know?: string
  bip_before: number
  distress_thermometer_expected: number
  /** {"safety": [...]}, written by lib/temptingBehaviors.ts */
  tempting_behaviors?: string
  confidence_level: 'low' | 'medium' | 'high'
}

export const setUpInSession = async (
  behaviorId: string,
  data: SessionSetupData
): Promise<PlannedExperiment> => {
  const response = await apiClient.post(`/behaviors/${behaviorId}/session-setup`, data)
  return response.data
}

/** Every exposure on an action plan scheduled at once (Peter, 2026-12-03). Each rung's exposures not
 *  started yet become exactly these days. No days: no day, for the child to pick at home. No time of
 *  day: any time. docs/plans/action-plan-scheduling.md */
export interface ExposureScheduleItem {
  avoidance_behavior_id: string
  scheduled_dates: string[]
  scheduled_time_bucket?: 'morning' | 'afternoon' | 'evening' | null
}

/** startsAt and endsAt bound the plan's days; exposures on other days are left alone. */
export const scheduleExposures = async (
  patientId: string, items: ExposureScheduleItem[], startsAt: string, endsAt: string,
): Promise<void> => {
  await apiClient.post(`/patients/${patientId}/exposures/schedule`, { items, starts_at: startsAt, ends_at: endsAt })
}

// ── The ladder, flat ──
// Every rung on a plan, grouped or not, ordered by score. `trigger_situation_id` is the grouping
// and may be null — a rung can be captured now and grouped later.
export const getPlanRungs = async (planId: string): Promise<AvoidanceBehavior[]> => {
  const response = await apiClient.get(`/plans/${planId}/rungs`)
  return response.data
}

export const createPlanRung = async (
  planId: string,
  data: { name: string; behavior_type: string; distress_thermometer_when_refraining?: number; trigger_situation_id?: string | null },
): Promise<AvoidanceBehavior> => {
  const response = await apiClient.post(`/plans/${planId}/rungs`, data)
  return response.data
}

export const updatePlanRung = async (
  planId: string,
  rungId: string,
  data: Partial<{ name: string; behavior_type: string; distress_thermometer_when_refraining: number; trigger_situation_id: string | null }>,
): Promise<AvoidanceBehavior> => {
  const response = await apiClient.put(`/plans/${planId}/rungs/${rungId}`, data)
  return response.data
}

export const deletePlanRung = async (planId: string, rungId: string): Promise<void> => {
  await apiClient.delete(`/plans/${planId}/rungs/${rungId}`)
}

// ── Suggested steps ──
// Smaller versions of a situation, for the clinician to choose from. Confirm-first: nothing is
// written until they tap one. `blocked` carries a sentence rather than an error, when nothing worth
// showing came back.
export interface SuggestedSteps {
  suggestions: string[]
  variations: string
  blocked: string | null
}

export const getSuggestedSteps = async (
  planId: string,
  triggerId: string,
  /** Easier versions of this combination rather than of the situation itself. */
  rungId?: string,
): Promise<SuggestedSteps> =>
  (await apiClient.post(
    rungId
      ? `/plans/${planId}/triggers/${triggerId}/steps/${rungId}/suggested-steps`
      : `/plans/${planId}/triggers/${triggerId}/suggested-steps`,
  )).data

// ── Ladder review ──
// Checked before the editor closes, and shown as the Ladder Validation list. `findings` are
// arithmetic against the parameters in LADDER_RULES — nothing unscored, enough low rungs, which
// jumps are bigger than 1, enough rungs. Each is one bullet: `label` in bold, then `text`;
// `message` is the two joined. `ai_pending` says the judgement half is not built; the panel no
// longer shows that (Peter, 2026-10-29).
export interface LadderReview {
  findings: { code: string; label: string; text: string; message: string }[]
  ai_pending: boolean
}

export const getLadderReview = async (planId: string): Promise<LadderReview> =>
  (await apiClient.get(`/plans/${planId}/ladder-review`)).data

// ── The one saved list per patient ────────────────────────────────────────────
// What we know about this patient, from the monitoring log. Nothing here is on the treatment plan
// until a clinician adds it. See docs/plans/patient-specific-suggestions.md.

export interface PatientInsight {
  id: string
  kind: 'situation' | 'behavior' | 'accommodation' | 'sub_situation'
  name: string
  fear_rating?: number | null
  /** How many monitoring entries mention it. */
  evidence_count: number
  sources: string[]
  added: boolean
  parent_name?: string | null
  /** From the accommodation conversation. docs/plans/accommodation-conversation.md */
  parent_estimate_min?: number | null
  parent_estimate_max?: number | null
  still_does?: boolean | null
  named_by_parent?: boolean
  /** The plan situation this suggestion belongs to, so add panels can group by situation. */
  situation_id?: string | null
  /** For a behaviour: what the log said it was, or null when the clinician has to choose. */
  behavior_type?: 'avoidance' | 'safety' | null
}

export const getPatientInsights = async (
  patientId: string,
  kind?: PatientInsight['kind'],
): Promise<PatientInsight[]> => {
  const q = kind ? `?kind=${kind}` : ''
  const { data } = await apiClient.get(`/patients/${patientId}/insights${q}`)
  return data
}

export const addInsightToPlan = async (
  patientId: string,
  insightId: string,
  /** Only for a behaviour whose type the log did not give. */
  behaviorType?: 'avoidance' | 'safety',
): Promise<PatientInsight> => {
  const { data } = await apiClient.post(
    `/patients/${patientId}/insights/${insightId}/add`,
    behaviorType ? { behavior_type: behaviorType } : undefined,
  )
  return data
}

export const removeInsight = async (patientId: string, insightId: string): Promise<PatientInsight> => {
  const { data } = await apiClient.post(`/patients/${patientId}/insights/${insightId}/remove`)
  return data
}

