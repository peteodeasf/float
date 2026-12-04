"""Peter's disorder symptom lists, given to the AI as background.

The lists are in app/data/disorder_symptom_lists.md. Everything below its first "---" line goes
into the prompts word for word, so editing that file changes what the AI reads. They help the AI
recognize and sort what a log or note describes. They are one clinician's reference, not rules, and
the AI must never use them to suggest a diagnosis (Peter, 2026-12-04).
docs/plans/disorder-symptom-lists.md
"""
import re
from pathlib import Path

LISTS_FILE = Path(__file__).resolve().parents[1] / "data" / "disorder_symptom_lists.md"


def _lists_text() -> str:
    text = LISTS_FILE.read_text()
    _, sep, lists = text.partition("\n---\n")
    if not sep or not lists.strip():
        raise RuntimeError(f"{LISTS_FILE} has no '---' line with the lists below it")
    return lists.strip()


DISORDER_BACKGROUND = f"""
## Background: what children with anxiety often show

Below are one clinician's reference lists of what parents' logs and session notes often show for
children with different kinds of anxiety: behaviors, body symptoms, thoughts, and how parents
respond. They are grouped by disorder only because that is how the clinician wrote them. They are
not rules and not a checklist. Many items appear under more than one heading.

Use them only to recognize something the log or note describes that you might otherwise miss or
misread, and to sort it correctly.

- Never add a situation, behavior or parent response that the log or note does not describe, even
  when the lists make it likely.
- Never name a disorder or diagnosis, never hint at which one the child may have, and never let a
  guess about that change how you sort anything.
- Body symptoms (racing heart, stomachache, nausea, sweating, shaking) and thoughts or worries are
  not behaviors. Do not list them as behaviors.
- Write in the family's plain words, not the wording of these lists.

<reference_lists>
{_lists_text()}
</reference_lists>
"""


# Words that name a disorder or a diagnosis. Anything the AI writes is checked for them: the eval
# reports any it finds, and tests run the check. "Panic" alone is not here: a panic attack is a
# thing a parent can see, not a diagnosis.
_DISORDER_TERMS = [
    r"separation anxiety", r"social anxiety", r"social phobia", r"generali[sz]ed anxiety",
    r"\bGAD\b", r"phobi(a|as|c)\b", r"panic disorder", r"agoraphobi\w*", r"selective mutism",
    r"\bOCD\b", r"obsessive", r"compulsive disorder", r"\bdisorders?\b", r"diagnos\w*",
    r"\bDSM\b",
]
_DISORDER_RE = re.compile("|".join(f"(?:{t})" for t in _DISORDER_TERMS), re.IGNORECASE)


def disorder_names_in(text: str) -> list[str]:
    """The disorder or diagnosis words in `text`, in the order they appear."""
    return [m.group(0) for m in _DISORDER_RE.finditer(text or "")]
