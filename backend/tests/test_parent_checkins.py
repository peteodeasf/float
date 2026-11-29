"""The parent's weekly check-in on their focus accommodation.

Plan: docs/plans/weekly-checkin.md
"""
from datetime import datetime, timedelta, timezone

from sqlalchemy import select

from app.services.action_plan_service import accommodations_this_week
from app.models.experiment import AccommodationBehavior, AccommodationCheckin

from tests.factories import grant_patient_to, make_org, make_patient, make_plan, make_practitioner, put_on_action_plan
from tests.test_role_boundary import _parent_of


def _monday(weeks_from_now: int = 0) -> str:
    today = datetime.now(timezone.utc).date()
    return (today - timedelta(days=today.weekday()) + timedelta(weeks=weeks_from_now)).isoformat()


async def _family(db):
    org = await make_org(db)
    child = await make_patient(db, org)
    plan = await make_plan(db, org, patient=child)
    clinician = await make_practitioner(db, org)
    await grant_patient_to(db, child, clinician, owner=True)
    parent = await _parent_of(db, org, child)
    acc = AccommodationBehavior(treatment_plan_id=plan.id, organization_id=org.id,
                                name="Lies down with them at bedtime")
    db.add(acc)
    await db.flush()
    return org, child, plan, clinician, parent, acc


def _answer(acc, answer="mostly", week=None):
    return {"accommodation_id": str(acc.id), "answer": answer, "week_start": week or _monday()}


async def test_the_parent_answers_for_this_week(api, db):
    *_, parent, acc = await _family(db)
    api.sign_in_as(parent)

    r = await api.post("/parent/checkins", json=_answer(acc))
    assert r.status_code == 200, r.text
    mine = (await api.get("/parent/checkins")).json()
    assert [(c["accommodation_name"], c["answer"], c["week_start"]) for c in mine] == [
        ("Lies down with them at bedtime", "mostly", _monday())]


async def test_answering_again_that_week_changes_it(api, db):
    *_, parent, acc = await _family(db)
    api.sign_in_as(parent)

    await api.post("/parent/checkins", json=_answer(acc, "every_time"))
    await api.post("/parent/checkins", json=_answer(acc, "gave_in"))

    mine = (await api.get("/parent/checkins")).json()
    assert [c["answer"] for c in mine] == ["gave_in"]


async def test_only_the_three_answers(api, db):
    *_, parent, acc = await _family(db)
    api.sign_in_as(parent)
    for bad in ("caved", "yes", ""):
        assert (await api.post("/parent/checkins", json=_answer(acc, bad))).status_code == 422, bad


async def test_only_this_week_or_last(api, db):
    *_, parent, acc = await _family(db)
    api.sign_in_as(parent)

    assert (await api.post("/parent/checkins", json=_answer(acc, week=_monday(-1)))).status_code == 200
    tuesday = (datetime.fromisoformat(_monday()) + timedelta(days=1)).date().isoformat()
    # Two Mondays ahead, not next Monday: the server allows a day either way for the parent's time
    # zone, so on a Sunday (UTC) next Monday is tomorrow and is rightly accepted.
    for week in (tuesday, _monday(-2), _monday(2)):
        r = await api.post("/parent/checkins", json=_answer(acc, week=week))
        assert r.status_code == 422, (week, r.text)


async def test_not_on_another_familys_accommodation(api, db):
    *_, parent, _ = await _family(db)
    *_, other_acc = await _family(db)
    api.sign_in_as(parent)

    r = await api.post("/parent/checkins", json=_answer(other_acc))
    assert r.status_code == 404, r.text
    rows = (await db.execute(select(AccommodationCheckin).where(
        AccommodationCheckin.accommodation_id == other_acc.id))).scalars().all()
    assert rows == []


async def test_a_closed_patients_parent_cannot_check_in(api, db):
    _, child, *_, parent, acc = await _family(db)
    child.closed_at = datetime.now(timezone.utc)
    await db.flush()
    api.sign_in_as(parent)

    assert (await api.post("/parent/checkins", json=_answer(acc))).status_code == 403


async def test_the_clinician_sees_the_answers(api, db):
    _, _, plan, clinician, parent, acc = await _family(db)
    api.sign_in_as(parent)
    await api.post("/parent/checkins", json=_answer(acc, "gave_in"))

    api.sign_in_as(clinician.user)
    r = await api.get(f"/plans/{plan.id}/accommodations/checkins")
    assert r.status_code == 200, r.text
    [c] = r.json()
    assert c["answer"] == "gave_in"
    assert c["accommodation_name"] == "Lies down with them at bedtime"
    assert c["parent_email"] == parent.email
    assert c["week_start"] == _monday()


