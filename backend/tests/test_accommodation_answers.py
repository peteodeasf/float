"""How it went with an accommodation over an action plan: the parent's answer and the clinician's.

Plan: docs/plans/accommodation-check-off.md
"""
from datetime import date, datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from app.models.action_plan import AccommodationAnswer, ActionPlanItem
from app.models.experiment import AccommodationBehavior
from app.models.patient import PatientParentContact

from tests.factories import answer_for, grant_patient_to, make_org, make_patient, make_plan, make_practitioner, put_on_action_plan
from tests.test_role_boundary import _parent_of

TODAY = date.today()


async def _family(db, shared=True, start=-2, end=5):
    org = await make_org(db)
    child = await make_patient(db, org)
    plan = await make_plan(db, org, patient=child)
    clinician = await make_practitioner(db, org)
    await grant_patient_to(db, child, clinician, owner=True)
    parent = await _parent_of(db, org, child)
    acc = AccommodationBehavior(treatment_plan_id=plan.id, organization_id=org.id, name="Lies down with them at bedtime")
    db.add(acc)
    await db.flush()
    action = await put_on_action_plan(db, child, clinician, [acc], starts_on=TODAY + timedelta(days=start),
                                      ends_on=TODAY + timedelta(days=end),
                                      published_at=datetime.now(timezone.utc) if shared else None)
    item = (await db.execute(select(ActionPlanItem).where(ActionPlanItem.action_plan_id == action.id))).scalar_one()
    return dict(org=org, child=child, plan=plan, clinician=clinician, parent=parent, acc=acc, action=action, item=item)


def _parent_put(api, f, answer="mostly"):
    api.sign_in_as(f["parent"])
    return api.put(f"/parent/action-plan-items/{f['item'].id}/answer", json={"answer": answer})


def _clinician_put(api, f, answer="mostly"):
    api.sign_in_as(f["clinician"].user)
    return api.put(f"/action-plan-items/{f['item'].id}/answer", json={"answer": answer})


async def _rows(db, f):
    return (await db.execute(select(AccommodationAnswer).where(
        AccommodationAnswer.action_plan_item_id == f["item"].id))).scalars().all()


async def test_the_parent_answers_changes_it_and_takes_it_back(api, db):
    f = await _family(db)
    r = await _parent_put(api, f)
    assert r.status_code == 200, r.text
    assert r.json()["items"][0]["answer"] == "mostly" and r.json()["done_count"] == 1
    assert (await _parent_put(api, f, "not_yet")).json()["items"][0]["answer"] == "not_yet"
    assert len(await _rows(db, f)) == 1
    r = await _parent_put(api, f, None)
    assert r.json()["items"][0]["answer"] is None and r.json()["done_count"] == 0


@pytest.mark.parametrize("bad", ["gave_in", "yes", ""])
async def test_only_the_three_answers(api, db, bad):
    f = await _family(db)
    assert (await _parent_put(api, f, bad)).status_code == 422
    assert (await _clinician_put(api, f, bad)).status_code == 422


async def test_each_parent_and_the_clinician_have_their_own(api, db):
    f = await _family(db)
    second = await _parent_of(db, f["org"], f["child"])
    await _parent_put(api, f, "mostly")
    api.sign_in_as(second)
    await api.put(f"/parent/action-plan-items/{f['item'].id}/answer", json={"answer": "every_time"})
    r = await _clinician_put(api, f, "not_yet")
    assert r.status_code == 200, r.text
    got = {(a["by"], a["email"], a["answer"]) for a in r.json()["items"][0]["answers"]}
    assert got == {("parent", f["parent"].email, "mostly"), ("parent", second.email, "every_time"),
                   ("clinician", None, "not_yet")}
    # The clinician taking theirs back leaves the parents'.
    r = await _clinician_put(api, f, None)
    assert {a["by"] for a in r.json()["items"][0]["answers"]} == {"parent"} and len(r.json()["items"][0]["answers"]) == 2


