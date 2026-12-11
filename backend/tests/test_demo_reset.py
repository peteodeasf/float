"""The clinician demo reset, app/demo/reset.py. docs/plans/demo-reset.md

It builds its rows through the models, so a migration that leaves it behind fails here in CI, not on
the morning of a demo. It deletes patients, so the refusals are tested as carefully as the build.
"""
import uuid
from datetime import date, timedelta
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import func, select

from app.demo import reset as demo
from app.models.action_plan import AccommodationAnswer, ActionPlan, ActionPlanItem
from app.models.downward_arrow import DownwardArrow
from app.models.experiment import AccommodationNote, Experiment
from app.models.formulation import ClinicalFormulation
from app.models.message import Message
from app.models.monitoring import MonitoringEntry, MonitoringForm
from app.models.patient import PatientProfile
from app.models.session_note import SessionNote
from app.models.treatment import AvoidanceBehavior, TreatmentPlan
from app.models.user import User, UserRole
from app.services import action_plan_service, case_summary_service, patient_deletion
from tests.factories import make_float_admin, make_org, make_patient, make_practitioner

FAMILIES = demo.load_families()
FAMILIES_BY_AGE = sorted(FAMILIES, key=lambda f: f["child"]["age"])  # the order the patient list shows
TODAY = date.today()
CENTRAL = ZoneInfo("America/Chicago")
COUNTED = (User, PatientProfile, MonitoringEntry, AvoidanceBehavior, DownwardArrow, SessionNote,
           ActionPlan, Experiment, Message)


@pytest.fixture
async def practice(db):
    """A demo practice with its clinician, chosen as the demo practice as on the admin dashboard."""
    org = await make_org(db)
    clinician = await make_practitioner(db, org, name="Demo Clinician")
    await demo.choose_demo_practice(db, org)
    await db.flush()
    org.clinician = clinician
    return org


def _unchoose(org):
    org.settings = {k: v for k, v in (org.settings or {}).items() if k != demo.DEMO_KEY}


async def _children(db, org) -> list[PatientProfile]:
    return list((await db.execute(
        select(PatientProfile).where(PatientProfile.organization_id == org.id).order_by(PatientProfile.age)
    )).scalars())


async def _count(db, model, *where) -> int:
    return (await db.execute(select(func.count()).select_from(model).where(*where))).scalar_one()


# ── Refusals ──────────────────────────────────────────────────────────────────

# Why: the reset deletes patients. Asked to reset any practice but the demo one, it must stop
# before deleting anything, and the other practice's patient must still be there.
async def test_refuses_a_practice_that_is_not_the_demo(db, practice):
    other = await make_org(db)
    await make_practitioner(db, other)
    their_child = await make_patient(db, other, name="Real Child")
    with pytest.raises(demo.NotTheDemoPractice):
        await demo.reset_demo(db, other)
    assert await db.get(PatientProfile, their_child.id) is not None


# Why: with no demo practice chosen, there is nothing it may touch.
async def test_refuses_when_no_demo_practice_is_chosen(db, practice):
    _unchoose(practice)
    await db.flush()
    with pytest.raises(demo.NotTheDemoPractice):
        await demo.reset_demo(db, practice)
    with pytest.raises(demo.DemoNotSetUp):
        await demo.demo_practice(db)


# Why: if the setting were ever pointed at a real practice, its patients are not on the demo
# address. The reset must refuse rather than delete them.
async def test_refuses_a_practice_with_a_patient_it_did_not_make(db, practice):
    real = await make_patient(db, practice, name="Real Child")
    with pytest.raises(demo.NotTheDemoPractice):
        await demo.reset_demo(db, practice)
    assert await db.get(PatientProfile, real.id) is not None


# Why: a demo login left in another practice (say, an old demo practice) would stop the build
# part way, after the deletes. The reset must refuse first, with a message that says why.
async def test_refuses_when_a_demo_login_belongs_to_another_practice(db, practice):
    kept = await make_patient(db, practice, name="Kept Child")
    kept_user = await db.get(User, kept.user_id)
    kept_user.email = "kept.child@demo.example.com"
    db.add(User(email=demo._email(FAMILIES[0]["parent"]["name"]), password_hash="x"))
    await db.flush()
    with pytest.raises(demo.DemoNotSetUp, match="another practice"):
        await demo.reset_demo(db, practice)
    assert await db.get(PatientProfile, kept.id) is not None


