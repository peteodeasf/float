"""Deleting a patient from the admin app.

The delete used to remove a fixed list of about fifteen tables. Every table added after that list
was written and pointed at the patient without ON DELETE CASCADE made the final delete fail on a
foreign key, so the admin's Delete did nothing but return a 500.

Two kinds of test here:

- Hand-built patients with the data a real, worked-on patient has. These say what must happen
  (everything of the child's goes; a parent keeps their account and their other child).
- One test that walks the models, puts a row in EVERY table that leads back to the patient, and
  checks the delete clears it. A table added next month is picked up by that test with no edit,
  so it cannot break the delete without a test failing.
"""
import uuid
from decimal import Decimal
from datetime import date, datetime, timezone

import pytest
import sqlalchemy as sa
from sqlalchemy import select, text

from app.core.database import Base
from app.models.downward_arrow import DownwardArrow
from app.models.experiment import AccommodationBehavior, AccommodationMoment, Experiment
from app.models.formulation import ClinicalFormulation
from app.models.guide_progress import GuideProgress
from app.models.insight import PatientInsight
from app.models.ladder import ExposureLadder, LadderRung
from app.models.message import Message
from app.models.monitoring import MonitoringForm, MonitoringRecipient
from app.models.notification import Notification
from app.models.patient import ParentPatientLink, PatientProfile
from app.models.session_note import SessionNote
from app.models.user import User, UserRole
from tests.factories import (
    _make_user,
    answer_for,
    grant_patient_to,
    make_float_admin,
    make_org,
    make_plan,
    make_rung,
    make_situation,
    put_on_action_plan,
)


async def _worked_on_patient(db, org, parent=None):
    """A child with a plan, a ladder, exposures, a case summary, notes and a parent."""
    plan = await make_plan(db, org)
    patient, clinician = plan.patient, plan.practitioner
    await grant_patient_to(db, patient, clinician, owner=True)
    situation = await make_situation(db, plan)
    rung = await make_rung(db, situation=situation)
    ladder = ExposureLadder(trigger_situation_id=situation.id, organization_id=org.id)
    db.add(ladder)
    await db.flush()
    ladder_rung = LadderRung(ladder_id=ladder.id, organization_id=org.id, rung_order=1,
                             avoidance_behavior_id=rung.id)
    db.add(ladder_rung)
    await db.flush()

    if parent is None:
        parent = await _make_user(db, org, "parent")
    acc = AccommodationBehavior(treatment_plan_id=plan.id, organization_id=org.id,
                                name="Answers every what-if", parent_user_id=parent.id)
    db.add(acc)
    await db.flush()

    db.add_all([
        ParentPatientLink(parent_user_id=parent.id, patient_id=patient.id, organization_id=org.id),
        Experiment(patient_id=patient.id, organization_id=org.id, ladder_rung_id=ladder_rung.id,
                   avoidance_behavior_id=rung.id),
        # An arrow keyed only on the patient, with no situation — the old delete missed these.
        DownwardArrow(patient_id=patient.id, organization_id=org.id),
        ClinicalFormulation(patient_id=patient.id, organization_id=org.id,
                            practitioner_id=clinician.id),
        GuideProgress(patient_id=patient.id, organization_id=org.id),
        Notification(patient_id=patient.id, organization_id=org.id, type="test", content="hello"),
        PatientInsight(patient_id=patient.id, organization_id=org.id, kind="situation",
                       name="School", normalized_name="school"),
        SessionNote(patient_id=patient.id, organization_id=org.id, practitioner_id=clinician.id,
                    content="Session one"),
        Message(patient_id=patient.id, organization_id=org.id, sender_user_id=parent.id,
                recipient_user_id=clinician.user_id, content="A question"),
        AccommodationMoment(treatment_plan_id=plan.id, parent_user_id=parent.id,
                            organization_id=org.id, held=True, accommodation_id=acc.id),
    ])
    form = MonitoringForm(patient_id=patient.id, organization_id=org.id,
                          access_token=uuid.uuid4().hex)
    db.add(form)
    await db.flush()
    db.add(MonitoringRecipient(monitoring_form_id=form.id, access_token=uuid.uuid4().hex))
    await db.flush()

    now = datetime.now(timezone.utc)
    await put_on_action_plan(db, patient, clinician, [acc], starts_on=date.today(),
                             ends_on=date.today(), published_at=now)
    await answer_for(db, acc, parent)
    return patient, clinician, parent