async def test_the_clinician_sees_the_parents_name_from_this_patients_contacts(api, db):
    """The Progress tab says "Rachel held the line", not the login email (Peter, 2026-12-09)."""
    f = await _family(db)
    second = await _parent_of(db, f["org"], f["child"])
    # The first parent is a contact on this child (email in another case); the second is only a
    # contact on another family's child, which must not name them here.
    other = await make_patient(db, f["org"])
    db.add_all([
        PatientParentContact(patient_id=f["child"].id, name="Rachel Carter", email=f["parent"].email.upper(), position=0),
        PatientParentContact(patient_id=other.id, name="Somebody Else", email=second.email, position=0),
        # The same email typed twice on this child must not list the answer twice.
        PatientParentContact(patient_id=f["child"].id, name="Rachel C.", email=f["parent"].email, position=1),
    ])
    await db.flush()
    await _parent_put(api, f, "mostly")
    api.sign_in_as(second)
    await api.put(f"/parent/action-plan-items/{f['item'].id}/answer", json={"answer": "every_time"})
    r = await _clinician_put(api, f, "not_yet")
    got = [(a["by"], a["email"], a["name"]) for a in r.json()["items"][0]["answers"]]
    assert sorted(got, key=str) == sorted([("parent", f["parent"].email, "Rachel Carter"), ("parent", second.email, None),
                                           ("clinician", None, None)], key=str)
    # A parent still gets only their own answer, with no names.
    r = await _parent_put(api, f, "mostly")
    assert "Rachel Carter" not in r.text and "answers" not in r.json()["items"][0]


async def test_clinicians_share_one_answer(api, db):
    f = await _family(db)
    colleague = await make_practitioner(db, f["org"])
    await grant_patient_to(db, f["child"], colleague)
    await _clinician_put(api, f, "mostly")
    api.sign_in_as(colleague.user)
    r = await api.put(f"/action-plan-items/{f['item'].id}/answer", json={"answer": "every_time"})
    assert [a["answer"] for a in r.json()["items"][0]["answers"]] == ["every_time"]


async def test_a_parent_sees_only_their_own(api, db):
    f = await _family(db)
    second = await _parent_of(db, f["org"], f["child"])
    await answer_for(db, f["acc"], second, "every_time")
    await _clinician_put(api, f, "not_yet")
    api.sign_in_as(f["parent"])
    r = await api.get("/parent/action-plan")
    item = r.json()["items"][0]
    assert item["answer"] is None and item["done"] is False and "answers" not in item
    assert second.email not in r.text and "every_time" not in r.text and "not_yet" not in r.text
    assert r.json()["done_count"] == 0
    assert (await api.get("/parent/accommodation-answers")).json() == []


async def test_the_child_sees_none_of_it(api, db):
    f = await _family(db)
    await _parent_put(api, f)
    api.sign_in_as(f["child"].user)
    r = await api.get("/patient/action-plan")
    assert r.status_code == 200 and "answer" not in r.text and f["acc"].name not in r.text
    assert (await api.put(f"/parent/action-plan-items/{f['item'].id}/answer", json={"answer": "mostly"})).status_code == 403


async def test_not_another_familys_line(api, db):
    mine, theirs = await _family(db), await _family(db)
    api.sign_in_as(mine["parent"])
    r = await api.put(f"/parent/action-plan-items/{theirs['item'].id}/answer", json={"answer": "mostly"})
    assert r.status_code == 404
    assert await _rows(db, theirs) == []


async def test_not_a_clinician_without_access(api, db):
    f = await _family(db)
    colleague = await make_practitioner(db, f["org"])
    api.sign_in_as(colleague.user)
    r = await api.put(f"/action-plan-items/{f['item'].id}/answer", json={"answer": "mostly"})
    assert r.status_code in (403, 404)
    assert await _rows(db, f) == []


async def test_nobody_answers_on_a_draft(api, db):
    f = await _family(db, shared=False)
    assert (await _parent_put(api, f)).status_code == 404
    assert (await _clinician_put(api, f)).status_code == 409


