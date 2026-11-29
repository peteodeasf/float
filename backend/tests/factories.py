"""Minimal row builders.

Only what a ladder test needs: an org, a patient, a plan, situations, rungs. Everything is added
to the caller's session and flushed, never committed — the `db` fixture rolls the whole test back.
"""
import uuid
from datetime import datetime, timezone

from app.models.organization import Organization
from app.models.patient import PatientProfile, PractitionerProfile
from app.models.treatment import TreatmentPlan, TriggerSituation, AvoidanceBehavior
from app.models.user import User, UserRole


async def make_org(db) -> Organization:
    org = Organization(name=f"Test Org {uuid.uuid4().hex[:6]}", type="clinic", settings={})
    db.add(org)
    await db.flush()
    return org


async def _make_user(db, org, role: str) -> User:
    """A user plus its role row — the org and role live on `user_roles`, not on `users`."""
    u = User(
        email=f"{role}-{uuid.uuid4().hex[:8]}@test.invalid",
        password_hash="not-a-real-hash",
        # Someone already using Float, not someone partway through setup.
        setup_completed_at=datetime.now(timezone.utc),
    )
    db.add(u)
    await db.flush()
    db.add(UserRole(user_id=u.id, organization_id=org.id, role=role))
    await db.flush()
    return u


async def make_patient(db, org, name="Test Child") -> PatientProfile:
    """A child who can sign in. `.user` is the signing-in identity."""
    user = await _make_user(db, org, "patient")
    prof = PatientProfile(user_id=user.id, organization_id=org.id, name=name)
    db.add(prof)
    await db.flush()
    prof.user = user  # convenience for tests; not a mapped relationship
    return prof


async def make_practitioner(db, org, name: str = "Test Clinician") -> PractitionerProfile:
    """A clinician who can sign in. Returns the profile; `.user` is the signing-in identity."""
    user = await _make_user(db, org, "practitioner")
    prof = PractitionerProfile(user_id=user.id, organization_id=org.id, name=name)
    db.add(prof)
    await db.flush()
    prof.user = user  # convenience for tests; not a mapped relationship
    return prof


async def make_plan(db, org, patient=None) -> TreatmentPlan:
    """A plan, with the patient and practitioner rows it cannot exist without.

    Pass `patient` to attach the plan to a specific child — needed when a test has to know whose
    data it is.
    """
    if patient is None:
        pat_user = await _make_user(db, org, "patient")
        patient = PatientProfile(user_id=pat_user.id, organization_id=org.id, name="Test Patient")
    prac_user = await _make_user(db, org, "practitioner")
    practitioner = PractitionerProfile(
        user_id=prac_user.id, organization_id=org.id, name="Test Clinician"
    )
    db.add_all([patient, practitioner])
    await db.flush()

    plan = TreatmentPlan(
        patient_id=patient.id,
        organization_id=org.id,
        practitioner_id=practitioner.id,
        status="active",
    )
    db.add(plan)
    await db.flush()
    plan.patient = patient          # convenience for tests; not a mapped relationship
    plan.practitioner = practitioner
    return plan


async def make_situation(db, plan, name="A hard thing", dt=5, is_placeholder=False) -> TriggerSituation:
    s = TriggerSituation(
        treatment_plan_id=plan.id,
        organization_id=plan.organization_id,
        name=name,
        distress_thermometer_rating=dt,
        is_placeholder=is_placeholder,
    )
    db.add(s)
    await db.flush()
    return s


async def make_rung(db, situation=None, plan=None, name="a rung", dt=4,
                    behavior_type="safety", parent=None) -> AvoidanceBehavior:
    org_id = (situation or plan).organization_id
    b = AvoidanceBehavior(
        trigger_situation_id=situation.id if situation else None,
        treatment_plan_id=(plan.id if plan else (situation.treatment_plan_id if situation else None)),
        organization_id=org_id,
        name=name,
        behavior_type=behavior_type,
        distress_thermometer_when_refraining=dt,
        parent_behavior_id=parent.id if parent else None,
    )
    db.add(b)
    await db.flush()
    return b


async def grant_patient_to(db, patient, practitioner, granted_by=None, owner=False):
    """Give a clinician access to a patient. Without this a clinician sees nothing but their own
    patients, which is the point of `patient_access_grants`.

    `owner=True` also makes them the patient's own clinician, which is what production does when a
    clinician adds a patient. Only the owner or a clinic admin may change who has access, so a test
    about granting or revoking needs one.
    """
    from app.models.patient import PatientAccessGrant
    if owner:
        patient.primary_practitioner_id = practitioner.id
    grant = PatientAccessGrant(
        patient_id=patient.id,
        practitioner_id=practitioner.id,
        organization_id=patient.organization_id,
        granted_by_practitioner_id=granted_by.id if granted_by else None,
    )
    db.add(grant)
    await db.flush()
    return grant


async def make_org_admin(db, org):
    """A clinician who is an admin of this institution, and so sees every patient in it."""
    from app.models.user import UserRole
    from sqlalchemy import select
    prof = await make_practitioner(db, org)
    result = await db.execute(
        select(UserRole).where(UserRole.user_id == prof.user.id)
    )
    for role in result.scalars().all():
        role.is_org_admin = True
    await db.flush()
    return prof


async def make_float_admin(db) -> User:
    """Someone on Float's own team, who uses the admin app."""
    return await _make_user(db, await make_org(db), "admin")


async def make_practice_manager(db, org) -> User:
    """An office manager: a practice admin with no clinician profile."""
    from sqlalchemy import select
    from app.models.practice import PracticeManagerProfile
    user = await _make_user(db, org, "practice_manager")
    role = (await db.execute(select(UserRole).where(UserRole.user_id == user.id))).scalar_one()
    role.is_org_admin = True
    db.add(PracticeManagerProfile(user_id=user.id, organization_id=org.id, name="Morgan Office"))
    await db.flush()
    return user


async def put_on_action_plan(db, patient, clinician, accommodations, *, starts_on, ends_on, published_at):
    """Accommodations on one action plan. published_at=None is a draft the family never sees."""
    from sqlalchemy import select

    from datetime import datetime, timezone

    from app.models.action_plan import ActionPlan, ActionPlanItem
    number = len((await db.execute(select(ActionPlan.id).where(ActionPlan.patient_id == patient.id))).all()) + 1
    plan = ActionPlan(patient_id=patient.id, organization_id=patient.organization_id,
                      practitioner_id=clinician.id, session_number=number,
                      session_date=starts_on, ends_on=ends_on, published_at=published_at)
    db.add(plan)
    await db.flush()
    db.add_all([ActionPlanItem(action_plan_id=plan.id, kind="accommodation", accommodation_behavior_id=a.id,
                                   created_at=published_at or datetime.now(timezone.utc))
                for a in accommodations])
    await db.flush()
    return plan


async def answer_for(db, acc, user, answer="mostly", by="parent"):
    """An answer on every action plan line the accommodation is on."""
    from sqlalchemy import select

    from app.models.action_plan import AccommodationAnswer, ActionPlanItem
    for item_id in (await db.execute(select(ActionPlanItem.id).where(
            ActionPlanItem.accommodation_behavior_id == acc.id))).scalars().all():
        db.add(AccommodationAnswer(action_plan_item_id=item_id, answered_by=by, user_id=user.id, answer=answer))
    await db.flush()
