"""Peter's disorder lists reach the three Case Summary prompts, and the disorder-name check works.

docs/plans/disorder-symptom-lists.md
"""
from app.api.routers.patients import EXTRACTION_SYSTEM_PROMPT, PRELIMINARY_REPORT_SYSTEM_PROMPT
from app.services.clinical_background import DISORDER_BACKGROUND, LISTS_FILE, disorder_names_in
from app.services.session_analysis_service import SESSION_SUMMARY_SYSTEM_PROMPT


def test_every_case_summary_prompt_carries_the_lists():
    for prompt in (EXTRACTION_SYSTEM_PROMPT, PRELIMINARY_REPORT_SYSTEM_PROMPT, SESSION_SUMMARY_SYSTEM_PROMPT):
        assert DISORDER_BACKGROUND in prompt


def test_the_lists_go_in_word_for_word_without_the_file_header():
    lists = LISTS_FILE.read_text().split("\n---\n", 1)[1].strip()
    assert lists in DISORDER_BACKGROUND
    assert "How Float uses it" not in DISORDER_BACKGROUND
    for heading in ("Separation anxiety", "Selective mutism", "OCD", "Panic Disorder with Agoraphobia"):
        assert heading in DISORDER_BACKGROUND


def test_the_ai_is_told_never_to_diagnose_or_add_what_the_log_does_not_show():
    assert "Never name a disorder or diagnosis" in DISORDER_BACKGROUND
    assert "does not describe" in DISORDER_BACKGROUND


def test_ocd_is_no_longer_out_of_scope_for_the_list_call():
    assert "Out of scope:** OCD" not in EXTRACTION_SYSTEM_PROMPT


def test_disorder_names_are_found():
    assert disorder_names_in("May fit separation anxiety disorder") == ["separation anxiety", "disorder"]
    assert disorder_names_in("Typical of OCD") == ["OCD"]
    assert disorder_names_in("a dog phobia") == ["phobia"]
    assert disorder_names_in("Possible diagnosis of GAD") == ["diagnosis", "GAD"]


def test_plain_descriptions_are_not_flagged():
    for text in (
        "Asks a parent to stay until she falls asleep",
        "Had a panic attack in the car and asked to go home",
        "Washes hands again and again after touching the doorknob",
        "Won't order her own food",
        None,
    ):
        assert disorder_names_in(text) == []