# Why: choosing a practice marks it, and only it. A practice holding a real patient cannot be
# chosen, so a slip in the list cannot point the reset at real families.
async def test_choosing_the_demo_practice(api, db, practice):
    api.sign_in_as(await make_float_admin(db))
    other = await make_org(db)
    other.name = "Other Demo"
    res = await api.put("/admin/demo/practice", json={"organization_id": str(other.id)})
    assert res.status_code == 200, res.text
    assert res.json()["practice"] == "Other Demo"
    await db.refresh(practice)
    assert not demo.is_demo_practice(practice)
    assert (await demo.demo_practice(db)).id == other.id

    real = await make_org(db)
    await make_patient(db, real, name="Real Child")
    res = await api.put("/admin/demo/practice", json={"organization_id": str(real.id)})
    assert res.status_code == 409 and "Real Child" in res.json()["detail"]
    assert (await demo.demo_practice(db)).id == other.id


# Why: only a Float admin may choose it.
async def test_only_an_admin_can_choose_the_demo_practice(api, db, practice):
    api.sign_in_as(practice.clinician.user)
    other = await make_org(db)
    assert (await api.put("/admin/demo/practice", json={"organization_id": str(other.id)})).status_code == 403


# Why: the reset deletes the demo parents' logins. A login that is also a clinician's would reach
# that clinician's patients, so it must be left alone.
async def test_a_parent_login_that_is_also_a_clinician_is_kept(db, practice):
    clinician = practice.clinician
    db.add(UserRole(user_id=clinician.user_id, organization_id=practice.id, role="parent"))
    await db.flush()
    assert await patient_deletion.delete_parent_account(db, clinician.user_id) is False
    assert await _count(db, User, User.id == clinician.user_id) == 1


# Why: only a Float admin may press it; a clinician of the demo practice may not.
async def test_only_an_admin_can_reset(api, db, practice):
    api.sign_in_as(practice.clinician.user)
    assert (await api.post("/admin/demo/reset")).status_code == 403
    assert await _children(db, practice) == []


async def test_the_button_says_when_no_demo_is_set_up(api, db, practice):
    _unchoose(practice)
    await db.flush()
    api.sign_in_as(await make_float_admin(db))
    assert (await api.get("/admin/demo")).json()["set_up"] is False
    assert (await api.post("/admin/demo/reset")).status_code == 409


# ── The build ─────────────────────────────────────────────────────────────────

# Why: the reset runs before every demo, so the second run has to delete the first run's families
# (including what the live demo added) and build the same thing again.
async def test_reset_twice_builds_the_same_two_families(api, db, practice):
    api.sign_in_as(await make_float_admin(db))
    first = await api.post("/admin/demo/reset")
    assert first.status_code == 200, first.text
    counts = [await _count(db, m) for m in COUNTED]

    # The live demo adds a note and a chat message; the reset clears them.
    child = (await _children(db, practice))[0]
    db.add(SessionNote(patient_id=child.id, organization_id=practice.id,
                       practitioner_id=practice.clinician.id, content="Live recording", is_draft=True))
    db.add(Message(organization_id=practice.id, patient_id=child.id, sender_user_id=child.user_id,
                   recipient_user_id=practice.clinician.user_id, content="Live message"))
    await db.flush()

    second = await api.post("/admin/demo/reset")
    assert second.status_code == 200, second.text
    assert [await _count(db, m) for m in COUNTED] == counts

    body = second.json()
    assert set(body) == {"last_reset_at"}  # the families' links are on their patient pages
    assert [(c.name, c.age) for c in await _children(db, practice)] == [
        (f["child"]["name"], f["child"]["age"]) for f in FAMILIES_BY_AGE]
    assert (await api.get("/admin/demo")).json()["last_reset_at"] == body["last_reset_at"]


# ── Every state the live demo needs (the spec's list) ─────────────────────────

@pytest.fixture
async def built(db, practice):
    links = await demo.reset_demo(db, practice, today=TODAY)
    children = await _children(db, practice)
    assert [c.name for c in children] == [f["child"]["name"] for f in FAMILIES_BY_AGE]
    return links, children


