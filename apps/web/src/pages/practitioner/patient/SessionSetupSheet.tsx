/**
 * Set it up — an exposure agreed in session, full screen so the child can see it.
 *
 * The child answers out loud and the clinician types (Peter, 2026-09-10). The questions and their
 * words are the child app's own (lib/setupQuestions.ts), on one sheet here because in session it has
 * to be quick. The day is no longer asked here: days are picked on the action plan, for every
 * exposure at once (Peter, 2026-12-03). Saving a rung already set up changes its answers.
 *
 * Plans: docs/plans/teen-home-ladder-and-session-setup.md, docs/plans/action-plan-scheduling.md
 */
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { btn } from '../../../components/ui/buttons'
import { setUpInSession, type AvoidanceBehavior, type PlannedExperiment } from '../../../api/treatment'
import { SetupQuestions, SetupScreen, useSetupForm } from './setupForm'

export function SessionSetupSheet({
  rung,
  existing,
  onClose,
  onSaved,
}: {
  rung: AvoidanceBehavior
  /** A pending exposure already set up on this rung, or null. Prefills the sheet. */
  existing?: PlannedExperiment | null
  onClose: () => void
  onSaved: (saved?: PlannedExperiment) => void
}) {
  const qc = useQueryClient()
  const form = useSetupForm(rung, existing)
  const saveMut = useMutation({
    mutationFn: () => setUpInSession(rung.id, form.body()),
    onSuccess: saved => {
      qc.invalidateQueries({ queryKey: ['experiments'] })
      onSaved(saved)
    },
  })
  const canSave = form.complete && !saveMut.isPending

  return (
    <SetupScreen label={`Set up ${rung.name}`} onExit={onClose} exitLabel="← Back to the ladder"
      bar={<>
        {saveMut.isError && <p role="alert" style={{ fontSize: 13.5, color: 'var(--float-danger)', margin: 0 }}>That didn't save. Try again.</p>}
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 10 }}>
          <button onClick={onClose} style={btn('quiet')}>Cancel</button>
          <button onClick={() => saveMut.mutate()} disabled={!canSave} style={{ ...btn('primary'), opacity: canSave ? 1 : 0.45 }}>
            {saveMut.isPending ? 'Saving…' : 'Save'}
          </button>
        </div>
      </>}>
      <SetupQuestions rung={rung} form={form} first />
    </SetupScreen>
  )
}
