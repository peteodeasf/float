# Concepts — Float vocabulary

Shared terms so they mean the same thing in every plan, review, and session. Clinical
definitions are **Dr. Walker's** to set — the notes below describe how a term is used in
this codebase, not a clinical authority. Correct and extend as the model evolves.

> Seeded starter. Add terms as they come up; prune anything that goes stale.

## Treatment model

- **Exposure** — deliberately facing a feared situation, the core therapeutic action.
- **Accommodation** — ways a caregiver (or the environment) enables avoidance and
  short-circuits exposure (reassurance, doing the feared thing for the child, etc.).
  Reducing accommodation is a primary lever alongside exposure.
- **Fear rating** — the numeric distress level attached to a situation (used to build and
  sequence exposures). Ratings must come from the source, never be invented.

## Behavior types (monitoring extraction)

Behaviors observed in a monitoring note are classified into a small fixed set. Two of
these have open clinical questions — check `STRATEGY.md`/Dr. Walker before relying on them:

- **avoidance** — not entering / staying away from the feared situation.
- **safety** — safety behaviors used to get through a situation (companion, reassurance,
  and, per Dr. Walker's broadened definition, things like somatic complaints, coercion).
- **escape** — leaving a situation early. *Open: whether escape is its own plan type or
  maps to avoidance — controlled by a single seam in the commit flow; pending sign-off.*
- **unclear** — can't be classified confidently; **never** auto-commits to a plan.

Distress itself is **not** a behavior type — it's the fear rating, not a category.

## Product surfaces

- **The three experiences** — parent, child, clinician; distinct products on a shared spine.
  **Terminology:** "child" is the canonical product/clinical term. The codebase still uses
  **"teen"** as a legacy alias (`teen-tokens.css`, `teen-*` classes, "teen experience") —
  treat it as the same role until/unless a rename happens.
- **Monitoring extraction** — turning a family's free-text monitoring note into structured
  situations/behaviors/accommodations/ratings. Output is an **editable preliminary draft**
  a clinician confirms in-session; not persisted as truth until committed.
- **JIT ("just-in-time") tips** — in-the-moment, context-triggered guidance surfaced to
  the user rather than buried in a library.
- **Plan** — the treatment plan built from confirmed situations/behaviors; what the family
  actually works through.
- **Building Blocks** — the clinician patient-page tab that pulls together situations, safety and
  avoidance behaviors, and parent accommodations from the monitoring log and approved session
  notes. It updates on its own; clinicians build the plan from it. Clinician app only. Peter,
  2026-12-11: renamed from **Case Summary**. The code still says `case_summary` / `summary`
  (tab id, API route `/case-summary/status`, `case_summary_service`) — label change only.

_(add: child home/exposure screens, clinician case-file & sessions IA, parent log-a-moment, etc.)_

## Rungs on the exposure ladder

Peter, 2026-10-15, after review with Dr. Walker. See
[`docs/plans/ladder-combinations.md`](docs/plans/ladder-combinations.md).

- **Rung** — an item on the exposure ladder. Say "rung" on screen, never "step". Peter, 2026-10-29:
  *"We should use rung wherever possible, given that that's our metaphor: rungs on the ladder."*
  The code, API fields and some AI prompts still say "step" (`review_steps`, `suggested-steps`,
  `step_name`); those were not renamed.
- **Combination** — being in a situation without one safety behaviour, written as one sentence with
  its own Fear Level. A rung. Stored as `behavior_type = "combination"`, with `without_behavior_id`
  pointing at the safety behaviour.
- **Sub-situation** — an easier version of a combination, or of the situation itself. A rung.
  Stored as `behavior_type = "scenario"`.
- An **avoidance** makes no rung: *"It's avoiding the situation."* The **situation** itself is not
  a rung either.

## Fear Level

The 1–10 number for how frightening something is: a rung on the ladder, a situation, what the child
expects before an exposure, and what they felt after. Peter, 2026-09-10: *"let's use Fear Level as
the consistent term."*

Use it wherever anyone reads the number — the child's app, the parent's, and the clinician's. It
replaces "feels about", "expect to feel", "how hard", "distress" and "thermometer score" in what
people see. The clinical instrument behind it is the distress thermometer, and the database still
calls it `distress_thermometer_*`.

Peter, same day: *"not sure Fear Level will be the final term but let's be consistent."* So change it
everywhere at once if it changes, rather than letting two names drift apart.

## Progress report

The action plan and the child's progress, made on request from the patient's data, in a clinician
view, a parent view and a patient view. Peter, 2026-11-20: named **Progress report**; it was called
"reference sheet" before. Not built yet. See [`docs/plans/education.md`](docs/plans/education.md).

## Action plan

What the family practices between one session and the next, made with the child in the last part
of a session. A list of items: exposures from the ladder, tools from the tools list, accommodations
the parent is working on, "how to help" lines for the parent, and rewards. Shared with the family
only once the child's confidence is high. See [`docs/plans/action-plans-build.md`](docs/plans/action-plans-build.md).

## Tools and strategies

Pages in the Library explaining a tool (an idea, such as the Worry Hill) or a strategy (something to
do, such as Mottos or Take 5): text, images and videos, and optional examples, each with how it's
used. Written by Peter in the admin app. Every family can read the published pages written for them;
a clinician highlights one for a family to put it first. On an action plan a clinician picks a page,
and for a page with examples picks one or writes their own (Peter, 2026-11-27). See
[`docs/plans/tools-and-strategies.md`](docs/plans/tools-and-strategies.md).