async def test_a_clinician_without_access_cannot_read_them(api, db):
    org, _, plan, *_ = await _family(db)
    colleague = await make_practitioner(db, org)
    api.sign_in_as(colleague.user)

    assert (await api.get(f"/plans/{plan.id}/accommodations/checkins")).status_code in (403, 404)


async def test_deleting_the_accommodation_takes_its_answers_with_it(api, db):
    _, _, plan, clinician, parent, acc = await _family(db)
    api.sign_in_as(parent)
    await api.post("/parent/checkins", json=_answer(acc))

    api.sign_in_as(clinician.user)
    r = await api.delete(f"/plans/{plan.id}/accommodations/{acc.id}")
    assert r.status_code == 204, r.text
    assert (await api.get(f"/plans/{plan.id}/accommodations/checkins")).json() == []


async def test_logging_each_moment_is_gone(api, db):
    _, _, plan, clinician, parent, _ = await _family(db)
    api.sign_in_as(parent)
    assert (await api.post("/parent/moments", json={"held": True})).status_code in (404, 405)
    assert (await api.get("/parent/moments")).status_code in (404, 405)
    api.sign_in_as(clinician.user)
    assert (await api.get(f"/plans/{plan.id}/accommodations/moments")).status_code in (404, 405, 422)


async def test_the_app_asks_only_about_accommodations_on_a_shared_plan_this_week(api, db):
    """Peter, 2026-11-29: an accommodation is worked on by adding it to an action plan."""
    _, child, _, clinician, parent, acc = await _family(db)
    today = datetime.now(timezone.utc).date()

    async def asked():
        api.sign_in_as(parent)
        r = await api.get("/parent/accommodations")
        assert r.status_code == 200, r.text
        [a] = r.json()
        assert "status" not in a
        return a["this_week"]

    assert await asked() is False
    draft = await put_on_action_plan(db, child, clinician, [acc], starts_on=today - timedelta(days=1),
                                     ends_on=today + timedelta(days=6), published_at=None)
    assert await asked() is False
    draft.published_at = datetime.now(timezone.utc)
    await db.flush()
    assert await asked() is True
    draft.ends_on = today - timedelta(days=today.weekday() + 1)  # ended the Sunday before
    draft.session_date = draft.ends_on - timedelta(days=7)
    await db.flush()
    assert await asked() is False


async def test_a_plan_for_another_child_is_not_counted(api, db):
    *_, parent, _ = await _family(db)
    _, child, _, clinician, _, acc = await _family(db)
    today = datetime.now(timezone.utc).date()
    await put_on_action_plan(db, child, clinician, [acc], starts_on=today, ends_on=today + timedelta(days=6),
                             published_at=datetime.now(timezone.utc))
    api.sign_in_as(parent)
    [a] = (await api.get("/parent/accommodations")).json()
    assert a["this_week"] is False


async def test_parent_experiments_and_the_status_are_gone(api, db):
    _, _, plan, clinician, parent, acc = await _family(db)
    api.sign_in_as(parent)
    assert (await api.get("/parent/experiments")).status_code in (404, 405)
    api.sign_in_as(clinician.user)
    base = f"/plans/{plan.id}/accommodations"
    assert (await api.get(f"{base}/experiments")).status_code in (404, 405, 422)
    r = await api.put(f"{base}/{acc.id}", json={"status": "started"})
    assert r.status_code == 200 and "status" not in r.json()
    await db.refresh(acc)
    assert acc.status == "not_started"


async def test_not_for_a_plan_that_ended_on_monday_or_an_old_treatment_plan(db):
    _, child, plan, clinician, _, acc = await _family(db)
    monday = datetime.fromisoformat(_monday()).date()
    ended = await put_on_action_plan(db, child, clinician, [acc], starts_on=monday - timedelta(days=7),
                                     ends_on=monday, published_at=datetime.now(timezone.utc))
    assert await accommodations_this_week(db, child.id, monday + timedelta(days=2)) == set()
    ended.ends_on = monday + timedelta(days=6)
    await db.flush()
    assert await accommodations_this_week(db, child.id, monday + timedelta(days=2)) == {acc.id}
    plan.status = "completed"
    await db.flush()
    assert await accommodations_this_week(db, child.id, monday + timedelta(days=2)) == set()