async def _count(db, sql, **params):
    return (await db.execute(text(sql), params)).scalar()


@pytest.mark.asyncio
async def test_admin_can_delete_a_patient_who_has_been_worked_on(api, db):
    org = await make_org(db)
    patient, clinician, parent = await _worked_on_patient(db, org)
    patient_user_id = patient.user_id
    admin = await make_float_admin(db)
    api.sign_in_as(admin)

    r = await api.delete(f"/admin/patients/{patient.id}")

    assert r.status_code == 200, r.text
    pid, uid = str(patient.id), str(patient_user_id)
    assert await _count(db, "SELECT count(*) FROM patient_profiles WHERE id = :p", p=pid) == 0
    assert await _count(db, "SELECT count(*) FROM users WHERE id = :u", u=uid) == 0
    for table in ("treatment_plans", "experiments", "downward_arrows", "clinical_formulations",
                  "guide_progress", "notifications", "patient_insights", "session_notes",
                  "messages", "monitoring_forms", "action_plans", "parent_patient_links",
                  "patient_access_grants"):
        assert await _count(db, f"SELECT count(*) FROM {table} WHERE patient_id = :p", p=pid) == 0, table
    # The parent and the clinician are other people: their accounts stay.
    assert await _count(db, "SELECT count(*) FROM users WHERE id = :u", u=str(parent.id)) == 1
    assert await _count(db, "SELECT count(*) FROM practitioner_profiles WHERE id = :c",
                        c=str(clinician.id)) == 1


@pytest.mark.asyncio
async def test_a_parent_of_two_children_keeps_the_other_child(api, db):
    org = await make_org(db)
    parent = await _make_user(db, org, "parent")
    deleted, _, _ = await _worked_on_patient(db, org, parent=parent)
    kept, _, _ = await _worked_on_patient(db, org, parent=parent)
    admin = await make_float_admin(db)
    api.sign_in_as(admin)

    r = await api.delete(f"/admin/patients/{deleted.id}")

    assert r.status_code == 200, r.text
    links = (await db.execute(select(ParentPatientLink.patient_id).where(
        ParentPatientLink.parent_user_id == parent.id))).scalars().all()
    assert links == [kept.id]
    assert (await db.get(User, parent.id)) is not None
    roles = (await db.execute(select(UserRole.role).where(UserRole.user_id == parent.id))).scalars().all()
    assert roles == ["parent"]
    # The other child's plan, and the parent's work on it, are untouched.
    assert await _count(db, "SELECT count(*) FROM treatment_plans WHERE patient_id = :p",
                        p=str(kept.id)) == 1
    assert await _count(
        db,
        "SELECT count(*) FROM accommodation_behaviors ab JOIN treatment_plans tp "
        "ON tp.id = ab.treatment_plan_id WHERE tp.patient_id = :p", p=str(kept.id)) == 1


@pytest.mark.asyncio
async def test_deleting_a_patient_who_does_not_exist_is_a_404(api, db):
    api.sign_in_as(await make_float_admin(db))
    r = await api.delete(f"/admin/patients/{uuid.uuid4()}")
    assert r.status_code == 404


@pytest.mark.asyncio
async def test_a_login_that_is_also_a_clinician_keeps_the_clinicians_patients(api, db):
    """Test data can have one login that is both a patient and a clinician. Deleting the patient
    must not follow that login into the clinician's profile and delete their patients."""
    from app.models.patient import PractitionerProfile
    org = await make_org(db)
    patient, _, _ = await _worked_on_patient(db, org)
    db.add(UserRole(user_id=patient.user_id, organization_id=org.id, role="practitioner"))
    clinician = PractitionerProfile(user_id=patient.user_id, organization_id=org.id, name="Dr. Both")
    db.add(clinician)
    await db.flush()
    other_plan = await make_plan(db, org)
    other_plan.practitioner_id = clinician.id
    other_plan.patient.primary_practitioner_id = clinician.id
    await db.flush()
    api.sign_in_as(await make_float_admin(db))

    r = await api.delete(f"/admin/patients/{patient.id}")

    assert r.status_code == 200, r.text
    assert await _count(db, "SELECT count(*) FROM patient_profiles WHERE id = :p", p=str(patient.id)) == 0
    assert (await db.get(User, patient.user_id)) is not None
    roles = (await db.execute(select(UserRole.role).where(
        UserRole.user_id == patient.user_id))).scalars().all()
    assert roles == ["practitioner"]
    assert await _count(db, "SELECT count(*) FROM treatment_plans WHERE id = :t",
                        t=str(other_plan.id)) == 1
    assert await _count(db, "SELECT count(*) FROM patient_profiles WHERE id = :p",
                        p=str(other_plan.patient.id)) == 1


