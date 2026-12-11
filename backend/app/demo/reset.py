"""The clinician demo reset: delete the demo practice's families and build them again.

The content is in families.yaml, beside this file, so Peter can correct it without touching code.
This file only writes it. The spec and the reasons are in docs/plans/demo-reset.md.

It touches one practice only, the one an admin chose as the demo practice on the admin dashboard
(marked by "demo" in its settings), and refuses anything else before it deletes a row. It also refuses a practice holding a patient it did not make, in case the
setting is ever pointed at a real practice.

Rows are built through the models, as in seed_local.py, so a migration that renames or adds a
required column breaks tests/test_demo_reset.py in CI rather than the morning of a demo.
"""
import itertools
import secrets
import uuid
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import yaml
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import hash_password
from app.models.action_plan import ActionPlan, ActionPlanItem
from app.models.downward_arrow import DownwardArrow
from app.models.experiment import AccommodationBehavior, AccommodationNote, Experiment
from app.models.formulation import ClinicalFormulation
from app.models.insight import KIND_ACCOMMODATION, KIND_BEHAVIOR, KIND_SITUATION
from app.models.message import Message
from app.models.monitoring import MonitoringEntry, MonitoringForm, MonitoringNote, MonitoringRecipient
from app.models.organization import Organization
from app.models.patient import (
    ParentPatientLink,
    PatientAccessGrant,
    PatientParentContact,
    PatientProfile,
    PractitionerProfile,
)
from app.models.session_note import SessionNote
from app.models.tool import Tool
from app.models.treatment import AvoidanceBehavior, TreatmentPlan, TriggerSituation
from app.models.user import User, UserRole
from app.services import action_plan_service, patient_deletion, session_analysis_service, tool_service
from app.services.insight_service import upsert_insight

DATA_FILE = Path(__file__).with_name("families.yaml")

#: Every account the reset makes is on this address, and nothing else is. It is how the reset
#: tells its own patients from real ones. example.com never delivers mail.
EMAIL_DOMAIN = "demo.example.com"

#: Days of the earlier action plan. Day 1 is this many days before the reset; the last is the day
#: before it.
PLAN_DAYS = 7


class DemoNotSetUp(Exception):
    """There is nothing to reset yet: no demo practice named, or it has no clinician."""


class NotTheDemoPractice(Exception):
    """Asked to reset a practice that is not the demo practice, or one holding real patients."""


class BadDemoData(Exception):
    """families.yaml asks for something the app would refuse. Nothing is saved."""


@dataclass
class FamilyLink:
    child: str
    age: int
    parent: str
    monitoring_link: str


def load_families(path: Path = DATA_FILE) -> list[dict]:
    return yaml.safe_load(path.read_text())["families"]


def _email(name: str) -> str:
    """lily.carter@demo.example.com, from the name in families.yaml."""
    return ".".join(name.lower().split()) + "@" + EMAIL_DOMAIN


def _is_demo_email(email: str | None) -> bool:
    return bool(email) and email.lower().endswith("@" + EMAIL_DOMAIN)


# ── Which practice ────────────────────────────────────────────────────────────

#: The key in a practice's settings that marks it as the demo practice. One practice at most.
DEMO_KEY = "demo"


def is_demo_practice(practice: Organization) -> bool:
    return (practice.settings or {}).get(DEMO_KEY) is True


async def demo_practice(db: AsyncSession) -> Organization:
    """The practice an admin chose as the demo practice. Raises DemoNotSetUp when there is none."""
    for org in (await db.execute(select(Organization))).scalars():
        if is_demo_practice(org):
            return org
    raise DemoNotSetUp("No demo practice is chosen yet.")


