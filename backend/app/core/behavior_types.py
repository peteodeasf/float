"""What `avoidance_behaviors.behavior_type` is allowed to say.

The column is a free string and had drifted to **11 values across 136 rows** in production by
2026-09-01 — `safety` / `safety_behavior` / `safety_seeking` for one idea, and six more that were
not behaviours at all. Nothing branched on it except one coloured chip in the clinician's situations
pane, so the drift caused no visible fault; it became a problem the moment the ladder needed to tell
a rung apart from a safety behaviour.

See docs/plans/exposure-ladder-sub-situations.md.
"""

#: A version of the situation, with its own fear rating. A ladder rung. Called a sub-situation in
#: what people see.
SCENARIO = "scenario"
#: Being in the situation without one safety behaviour, written as one sentence. A ladder rung.
#: `without_behavior_id` points at the safety behaviour. See docs/plans/ladder-combinations.md.
COMBINATION = "combination"
#: Staying away from the situation.
AVOIDANCE = "avoidance"
#: What the child does so the situation feels safer while they are in it.
SAFETY = "safety"
#: A ritual. Offered in the clinician's picker; zero rows in production as of 2026-09-01.
RITUAL = "ritual"
#: Not a behaviour at all — a symptom, a thought, a distress response. Nine rows arrived this way
#: from monitoring extraction ("Complained of stomach pain", "Expressed fear of peer ridicule").
#: They are real observations in the wrong table, so they are kept and excluded from the ladder
#: rather than deleted.
OBSERVATION = "observation"

CANONICAL = {SCENARIO, COMBINATION, AVOIDANCE, SAFETY, RITUAL, OBSERVATION}

#: Different spellings of the same idea, found in production 2026-09-01.
ALIASES = {
    "safety_behavior": SAFETY,
    "safety_seeking": SAFETY,
}

#: Values that were never behaviours. All nine rows came out of monitoring extraction.
NOT_A_BEHAVIOUR = {
    "physical_symptom",
    "cognitive",
    "anxious_cognition",
    "anxiety_response",
    "anxiety",
    "rumination",
}

#: What the ladder shows.
#:
#: Two kinds of rung, each with its own fear rating (Peter, 2026-10-15, after review with
#: Dr. Walker — docs/plans/ladder-combinations.md):
#:
#: * a combination — the situation without one safety behaviour;
#: * a sub-situation — an easier version of a combination, or of the situation itself.
#:
#: A safety or avoidance behaviour is not itself a rung; its combination is. (Until 2026-11-18 an
#: avoidance made no rung at all.) The situation itself is not a rung either. An observation
#: was never a behaviour.
#:
#: Between 2026-09-01 and 2026-10-15 the ladder was sub-situations only. Rows from before that,
#: where a rung was a behaviour the child gave up, are still not shown — nothing turns an old
#: safety row into a combination by itself.
LADDER_TYPES = {SCENARIO, COMBINATION}

#: What a combination can be about. Peter, 2026-11-18: an avoidance behaviour is dealt with the
#: same as a safety behaviour — the situation without it is a rung, with its own Fear Level. Before
#: that an avoidance was words only and never a rung (2026-10-16).
COMBINATION_OF = frozenset({SAFETY, AVOIDANCE})

#: What the exposure setup question "Which of these safety or avoidance behaviors or rituals might
#: come up?" offers the child to pick from. The frontend's copy is SAFETY_QUESTION_TYPES in
#: apps/web/src/pages/practitioner/patient/shared.tsx. docs/plans/exposure-worksheet-questions.md
SAFETY_QUESTION_TYPES = frozenset({SAFETY, AVOIDANCE, RITUAL, *ALIASES})


def normalise(value: str | None) -> str:
    """Fold a stored value onto the canonical set.

    Anything unrecognised becomes an observation rather than a rung: a value nobody planned for is
    far more likely to be extraction output than a step a clinician wrote, and the cost of guessing
    wrong that way is that it needs re-typing — not that a child is handed a stomach ache to face.
    """
    if not value:
        return OBSERVATION
    v = value.strip().lower()
    if v in CANONICAL:
        return v
    if v in ALIASES:
        return ALIASES[v]
    return OBSERVATION


def coerce_for_write(value: str | None) -> str:
    """The value to store for a NEW row, or refuse it.

    Deliberately stricter than `normalise` above. That one exists for historical rows, where we
    know what the odd values were and folding them is a correction. On the way in, an unrecognised
    value means a bug — and quietly turning it into an observation would take the clinician's rung
    off the ladder without saying so, which is the failure mode this repo keeps meeting.
    """
    from fastapi import HTTPException, status as http_status

    v = (value or "").strip().lower()
    if v in CANONICAL:
        return v
    if v in ALIASES:
        return ALIASES[v]
    raise HTTPException(
        status_code=http_status.HTTP_400_BAD_REQUEST,
        detail=f"Unknown behavior type {value!r}.",
    )