# Part 1: the parent's link opens without signing in, with the log behind it.
async def test_the_parent_monitoring_link_works(api, db, built):
    links, children = built
    for link, f in zip(links, FAMILIES):
        token = link.monitoring_link.rsplit("/", 1)[1]
        r = await api.get(f"/monitor/{token}")
        assert r.status_code == 200
        assert len(r.json()["entries"]) == len(f["monitoring"])
    for child in children:
        form = (await db.execute(select(MonitoringForm).where(MonitoringForm.patient_id == child.id))).scalar_one()
        dates = (await db.execute(select(MonitoringEntry.entry_date).where(
            MonitoringEntry.monitoring_form_id == form.id))).scalars().all()
        assert min(dates) >= TODAY - timedelta(days=21) and max(dates) < TODAY
        voice = await _count(db, MonitoringEntry, MonitoringEntry.monitoring_form_id == form.id,
                             MonitoringEntry.captured_by == "voice")
        assert 0 < voice < len(dates)


# Part 1 and 2: a stored case summary, with the approved note already in it, so opening the tab
# does not run the AI.
async def test_the_case_summary_is_stored_and_up_to_date(db, practice, built):
    for child in built[1]:
        report = (await db.execute(select(ClinicalFormulation.preliminary_report)
                                   .where(ClinicalFormulation.patient_id == child.id))).scalar_one()
        assert report["situations"] and report["parental_responses"] and report["safety_behaviors"]
        assert len(report["session_additions"]) == 1
        f = next(f for f in FAMILIES if f["child"]["name"] == child.name)
        added = report["session_additions"][0]
        for key, items in f["approved_note"]["summary_additions"].items():
            # An item worded like one already in the summary is dropped without a word.
            assert added[key] == items, f"{child.name}: a {key} item repeats the summary"
        assert await case_summary_service.notes_needing_analysis(db, child.id, practice.id) == []


# Part 2: one draft note from a recording, with three speakers.
async def test_one_draft_note_from_a_recording_with_three_speakers(db, built):
    for child in built[1]:
        notes = (await db.execute(select(SessionNote).where(SessionNote.patient_id == child.id))).scalars().all()
        drafts = [n for n in notes if n.is_draft]
        assert len(drafts) == 1 and len(notes) == 2
        draft = drafts[0]
        assert draft.source == "recording" and draft.session_date == TODAY
        assert set(draft.speaker_names.values()) == {"Clinician", "Parent", "Child"}
        assert {t["speaker"] for t in draft.transcript} == set(draft.speaker_names)


# Part 3: rungs 1 and 2 have a finished downward arrow; rungs 3 and up have none.
async def test_arrows_on_rungs_one_and_two_only(db, built):
    for child in built[1]:
        plan = (await db.execute(select(TreatmentPlan).where(TreatmentPlan.patient_id == child.id))).scalar_one()
        rungs = (await db.execute(select(AvoidanceBehavior).where(
            AvoidanceBehavior.treatment_plan_id == plan.id, AvoidanceBehavior.behavior_type == "scenario",
        ).order_by(AvoidanceBehavior.distress_thermometer_when_refraining))).scalars().all()
        assert len(rungs) >= 6
        arrows = {a.rung_id: a for a in (await db.execute(
            select(DownwardArrow).where(DownwardArrow.patient_id == child.id))).scalars()}
        assert set(arrows) == {rungs[0].id, rungs[1].id}
        for a in arrows.values():
            assert a.feared_outcome and a.arrow_steps and a.arrow_steps[0]["response"]


# Part 3 and 4: what the editors offer "from monitoring": two accommodations not yet added, and a
# situation for "Show suggested situations".
async def test_suggestions_left_for_the_live_demo(api, db, practice, built):
    api.sign_in_as(practice.clinician.user)
    for child in built[1]:
        accs = (await api.get(f"/patients/{child.id}/insights", params={"kind": "accommodation"})).json()
        assert len(accs) == 2 and all(a["situation_id"] for a in accs)
        sits = (await api.get(f"/patients/{child.id}/insights", params={"kind": "situation"})).json()
        assert len(sits) >= 1
        assert await _count(db, AccommodationNote, AccommodationNote.treatment_plan_id.in_(
            select(TreatmentPlan.id).where(TreatmentPlan.patient_id == child.id))) >= 1