async def choose_demo_practice(db: AsyncSession, practice: Organization) -> None:
    """Make this the demo practice, and no other. Refused if it holds a patient the reset did not
    make, since the reset would refuse it anyway. Does not commit."""
    await _demo_patients(db, practice)
    for org in (await db.execute(select(Organization))).scalars():
        if is_demo_practice(org) and org.id != practice.id:
            org.settings = {k: v for k, v in org.settings.items() if k != DEMO_KEY}
    practice.settings = {**(practice.settings or {}), DEMO_KEY: True}


async def _demo_patients(db: AsyncSession, practice: Organization) -> list[PatientProfile]:
    """The practice's patients, if every one is the reset's own. Otherwise NotTheDemoPractice."""
    rows = (await db.execute(
        select(PatientProfile, User.email)
        .join(User, User.id == PatientProfile.user_id)
        .where(PatientProfile.organization_id == practice.id)
    )).all()
    real = [p.name for p, email in rows if not _is_demo_email(email)]
    if real:
        raise NotTheDemoPractice(
            f"{practice.name} has patients the reset did not make ({', '.join(real)}). "
            "Nothing was changed."
        )
    return [p for p, _ in rows]


async def _check_is_demo(db: AsyncSession, practice: Organization) -> list[PatientProfile]:
    """Refuse anything but the demo practice, before anything is deleted. Returns its patients."""
    if not is_demo_practice(practice):
        raise NotTheDemoPractice(f"{practice.name} is not the demo practice.")
    # Held until the caller commits, so two resets pressed together run one after the other.
    await db.execute(select(Organization.id).where(Organization.id == practice.id).with_for_update())
    return await _demo_patients(db, practice)


async def _clinician(db: AsyncSession, practice: Organization) -> PractitionerProfile:
    clinician = (await db.execute(
        select(PractitionerProfile)
        .where(PractitionerProfile.organization_id == practice.id)
        .order_by(PractitionerProfile.created_at)
        .limit(1)
    )).scalar_one_or_none()
    if clinician is None:
        raise DemoNotSetUp(f"{practice.name} has no clinician. Add the demo clinician first.")
    return clinician


# ── The reset ─────────────────────────────────────────────────────────────────

async def reset_demo(db: AsyncSession, practice: Organization, *, today: date | None = None,
                     families: list[dict] | None = None) -> list[FamilyLink]:
    """Delete the practice's families and build them again from families.yaml. Flushes but never
    commits: the caller commits, so a failure part way leaves the practice as it was."""
    patients = await _check_is_demo(db, practice)
    clinician = await _clinician(db, practice)
    families = families or load_families()
    await _check_emails_free(db, practice, families)
    await _clear(db, practice, patients)
    today = today or date.today()
    # Nobody signs in as a demo child or parent: one random password, never shown, for them all.
    password_hash = hash_password(secrets.token_urlsafe(32))
    # The Library's pages are shared by every practice. Only the missing ones are made.
    pages = await tool_service.ensure_tool_list(db)
    return [await _build_family(db, practice, clinician, f, today, password_hash, pages) for f in families]


async def _check_emails_free(db: AsyncSession, practice: Organization, families: list[dict]) -> None:
    """Every login is unique by email. A demo address held outside this practice (say, by an old
    demo practice) would stop the build part way; refuse before deleting anything instead."""
    emails = [_email(f[who]["name"]) for f in families for who in ("child", "parent")]
    in_this_practice = select(UserRole.user_id).where(UserRole.organization_id == practice.id)
    taken = (await db.execute(
        select(User.email).where(User.email.in_(emails), User.id.not_in(in_this_practice))
    )).scalars().all()
    if taken:
        raise DemoNotSetUp(
            f"These demo logins belong to another practice: {', '.join(sorted(taken))}. "
            "Delete them there first. Nothing was deleted."
        )