async def test_after_it_ends_both_can_answer_until_the_next_plan_then_only_the_clinician(api, db):
    f = await _family(db, start=-9, end=-2)
    assert (await _parent_put(api, f)).status_code == 200
    await put_on_action_plan(db, f["child"], f["clinician"], [f["acc"]], starts_on=TODAY,
                             ends_on=TODAY + timedelta(days=7), published_at=datetime.now(timezone.utc))
    assert (await _parent_put(api, f, "not_yet")).status_code == 404
    assert (await _clinician_put(api, f)).status_code == 200


async def test_only_an_accommodation_and_not_by_a_tick(api, db):
    f = await _family(db)
    reward = ActionPlanItem(action_plan_id=f["action"].id, kind="reward", text="Pick the movie")
    db.add(reward)
    await db.flush()
    api.sign_in_as(f["parent"])
    assert (await api.put(f"/parent/action-plan-items/{reward.id}/answer", json={"answer": "mostly"})).status_code == 404
    api.sign_in_as(f["clinician"].user)
    assert (await api.put(f"/action-plan-items/{reward.id}/answer", json={"answer": "mostly"})).status_code == 422
    assert (await api.put(f"/action-plan-items/{f['item'].id}/tick", json={"done": True})).status_code == 422


async def test_editing_the_plan_keeps_the_answers(api, db):
    f = await _family(db)
    await _parent_put(api, f)
    api.sign_in_as(f["clinician"].user)
    r = await api.put(f"/action-plans/{f['action'].id}", json={"items": [
        {"id": str(f["item"].id), "kind": "accommodation", "accommodation_behavior_id": str(f["acc"].id), "note": "New note"}]})
    assert r.status_code == 200, r.text
    assert [a["answer"] for a in r.json()["items"][0]["answers"]] == ["mostly"]


async def test_a_closed_patients_parent_reads_but_cannot_answer(api, db):
    f = await _family(db)
    await _parent_put(api, f)
    f["child"].closed_at = datetime.now(timezone.utc)
    await db.flush()
    assert (await _parent_put(api, f, "not_yet")).status_code == 403
    assert (await api.get("/parent/accommodation-answers")).json() == ["mostly"]


async def test_the_weekly_check_in_parent_experiments_and_the_status_are_gone(api, db):
    f = await _family(db)
    api.sign_in_as(f["parent"])
    for url in ("/parent/checkins", "/parent/experiments", "/parent/moments"):
        assert (await api.get(url)).status_code in (404, 405), url
    [a] = (await api.get("/parent/accommodations")).json()
    assert "this_week" not in a and "status" not in a
    api.sign_in_as(f["clinician"].user)
    base = f"/plans/{f['plan'].id}/accommodations"
    for url in (f"{base}/checkins", f"{base}/experiments", f"{base}/moments"):
        assert (await api.get(url)).status_code in (404, 405, 422), url
    r = await api.put(f"{base}/{f['acc'].id}", json={"status": "started"})
    assert r.status_code == 200 and "status" not in r.json()


async def test_moving_a_line_to_another_accommodation_drops_its_answers(api, db):
    f = await _family(db)
    await _parent_put(api, f)
    other = AccommodationBehavior(treatment_plan_id=f["plan"].id, organization_id=f["org"].id, name="Texts the teacher")
    db.add(other)
    await db.flush()
    api.sign_in_as(f["clinician"].user)
    r = await api.put(f"/action-plans/{f['action'].id}", json={"items": [
        {"id": str(f["item"].id), "kind": "accommodation", "accommodation_behavior_id": str(other.id)}]})
    assert r.status_code == 200, r.text
    assert r.json()["items"][0]["answers"] == []


async def test_not_before_the_plan_starts(api, db):
    f = await _family(db, start=2, end=9)
    assert (await _parent_put(api, f)).status_code == 404
    assert (await _clinician_put(api, f)).status_code == 409