# Parts 5 and 6: the earlier plan, shared, with rungs 1 and 2, and 7 days of progress on it.
async def test_earlier_plan_with_a_week_of_progress(db, built):
    for child, f in zip(built[1], FAMILIES_BY_AGE):
        plan = (await db.execute(select(ActionPlan).where(ActionPlan.patient_id == child.id))).scalar_one()
        assert plan.published_at is not None and action_plan_service.state_of(plan, TODAY) == "current"
        assert plan.session_date == TODAY - timedelta(days=demo.PLAN_DAYS)
        items = (await db.execute(select(ActionPlanItem).where(ActionPlanItem.action_plan_id == plan.id))).scalars().all()
        kinds = [i.kind for i in items]
        assert kinds.count("exposure") == 2 and kinds.count("reward") == 1 and "accommodation" in kinds

        exps = (await db.execute(select(Experiment).where(Experiment.patient_id == child.id))).scalars().all()
        assert all(TODAY - timedelta(days=demo.PLAN_DAYS) <= e.scheduled_date.astimezone(CENTRAL).date() < TODAY
                   for e in exps)
        statuses = [e.status for e in exps]
        assert statuses.count("too_hard") == 1 and statuses.count("committed") >= 1
        done = [e for e in exps if e.status == "completed"]
        assert len(done) == sum(1 for ex in f["earlier_plan"]["exposures"] for d in ex["days"]
                                if "expected" in d)
        too_hard = next(e for e in exps if e.status == "too_hard")
        assert too_hard.too_hard_reason

        answers = await _count(db, AccommodationAnswer, AccommodationAnswer.action_plan_item_id.in_(
            [i.id for i in items if i.kind == "accommodation"]))
        assert answers == kinds.count("accommodation")


# Chat: the child's thread and the parent's, each in its own audience, as the app reads them.
async def test_chat_history_for_child_and_parent(api, db, practice, built):
    _, children = built
    for child, f in zip(children, FAMILIES_BY_AGE):
        chat = f["chat"]
        assert chat["child"] and chat["parent"]
        # The clinician's Chat tab: the child's thread, then the parent's.
        api.sign_in_as(await db.get(User, practice.clinician.user_id))
        teen = (await api.get(f"/patients/{child.id}/messages")).json()
        assert [m["content"] for m in teen] == [m["text"] for m in chat["child"]]
        parents = (await api.get(f"/patients/{child.id}/parent-messages")).json()
        assert [m["content"] for m in parents] == [m["text"] for m in chat["parent"]]
        # The child's own chat has none of the parent's messages, and the parent's none of the child's.
        api.sign_in_as(await db.get(User, child.user_id))
        assert [m["content"] for m in (await api.get("/patient/messages")).json()] == [
            m["text"] for m in chat["child"]]
        parent_id = parents[0]["sender_user_id"] if parents[0]["sender_user_id"] != str(practice.clinician.user_id) \
            else parents[0]["recipient_user_id"]
        api.sign_in_as(await db.get(User, uuid.UUID(parent_id)))
        assert [m["content"] for m in (await api.get("/parent/messages")).json()] == [
            m["text"] for m in chat["parent"]]
        # Messages the family sent and left unread show as unread to the clinician.
        unread = await _count(db, Message, Message.patient_id == child.id, Message.read_at.is_(None))
        assert unread == sum(1 for t in chat.values() for m in t if m.get("unread"))


# The data file is Peter's to edit. A name that does not match fails here, with the name.
def test_the_data_file_names_match():
    for f in FAMILIES:
        situations = {s["name"] for s in f["situations"]}
        suggested = {s["name"] for s in f.get("situations_left_as_suggestions", [])}
        accommodations = {a["name"] for s in f["situations"] for a in s["accommodations"]}
        for e in f["monitoring"]:
            assert e["situation"] in situations | suggested, e["situation"]
        for r in f["rungs"]:
            assert r["situation"] in situations, r["situation"]
        for a in f.get("accommodations_left_as_suggestions", []):
            assert a["situation"] in situations, a["situation"]
        for pw in f["earlier_plan"]["parent_work"]:
            assert pw["accommodation"] in accommodations, pw["accommodation"]
        assert [bool(r.get("arrow")) for r in f["rungs"][:3]] == [True, True, False]
        # The app shares an exposure only while the child has one still set up, so each exposure
        # on the earlier plan needs a day the child missed.
        for ex in f["earlier_plan"]["exposures"]:
            assert any(d.get("missed") for d in ex["days"]), f"rung {ex['rung']} has no missed day"
        # Each exposure gets easier: every number goes down from one done day to the next.
        for ex in f["earlier_plan"]["exposures"]:
            assert all(d["day"] <= demo.PLAN_DAYS for d in ex["days"]), f"rung {ex['rung']} runs past the plan"
            done = [d for d in sorted(ex["days"], key=lambda d: d["day"]) if "expected" in d]
            for a, b in zip(done, done[1:]):
                for k in ("expected", "felt", "before", "after"):
                    assert b[k] < a[k], f"rung {ex['rung']}: {k} goes up from day {a['day']} to day {b['day']}"