# ── Every table that leads back to a patient ─────────────────────────────────

# Tables a patient's account can never have a row in, so the walk does not go through them.
# A child's user account is never a clinician or an office manager.
NOT_A_PATIENTS = {"practitioner_profiles", "practice_manager_profiles"}

ROOTS = ("patient_profiles", "users")


def _tables_leading_to_a_patient():
    """Every table with a foreign-key path back to patient_profiles or users."""
    tables = Base.metadata.tables
    reached = set(ROOTS)
    changed = True
    while changed:
        changed = False
        for t in tables.values():
            if t.name in reached or t.name in NOT_A_PATIENTS:
                continue
            if any(fk.column.table.name in reached for fk in t.foreign_keys):
                reached.add(t.name)
                changed = True
    return reached


def _filler(column: sa.Column):
    """A value that satisfies the column's type. Overridden below where a check constraint
    wants something specific."""
    if isinstance(column.type, sa.Enum):
        return column.type.enums[0]
    py = column.type.python_type
    if py is bool:
        return False
    if py is int:
        return 1
    if py in (float, Decimal):
        return py(1)
    if py is datetime:
        return datetime.now(timezone.utc)
    if py is date:
        return date.today()
    if py is dict:
        return {}
    if py is list:
        return []
    if py is uuid.UUID:
        return uuid.uuid4()
    return f"x-{uuid.uuid4().hex[:8]}"


def _required(t):
    """Values for the NOT NULL columns that have no default and are not foreign keys."""
    return {c.name: _filler(c) for c in t.columns
            if not c.nullable and c.default is None and c.server_default is None
            and not c.foreign_keys and not (c.primary_key and c.autoincrement is True)}


async def _insert(db, t, values):
    return dict((await db.execute(t.insert().values(**values).returning(*t.c))).mappings().one())


@pytest.mark.asyncio
async def test_every_table_that_leads_to_a_patient_is_cleared(api, db):
    """Put one row in every table that points (directly or through other tables) at the patient
    or their account, delete the patient, and check every one of those rows is gone — or, for a
    row that only remembers who did something (ON DELETE SET NULL), that it no longer names them.

    If this fails on a new table: either the delete misses it, or the filler cannot build a row
    for it. Fix the filler (add an override), never drop the table from the walk."""
    tables = Base.metadata.tables
    org = await make_org(db)
    plan = await make_plan(db, org)
    patient = plan.patient

    async def row_of(table, pk):
        t = tables[table]
        return dict((await db.execute(select(t).where(t.c.id == pk))).mappings().one())

    # Rows that are not the patient's but that some NOT NULL foreign keys need.
    others = {"organizations": await row_of("organizations", org.id),
              "practitioner_profiles": await row_of("practitioner_profiles", plan.practitioner.id)}
    for table in ("tools", "tags"):
        others[table] = await _insert(db, tables[table], _required(tables[table]))
    others["tool_examples"] = await _insert(
        db, tables["tool_examples"],
        {**_required(tables["tool_examples"]), "tool_id": others["tools"]["id"]})

    # The patient's own rows, one per table. A patient has one open plan at a time, so the plan
    # make_plan built is the one used.
    mine = {"patient_profiles": await row_of("patient_profiles", patient.id),
            "users": await row_of("users", patient.user_id),
            "treatment_plans": await row_of("treatment_plans", plan.id)}
    pending = [tables[name] for name in sorted(_tables_leading_to_a_patient() - set(mine))]
    while pending:
        # Next: a table whose NOT NULL foreign keys all point at rows that exist already.
        t = next((t for t in pending
                  if all(fk.column.table.name in mine or fk.column.table.name in others
                         for c in t.columns if not c.nullable for fk in c.foreign_keys)), None)
        if t is None:
            pytest.fail(f"no row can be built first in: {[t.name for t in pending]}")
        pending.remove(t)
        values = _required(t)
        for c in t.columns:
            for fk in c.foreign_keys:
                target = fk.column.table.name
                source = mine.get(target) or others.get(target)
                if source is not None:
                    values[c.name] = source[fk.column.name]
        values.update(_OVERRIDES.get(t.name, {}))
        try:
            async with db.begin_nested():
                mine[t.name] = await _insert(db, t, values)
        except Exception as e:  # noqa: BLE001 — name the table, so the fix is obvious
            pytest.fail(f"could not build a test row in {t.name}: add it to _OVERRIDES. {e}")

    assert len(mine) >= 40, sorted(mine)  # the walk found the tables; it did not quietly stop

    api.sign_in_as(await make_float_admin(db))
    r = await api.delete(f"/admin/patients/{patient.id}")
    assert r.status_code == 200, r.text

    outcome = {}
    for name, before in mine.items():
        t = tables[name]
        row = (await db.execute(select(t).where(
            *[c == before[c.name] for c in t.primary_key.columns]))).mappings().first()
        if row is None:
            outcome[name] = DELETED
            continue
        # A row may stay only if it no longer points at anything of the patient's.
        still_points = [c.name for c in t.columns for fk in c.foreign_keys
                        if fk.column.table.name in mine
                        and row[c.name] == mine[fk.column.table.name][fk.column.name]]
        outcome[name] = f"STILL POINTS AT THE PATIENT: {still_points}" if still_points else UNLINKED
    assert outcome == WHAT_HAPPENS, (
        "A table that leads to a patient is new, or what happens to it changed. Decide whether a "
        "deleted patient's rows in it should go (DELETED) or stay without naming them (UNLINKED), "
        "write that in WHAT_HAPPENS, and say so in the PR."
    )