async def _clear(db: AsyncSession, practice: Organization, patients: list[PatientProfile]) -> None:
    for p in patients:
        await patient_deletion.delete_patient_and_account(db, p.id)
    # Deleting a patient keeps the parent's login. The demo parents go too, found by their address
    # and their parent role in this practice, so no other account can be reached from here.
    parents = (await db.execute(
        select(User.id).join(UserRole, UserRole.user_id == User.id)
        .where(UserRole.organization_id == practice.id, UserRole.role == "parent",
               User.email.ilike(f"%@{EMAIL_DOMAIN}"))
    )).scalars().all()
    for user_id in set(parents):
        await patient_deletion.delete_parent_account(db, user_id)
    db.expunge_all()


#: 7 pm Central is the evening of the same date from Pacific to Eastern time. The clinician app
#: reads Morning / Afternoon / Evening from the hour in the viewer's own time zone.
_EVENING = time(19, tzinfo=ZoneInfo("America/Chicago"))
#: The Progress tab's chart takes the date of a finished exposure in UTC, so 7 pm Central would plot
#: on the next day. 5 pm Central is 11 pm UTC: the same date. (Backlog: the chart should use the
#: viewer's own date.)
_FINISHED = time(17, tzinfo=ZoneInfo("America/Chicago"))


def _at(day: date, at: time = _EVENING) -> datetime:
    return datetime.combine(day, at)



async def _build_family(db, practice, clinician, f: dict, today: date, password_hash: str,
                        pages: dict[str, Tool]) -> FamilyLink:
    org_id = practice.id
    now = datetime.now(timezone.utc)
    days_ago = lambda n: today - timedelta(days=n)  # noqa: E731
    plan_day = lambda n: today - timedelta(days=PLAN_DAYS + 1 - n)  # noqa: E731

    # ── Accounts ──
    kid, parent = f["child"], f["parent"]
    child_user = User(email=_email(kid["name"]), password_hash=password_hash)
    parent_user = User(email=_email(parent["name"]), password_hash=password_hash)
    db.add_all([child_user, parent_user])
    await db.flush()
    db.add_all([
        UserRole(user_id=child_user.id, organization_id=org_id, role="patient"),
        UserRole(user_id=parent_user.id, organization_id=org_id, role="parent"),
    ])
    child = PatientProfile(
        user_id=child_user.id, organization_id=org_id, name=kid["name"],
        age=kid["age"], gender=kid.get("gender"),
        parent_name=parent["name"], parent_email=parent_user.email, teen_email=child_user.email,
        child_connect_consent_at=now, consent_source="clinician",
        primary_practitioner_id=clinician.id,
    )
    db.add(child)
    await db.flush()
    db.add_all([
        PatientParentContact(patient_id=child.id, name=parent["name"], email=parent_user.email, position=0),
        PatientAccessGrant(patient_id=child.id, practitioner_id=clinician.id, organization_id=org_id),
        ParentPatientLink(parent_user_id=parent_user.id, patient_id=child.id, organization_id=org_id,
                          phone_number=parent.get("phone")),
    ])

    # ── Monitoring ──
    first_day = days_ago(max(e["days_ago"] for e in f["monitoring"]) + 1)
    form = MonitoringForm(
        patient_id=child.id, organization_id=org_id, status="in_progress",
        access_token=secrets.token_hex(32), sent_at=_at(first_day),
        parent_phone=parent.get("phone"), parent_email=parent_user.email,
    )
    db.add(form)
    await db.flush()
    recipient = MonitoringRecipient(
        monitoring_form_id=form.id, label=parent.get("label") or parent["name"],
        access_token=secrets.token_hex(32), email=parent_user.email, position=0,
        opened_at=_at(first_day),
    )
    db.add(recipient)
    await db.flush()
    entries_by_situation: dict[str, list[uuid.UUID]] = {}
    for e in sorted(f["monitoring"], key=lambda e: e["days_ago"], reverse=True):
        day = days_ago(e["days_ago"])
        entry = MonitoringEntry(
            monitoring_form_id=form.id, recipient_id=recipient.id, entry_date=day,
            situation=e["situation"], child_behavior_observed=e["child"],
            parent_response=e["parent"], fear_thermometer=e["fear"], is_draft=False,
        )
        if e.get("said"):
            note = MonitoringNote(
                monitoring_form_id=form.id, recipient_id=recipient.id, words=e["said"],
                captured_by="voice", entry_date=day, fear_level=e["fear"], written_up_at=_at(day),
            )
            db.add(note)
            await db.flush()
            entry.note_id, entry.parent_words, entry.captured_by = note.id, e["said"], "voice"
        db.add(entry)
        await db.flush()
        entries_by_situation.setdefault(e["situation"], []).append(entry.id)

    # ── The plan: situations, behaviors, rungs, arrows, accommodations ──
    plan = TreatmentPlan(
        patient_id=child.id, organization_id=org_id, practitioner_id=clinician.id,
        status="active", nickname=f.get("nickname"), activated_at=_at(days_ago(PLAN_DAYS)),
        ladder_active=True, last_extracted_at=now,
    )
    db.add(plan)
    await db.flush()

    async def insight(kind, name, *, situation_name, parent_row=None, fear=None, attributes=None, link=None):
        """A suggestion from monitoring. link=(column, id) marks it as already added to the plan."""
        row = await upsert_insight(
            db, patient_id=child.id, organization_id=org_id, kind=kind, name=name,
            parent=parent_row, fear_rating=fear, attributes=attributes,
            monitoring_entry_ids=entries_by_situation.get(situation_name, []),
        )
        if link:
            setattr(row, link[0], link[1])
            row.added_at = now
        return row

    situations: dict[str, TriggerSituation] = {}
    situation_insights = {}
    accommodations: dict[str, AccommodationBehavior] = {}
    for order, s in enumerate(f["situations"]):
        low, high = s["fear"]
        sit = TriggerSituation(
            treatment_plan_id=plan.id, organization_id=org_id, name=s["name"],
            distress_thermometer_rating=low, distress_thermometer_max=high,
            display_order=order, is_active=True,
        )
        db.add(sit)
        await db.flush()
        situations[s["name"]] = sit
        si = await insight(KIND_SITUATION, s["name"], situation_name=s["name"], fear=high,
                           link=("trigger_situation_id", sit.id))
        situation_insights[s["name"]] = si

        for b in s["behaviors"]:
            row = AvoidanceBehavior(
                trigger_situation_id=sit.id, treatment_plan_id=plan.id, organization_id=org_id,
                name=b["name"], behavior_type=b["type"],
            )
            db.add(row)
            await db.flush()
            await insight(KIND_BEHAVIOR, b["name"], situation_name=s["name"], parent_row=si,
                          attributes={"behavior_type": b["type"]}, link=("avoidance_behavior_id", row.id))

        for a in s["accommodations"]:
            lo, hi = a["fear"]
            dmin, dmax = a.get("child") or a["fear"]
            row = AccommodationBehavior(
                treatment_plan_id=plan.id, organization_id=org_id, trigger_situation_id=sit.id,
                name=a["name"], distress_min=dmin, distress_max=dmax,
                parent_estimate_min=lo, parent_estimate_max=hi,
                child_rated_at=now if a.get("child") else None,
                display_order=len(accommodations),
            )
            db.add(row)
            await db.flush()
            accommodations[a["name"]] = row
            await insight(KIND_ACCOMMODATION, a["name"], situation_name=s["name"], parent_row=si,
                          link=("accommodation_behavior_id", row.id))
            if a.get("parent_note"):
                db.add(AccommodationNote(
                    treatment_plan_id=plan.id, accommodation_id=row.id, parent_user_id=parent_user.id,
                    organization_id=org_id, body=a["parent_note"],
                ))

    # Left for the live demo: on the list, not on the plan.
    for a in f.get("accommodations_left_as_suggestions", []):
        await insight(KIND_ACCOMMODATION, a["name"], situation_name=a["situation"],
                      parent_row=situation_insights[a["situation"]])
    for s in f.get("situations_left_as_suggestions", []):
        await insight(KIND_SITUATION, s["name"], situation_name=s["name"], fear=s.get("fear"))

    rungs: list[AvoidanceBehavior] = []
    for r in f["rungs"]:
        rung = AvoidanceBehavior(
            trigger_situation_id=situations[r["situation"]].id, treatment_plan_id=plan.id,
            organization_id=org_id, name=r["name"], behavior_type="scenario",
            distress_thermometer_when_refraining=r["fear"],
        )
        db.add(rung)
        await db.flush()
        rungs.append(rung)
        if r.get("arrow"):
            arrow = r["arrow"]
            db.add(DownwardArrow(
                rung_id=rung.id, trigger_situation_id=None, patient_id=child.id, organization_id=org_id,
                arrow_steps=[{"question": s["q"], "response": s["a"]} for s in arrow["steps"]],
                feared_outcome=arrow["feared_outcome"], feared_outcome_approved=True,
                bip_derived=arrow["belief"], facilitated_by="practitioner",
            ))
    await db.flush()

    # ── Session notes ──
    approved = f["approved_note"]
    note = SessionNote(
        patient_id=child.id, organization_id=org_id, practitioner_id=clinician.id,
        participants=approved["participants"], tags=approved.get("tags", []),
        session_date=days_ago(approved["days_ago"]), content=approved["content"].strip(),
        is_draft=False, source="typed",
    )
    draft = f["draft_note"]
    speakers: dict[str, str] = {}
    for turn in draft["transcript"]:
        speakers.setdefault(turn["who"], f"1:{len(speakers) + 1}")
    draft_note = SessionNote(
        patient_id=child.id, organization_id=org_id, practitioner_id=clinician.id,
        participants=draft["participants"], tags=draft.get("tags", []), session_date=today,
        content=draft["content"].strip(), is_draft=True, source="recording",
        transcript=[{"speaker": speakers[t["who"]], "text": t["says"]} for t in draft["transcript"]],
        speaker_names={key: who for who, key in speakers.items()},
    )
    db.add_all([note, draft_note])
    await db.flush()

    # ── The case summary, stored as the analyses would have written it ──
    cs = f["case_summary"]
    report = session_analysis_service.empty_report() | {
        "situations": [{"name": s["name"], "fear_thermometer": s["fear"]} for s in cs["situations"]],
        "parental_responses": cs["parental_responses"],
        "safety_behaviors": cs["safety_behaviors"],
        "generated_at": now.isoformat(),
    }
    # The approved note is already in, so opening the tab does not analyze it again.
    report = session_analysis_service.merge_session(
        report, note_id=note.id, session_date=note.session_date,
        reply=approved.get("summary_additions", {}),
    )
    db.add(ClinicalFormulation(
        patient_id=child.id, organization_id=org_id, practitioner_id=clinician.id,
        preliminary_report=report,
    ))

    # ── The earlier action plan and its days ──
    ep = f["earlier_plan"]
    action_plan = ActionPlan(
        patient_id=child.id, organization_id=org_id, practitioner_id=clinician.id,
        session_number=1, session_date=plan_day(1), ends_on=today,
    )
    db.add(action_plan)
    await db.flush()
    shared_at = _at(plan_day(1))
    positions = itertools.count()
    for ex in ep["exposures"]:
        i = ex["rung"] - 1
        rung = rungs[i]
        db.add(ActionPlanItem(action_plan_id=action_plan.id, kind="exposure", position=next(positions),
                              avoidance_behavior_id=rung.id))
        prediction = (f["rungs"][i].get("arrow") or {}).get("feared_outcome")
        for d in ex["days"]:
            pday = plan_day(d["day"])
            day = _at(pday)
            e = Experiment(
                avoidance_behavior_id=rung.id, patient_id=child.id, organization_id=org_id,
                scheduled_date=day, scheduled_time_bucket="evening", times_per_day=1,
                committed_at=shared_at, confidence_level="medium",
                plan_description=rung.name, prediction=prediction,
            )
            if d.get("missed"):
                e.status, e.reminder_sent_at = "committed", day
            elif d.get("too_hard"):
                e.status, e.too_hard_at, e.too_hard_reason = "too_hard", day, d["too_hard"]
            else:
                e.status, e.completed_date, e.recorded_by = "completed", _at(pday, _FINISHED), "child"
                e.distress_thermometer_expected, e.distress_thermometer_actual = d["expected"], d["felt"]
                e.bip_before, e.bip_after = d["before"], d["after"]
                e.feared_outcome_occurred = False
                e.what_learned = d.get("learned")
            db.add(e)
    for t in ep.get("tools", []):
        if t["page"] not in pages:
            raise BadDemoData(f"{f['child']['name']}'s earlier plan: no Library page called {t['page']!r}")
        db.add(ActionPlanItem(action_plan_id=action_plan.id, kind="tool", position=next(positions),
                              tool_id=pages[t["page"]].id, text=t.get("text"),
                              parent_only=t.get("for") == "parent"))
    parent_items = []
    for pw in ep["parent_work"]:
        item = ActionPlanItem(action_plan_id=action_plan.id, kind="accommodation", position=next(positions),
                              accommodation_behavior_id=accommodations[pw["accommodation"]].id,
                              note=pw.get("note"))
        db.add(item)
        parent_items.append((item, pw["answer"]))
    reward = ep["reward"]
    given = reward.get("given_on_day")
    db.add(ActionPlanItem(
        action_plan_id=action_plan.id, kind="reward", position=next(positions), text=reward["text"],
        reward_for=reward.get("for"),
        done_at=_at(plan_day(given)) if given else None, done_by="parent" if given else None,
    ))
    # Shared the way the clinician shares a plan, so every line passes the same checks; then dated
    # back to the session it was shared at.
    try:
        await action_plan_service._share(db, action_plan)
    except HTTPException as e:
        # Most likely an exposure with every day done: the app shares an exposure only while the
        # child still has one set up, so each needs a missed day in families.yaml.
        raise BadDemoData(f"{f['child']['name']}'s earlier plan: {e.detail}") from e
    action_plan.published_at = shared_at
    for item, answer in parent_items:
        await action_plan_service.answer_accommodation(db, item, answer, "parent", parent_user.id)
    await db.flush()

    # ── Chat: the child's thread with the clinician, and the parent's ──
    # Stored the way the app's own send routes store them: the child's thread is audience "teen",
    # the parent's is audience "parent", so neither shows in the other's chat.
    family_user = {"child": (child_user.id, "teen", "patient"), "parent": (parent_user.id, "parent", "parent")}
    for thread, messages in f.get("chat", {}).items():
        user_id, audience, sender_type = family_user[thread]
        for m in messages:
            sent = datetime.combine(days_ago(m["days_ago"]), time.fromisoformat(m["at"]),
                                    tzinfo=_EVENING.tzinfo)
            from_family = m["from"] == thread
            if not from_family and m["from"] != "clinician":
                raise BadDemoData(f"{kid['name']}'s {thread} chat: a message is from {m['from']!r}")
            db.add(Message(
                organization_id=org_id, patient_id=child.id, message_type="general", audience=audience,
                sender_user_id=user_id if from_family else clinician.user_id,
                recipient_user_id=clinician.user_id if from_family else user_id,
                sender_type=sender_type if from_family else None,
                content=m["text"], created_at=sent,
                read_at=None if m.get("unread") else sent + timedelta(hours=1),
            ))
    await db.flush()

    return FamilyLink(
        child=kid["name"], age=kid["age"], parent=parent["name"],
        monitoring_link=f"{settings.BASE_URL}/monitor/{recipient.access_token}",
    )