DELETED = "deleted"
UNLINKED = "kept, no longer names the patient"

# What happens to each table when a patient is deleted. Written out by hand on purpose: a new
# table that points at a patient fails the test above until someone decides this for it.
WHAT_HAPPENS: dict[str, str] = {
    # The child's own data, and their account.
    "accommodation_answers": DELETED,
    "accommodation_behaviors": DELETED,
    "accommodation_checkins": DELETED,
    "accommodation_moments": DELETED,
    "accommodation_notes": DELETED,
    "action_plan_items": DELETED,
    "action_plans": DELETED,
    "ai_suggestions": DELETED,
    "avoidance_behaviors": DELETED,
    "clinical_formulations": DELETED,
    "downward_arrows": DELETED,
    "experiments": DELETED,
    "exposure_ladders": DELETED,
    "guide_progress": DELETED,
    "ladder_review_flags": DELETED,
    "ladder_rungs": DELETED,
    "messages": DELETED,
    "monitoring_entries": DELETED,
    "monitoring_forms": DELETED,
    "monitoring_notes": DELETED,
    "monitoring_recipients": DELETED,
    "notifications": DELETED,
    "parent_experiments": DELETED,
    "parent_patient_links": DELETED,
    "patient_access_grants": DELETED,
    "patient_insights": DELETED,
    "patient_parent_contacts": DELETED,
    "patient_profiles": DELETED,
    "reminders_sent": DELETED,
    "session_notes": DELETED,
    "session_recordings": DELETED,
    "setup_links": DELETED,
    "tool_highlights": DELETED,
    "tool_opens": DELETED,
    "treatment_plans": DELETED,
    "trigger_situation_tags": DELETED,
    "trigger_situations": DELETED,
    "user_roles": DELETED,
    "users": DELETED,
    # The record of who opened this child's file. It goes with the child today, because the
    # foreign key would otherwise block the delete. Whether it should outlive the child is an open
    # question for Peter (backlog: "No rule for what happens to data when someone leaves").
    "patient_access_log": DELETED,
    # Rows that only remember which account did something. They are not the child's.
    "access_requests": UNLINKED,
    "agreement_acceptances": UNLINKED,
    "clinician_feedback": UNLINKED,
}


# Values the generic filler cannot guess (check constraints and the like).
_OVERRIDES: dict[str, dict] = {
    "action_plan_items": {"kind": "exposure"},
    "accommodation_answers": {"answer": "mostly", "answered_by": "parent"},
    # A child's login has only the patient role; any other role keeps the account (tested above).
    "user_roles": {"role": "patient"},
}
