import logging
import secrets
import string
import traceback
import uuid
from datetime import datetime, timezone, timedelta
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, status, Request, Query
from pydantic import BaseModel, EmailStr
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, or_, delete

from app.core.database import get_db
from app.core.dependencies import get_current_user
from app.core.security import hash_password
from app.core.config import settings
from app.models.user import User, UserRole
from app.models.organization import Organization
from app.models.practice import PracticeManagerProfile
from app.services import practice_service
from app.models.patient import (
    PractitionerProfile,
    PatientProfile,
    ParentPatientLink,
    PatientAccessLog,
    PatientParentContact,
)
from app.models.experiment import Experiment
from app.models.message import Message
from app.models.session_note import SessionNote
from app.models.downward_arrow import DownwardArrow
from app.models.monitoring import MonitoringForm, MonitoringEntry
from app.models.treatment import TreatmentPlan, TriggerSituation, AvoidanceBehavior
from app.models.formulation import ClinicalFormulation
from app.schemas.patient import PatientCreate, PatientUpdate, PatientResponse, PatientListResponse, ParentContactOut
from app.services.email_service import send_teen_invitation_email, send_parent_invitation_email
from app.services.codesign_viewers import can_view_codesign
from app.schemas.experiment import ExperimentCreate, ExperimentBeforeState, ExperimentAfterState
from app.models.session_note import SessionNote
from app.models.message import Message
from app.models.experiment import Experiment
from app.services.patient_phase import LABELS, Phase, phase_of
from app.core.behavior_types import LADDER_TYPES, OBSERVATION, SAFETY_QUESTION_TYPES
from app.services.attention_service import attention_for
from app.services.patient_access_service import (
    accessible_patient_ids,
    is_institution_admin,
    patient_id_of_arrow,
    patient_id_of_behavior,
    patient_id_of_ladder,
    patient_id_of_rung,
    patient_id_of_situation,
    patient_of_record,
    get_patient_for_practitioner,
    grant_access,
    list_grants,
    may_manage_access,
    revoke_access,
    set_owner,
)
from app.services.patient_service import (
    create_patient,
    get_patients_for_practitioner,
    get_patient_by_id
)
from app.services.experiment_service import (
    create_experiment,
    create_experiment_for_behavior,
    save_before_state,
    save_after_state,
    commit_experiment,
    mark_too_hard,
    notify_clinician_completed,
)


class TooHardRequest(BaseModel):
    reason: Optional[str] = None
    # When, for the teen data testing page only. Refused unless TEEN_DATA_TESTING is on
    # (app/core/teen_testing.py). Left out, it is now.
    at: Optional[datetime] = None


class InviteTeenRequest(BaseModel):
    email: EmailStr


class InviteParentRequest(BaseModel):
    email: EmailStr


logger = logging.getLogger(__name__)


def _generate_temp_password(length: int = 12) -> str:
    alphabet = string.ascii_letters + string.digits
    return ''.join(secrets.choice(alphabet) for _ in range(length))


router = APIRouter(prefix="/patients", tags=["patients"])
patient_router = APIRouter(prefix="/patient", tags=["patient"])
# Its own prefix rather than a path under /patients, so it cannot be shadowed by
# /patients/{patient_id} — a literal segment declared after a UUID route is unreachable.
practitioners_router = APIRouter(prefix="/practitioners", tags=["practitioners"])


async def get_practitioner_context(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> tuple[User, PractitionerProfile]:
    row = (await db.execute(
        select(PractitionerProfile, Organization)
        .join(Organization, Organization.id == PractitionerProfile.organization_id)
        .where(PractitionerProfile.user_id == current_user.id)
    )).first()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Practitioner profile not found"
        )
    practitioner, organization = row
    # Nobody uses the clinician app until their setup is finished and their practice is active.
    practice_service.require_ready(current_user, organization)
    return current_user, practitioner


async def get_permitted_patient(
    patient_id: uuid.UUID,
    request: Request,
    context: tuple = Depends(get_practitioner_context),
    db: AsyncSession = Depends(get_db),
) -> PatientProfile:
    """The patient named in the path, if this clinician is allowed to see them. Otherwise 404.

    Declared as a dependency rather than called inside each handler on purpose. The gap this fixes
    was that a check buried in a handler is easy to leave out — 21 of the 37 clinician endpoints
    taking a patient_id never called the patient lookup at all, and scoped their own tables by
    organization instead. A missing Depends() is visible in the signature during review; a missing
    function call is not.
    """
    user, practitioner = context
    return await get_patient_for_practitioner(db, patient_id, user.id, practitioner, request)


async def get_permitted_plan(
    plan_id: uuid.UUID,
    request: Request,
    context: tuple = Depends(get_practitioner_context),
    db: AsyncSession = Depends(get_db),
) -> TreatmentPlan:
    """A treatment plan the caller may see, resolved through the patient it belongs to."""
    user, practitioner = context
    patient_id = await patient_of_record(db, TreatmentPlan, plan_id)
    await get_patient_for_practitioner(db, patient_id, user.id, practitioner, request)
    result = await db.execute(select(TreatmentPlan).where(TreatmentPlan.id == plan_id))
    return result.scalar_one()


async def _require(db, context, patient_id: uuid.UUID, request=None) -> None:
    user, practitioner = context
    await get_patient_for_practitioner(db, patient_id, user.id, practitioner, request)


async def get_permitted_situation(
    situation_id: uuid.UUID,
    request: Request,
    context: tuple = Depends(get_practitioner_context),
    db: AsyncSession = Depends(get_db),
) -> None:
    await _require(db, context, await patient_id_of_situation(db, situation_id), request)


async def get_permitted_trigger(
    trigger_id: uuid.UUID,
    request: Request,
    context: tuple = Depends(get_practitioner_context),
    db: AsyncSession = Depends(get_db),
) -> None:
    await _require(db, context, await patient_id_of_situation(db, trigger_id), request)


async def get_permitted_behavior(
    behavior_id: uuid.UUID,
    request: Request,
    context: tuple = Depends(get_practitioner_context),
    db: AsyncSession = Depends(get_db),
) -> None:
    await _require(db, context, await patient_id_of_behavior(db, behavior_id), request)


async def get_permitted_ladder(
    ladder_id: uuid.UUID,
    request: Request,
    context: tuple = Depends(get_practitioner_context),
    db: AsyncSession = Depends(get_db),
) -> None:
    await _require(db, context, await patient_id_of_ladder(db, ladder_id), request)


async def get_permitted_rung(
    rung_id: uuid.UUID,
    request: Request,
    context: tuple = Depends(get_practitioner_context),
    db: AsyncSession = Depends(get_db),
) -> None:
    await _require(db, context, await patient_id_of_rung(db, rung_id), request)


async def get_permitted_arrow(
    arrow_id: uuid.UUID,
    request: Request,
    context: tuple = Depends(get_practitioner_context),
    db: AsyncSession = Depends(get_db),
) -> None:
    await _require(db, context, await patient_id_of_arrow(db, arrow_id), request)


async def get_permitted_note(
    note_id: uuid.UUID,
    request: Request,
    context: tuple = Depends(get_practitioner_context),
    db: AsyncSession = Depends(get_db),
) -> None:
    await _require(db, context, await patient_of_record(db, SessionNote, note_id), request)


async def get_permitted_experiment_access(
    experiment_id: uuid.UUID,
    request: Request,
    context: tuple = Depends(get_practitioner_context),
    db: AsyncSession = Depends(get_db),
) -> None:
    await _require(db, context, await patient_of_record(db, Experiment, experiment_id), request)


async def get_permitted_message_access(
    message_id: uuid.UUID,
    request: Request,
    context: tuple = Depends(get_practitioner_context),
    db: AsyncSession = Depends(get_db),
) -> None:
    await _require(db, context, await patient_of_record(db, Message, message_id), request)


CLOSED_DETAIL = "Treatment is closed"


def _refuse_writes_when_closed(patient: PatientProfile, request: Request | None) -> None:
    """A closed patient can still read; they cannot change anything.

    Closing switches off the child's and the parent's apps (Peter, 2026-08-31) — they should not
    carry on using them unsupervised once a clinician has ended the case. But they are NOT locked
    out at the login screen: they sign in, and find nothing to do, with "All done for now" instead
    of their tasks. That needs reads to keep working, so only writes are refused.

    Reads and writes are split on the HTTP method rather than route by route, so a route added
    later is covered without anyone remembering.
    """
    if patient.closed_at is None or request is None:
        return
    if request.method in ("GET", "HEAD", "OPTIONS"):
        return
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=CLOSED_DETAIL)


async def get_patient_context(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> tuple[User, PatientProfile]:
    result = await db.execute(
        select(PatientProfile).where(PatientProfile.user_id == current_user.id)
    )
    patient = result.scalar_one_or_none()
    if not patient:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Patient profile not found"
        )
    _refuse_writes_when_closed(patient, request)
    return current_user, patient


async def get_parent_context(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> tuple[User, list[PatientProfile]]:
    """A parent and the child(ren) they're linked to (via parent_patient_links).

    MVP is single-child, but returns all links so sibling support is additive.
    """
    result = await db.execute(
        select(PatientProfile)
        .join(ParentPatientLink, ParentPatientLink.patient_id == PatientProfile.id)
        .where(ParentPatientLink.parent_user_id == current_user.id)
    )
    children = list(result.scalars().all())
    if not children:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No linked patient found for this parent"
        )
    for child in children:
        _refuse_writes_when_closed(child, request)
    return current_user, children


async def _compute_patient_list_metrics(db: AsyncSession, patient: PatientProfile) -> dict:
    """Compute treatment-journey progress and needs-attention metrics for the patient list."""
    pid = patient.id
    now = datetime.now(timezone.utc)
    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    seven_days_ago = now - timedelta(days=7)

    # --- Monitoring form / entries ---
    forms = (await db.execute(
        select(MonitoringForm.id, MonitoringForm.sent_at).where(MonitoringForm.patient_id == pid)
    )).all()
    form_ids = [f.id for f in forms]
    monitoring_form_sent = any(f.sent_at is not None for f in forms)

    monitoring_entries_count = 0
    last_entry_at = None
    if form_ids:
        monitoring_entries_count = (await db.execute(
            select(func.count()).select_from(MonitoringEntry).where(
                MonitoringEntry.monitoring_form_id.in_(form_ids),
                MonitoringEntry.is_draft.is_(False),
            )
        )).scalar_one()
        last_entry_at = (await db.execute(
            select(func.max(MonitoringEntry.created_at)).where(
                MonitoringEntry.monitoring_form_id.in_(form_ids)
            )
        )).scalar_one()

    # --- Treatment plan / trigger situations / behaviors ---
    plan = (await db.execute(
        select(TreatmentPlan).where(TreatmentPlan.patient_id == pid)
        .order_by(TreatmentPlan.created_at.desc())
    )).scalars().first()
    plan_status = plan.status if plan else None

    situation_count = 0
    has_active_situation_with_behaviors = False
    if plan:
        situation_count = (await db.execute(
            select(func.count()).select_from(TriggerSituation).where(
                TriggerSituation.treatment_plan_id == plan.id,
                TriggerSituation.is_placeholder.is_(False),
            )
        )).scalar_one()
        has_active_situation_with_behaviors = (await db.execute(
            select(TriggerSituation.id)
            .join(AvoidanceBehavior, AvoidanceBehavior.trigger_situation_id == TriggerSituation.id)
            .where(
                TriggerSituation.treatment_plan_id == plan.id,
                TriggerSituation.is_active.is_(True),
                TriggerSituation.is_placeholder.is_(False),
            )
            .limit(1)
        )).first() is not None

    # --- Session notes ---
    note_types = {row[0] for row in (await db.execute(
        select(SessionNote.session_type).where(SessionNote.patient_id == pid).distinct()
    )).all()}
    has_consultation_1_note = 'consultation_1' in note_types
    has_consultation_2_note = 'consultation_2' in note_types
    has_weekly_note = 'weekly_session' in note_types

    # --- Downward arrows ---
    da_facilitators = {row[0] for row in (await db.execute(
        select(DownwardArrow.facilitated_by).where(DownwardArrow.patient_id == pid).distinct()
    )).all()}
    has_parent_da = 'parent' in da_facilitators
    has_patient_da = 'practitioner' in da_facilitators

    # --- Experiments ---
    completed_experiment_count = (await db.execute(
        select(func.count()).select_from(Experiment).where(
            Experiment.patient_id == pid, Experiment.status == 'completed'
        )
    )).scalar_one()
    overdue_experiment_count = (await db.execute(
        select(func.count()).select_from(Experiment).where(
            Experiment.patient_id == pid,
            Experiment.status == 'committed',
            Experiment.scheduled_date.is_not(None),
            Experiment.scheduled_date < today_start,
        )
    )).scalar_one()
    recent_activity_exists = (await db.execute(
        select(Experiment.id).where(
            Experiment.patient_id == pid,
            or_(
                Experiment.created_at >= seven_days_ago,
                Experiment.committed_at >= seven_days_ago,
            ),
        ).limit(1)
    )).first() is not None
    active_plan_with_no_recent_activity = (plan_status == 'active') and not recent_activity_exists

    # --- Last activity (most recent of several sources, falling back to created_at) ---
    last_exp_at = (await db.execute(
        select(func.max(Experiment.created_at)).where(Experiment.patient_id == pid)
    )).scalar_one()
    last_note_at = (await db.execute(
        select(func.max(SessionNote.created_at)).where(SessionNote.patient_id == pid)
    )).scalar_one()
    last_msg_at = (await db.execute(
        select(func.max(Message.created_at)).where(Message.patient_id == pid)
    )).scalar_one()
    candidates = [c for c in [last_exp_at, last_note_at, last_msg_at, last_entry_at, patient.created_at] if c is not None]
    last_activity_at = max(candidates) if candidates else patient.created_at

    has_any_session_note = bool(note_types)

    phase = phase_of(
        is_closed=patient.closed_at is not None,
        in_maintenance=patient.maintenance_at is not None,
        plan_status=plan_status,
        monitoring_entries_count=monitoring_entries_count,
        has_any_session_note=has_any_session_note,
        monitoring_form_sent=monitoring_form_sent,
    )

    return {
        'last_activity_at': last_activity_at,
        'has_monitoring_form': monitoring_form_sent,
        'situation_count': situation_count,
        'has_consultation_1_note': has_consultation_1_note,
        'has_parent_da': has_parent_da,
        'has_consultation_2_note': has_consultation_2_note,
        'has_patient_da': has_patient_da,
        'has_active_situation_with_behaviors': has_active_situation_with_behaviors,
        'plan_status': plan_status,
        'teen_invited': patient.teen_invited_at is not None,
        'completed_experiment_count': completed_experiment_count,
        'has_weekly_note': has_weekly_note,
        'overdue_experiment_count': overdue_experiment_count,
        'active_plan_with_no_recent_activity': active_plan_with_no_recent_activity,
        'monitoring_entries_count': monitoring_entries_count,
        'monitoring_form_sent': monitoring_form_sent,
        'phase': phase.value,
        'phase_label': LABELS[phase],
        'closed_at': patient.closed_at,
    }


@router.get("", response_model=list[PatientListResponse])
async def list_patients(
    context: tuple = Depends(get_practitioner_context),
    db: AsyncSession = Depends(get_db)
):
    user, practitioner = context
    permitted_ids = await accessible_patient_ids(db, user.id, practitioner)
    patients = await get_patients_for_practitioner(
        db, practitioner.id, practitioner.organization_id, permitted_ids
    )
    result = []
    for patient in patients:
        user_result = await db.execute(
            select(User).where(User.id == patient.user_id)
        )
        user = user_result.scalar_one()
        metrics = await _compute_patient_list_metrics(db, patient)
        result.append(PatientListResponse(
            id=patient.id,
            name=patient.name,
            email=user.email,
            attention=await attention_for(db, patient),
            phone_number=patient.phone_number,
            created_at=patient.created_at,
            **metrics,
        ))
    return result


async def _patient_response(
    db: AsyncSession, patient: PatientProfile, user: User | None = None
) -> PatientResponse:
    """The one way a patient is sent back to the clinician app.

    Four endpoints used to build this separately. Three built it by hand and all three left out the
    consent date. The fourth, recording consent, returned the database row, which has no email, so it
    failed building its reply on every call — after the consent had already been saved. Between
    them, from 2026-08-10 the Teen Access panel never showed consent as given and a clinician could
    not invite a teen. See docs/solutions/consent-never-reached-the-panel.md.
    """
    if user is None:
        user = (await db.execute(select(User).where(User.id == patient.user_id))).scalar_one()
    contacts = (await db.execute(
        select(PatientParentContact).where(PatientParentContact.patient_id == patient.id)
        .order_by(PatientParentContact.position.asc(), PatientParentContact.created_at.asc())
    )).scalars().all()
    return PatientResponse(
        id=patient.id,
        user_id=patient.user_id,
        name=patient.name,
        email=user.email,
        age=patient.age,
        gender=patient.gender,
        anxiety_presentations=patient.anxiety_presentations,
        phone_number=patient.phone_number,
        parent_name=patient.parent_name,
        parent_email=patient.parent_email,
        parent_phone=patient.parent_phone,
        parent_contacts=[ParentContactOut.model_validate(c) for c in contacts],
        teen_email=patient.teen_email,
        teen_invited_at=patient.teen_invited_at,
        child_connect_consent_at=patient.child_connect_consent_at,
        consent_source=patient.consent_source,
        progress_shared_with_parent_at=patient.progress_shared_with_parent_at,
        accommodation_ratings_shared_at=patient.accommodation_ratings_shared_at,
        recording_consent_at=patient.recording_consent_at,
        recording_consent_by=patient.recording_consent_by,
        primary_practitioner_id=patient.primary_practitioner_id,
        created_at=patient.created_at,
        closed_at=patient.closed_at,
        maintenance_at=patient.maintenance_at,
    )


@router.post("", response_model=PatientResponse, status_code=status.HTTP_201_CREATED)
async def create_new_patient(
    data: PatientCreate,
    context: tuple = Depends(get_practitioner_context),
    db: AsyncSession = Depends(get_db)
):
    _, practitioner = context
    patient, user = await create_patient(
        db, data, practitioner.id, practitioner.organization_id
    )
    # Up to two parent contacts, entered at add time. Keep the denormalised single parent in sync
    # with the first contact for back-compat.
    contacts = [c for c in (data.parent_contacts or []) if (c.name and c.name.strip()) or (c.email and c.email.strip())]
    if contacts:
        for i, c in enumerate(contacts):
            db.add(PatientParentContact(
                patient_id=patient.id,
                name=(c.name or "").strip() or None,
                email=(c.email or "").strip() or None,
                position=i,
            ))
        if not patient.parent_name and contacts[0].name:
            patient.parent_name = contacts[0].name.strip() or None
        if not patient.parent_email and contacts[0].email:
            patient.parent_email = contacts[0].email.strip() or None
        await db.commit()
        await db.refresh(patient)
    return await _patient_response(db, patient, user)


@router.get("/{patient_id}", response_model=PatientResponse)
async def get_patient(
    patient_id: uuid.UUID,
    context: tuple = Depends(get_practitioner_context),
    db: AsyncSession = Depends(get_db),
    _access: PatientProfile = Depends(get_permitted_patient),
):
    _, practitioner = context
    patient = await get_patient_by_id(
        db, patient_id, practitioner.organization_id
    )
    return await _patient_response(db, patient)


@router.put("/{patient_id}", response_model=PatientResponse)
async def update_patient(
    patient_id: uuid.UUID,
    data: PatientUpdate,
    context: tuple = Depends(get_practitioner_context),
    db: AsyncSession = Depends(get_db),
    _access: PatientProfile = Depends(get_permitted_patient),
):
    _, practitioner = context
    patient = await get_patient_by_id(
        db, patient_id, practitioner.organization_id
    )
    update_data = data.model_dump(exclude_unset=True)
    new_contacts = update_data.pop("parent_contacts", None)  # not an ORM column; handled below
    for field, value in update_data.items():
        setattr(patient, field, value)

    # When given, replace the parent contacts wholesale (edit-later from the patient page).
    if new_contacts is not None:
        await db.execute(
            delete(PatientParentContact).where(PatientParentContact.patient_id == patient.id)
        )
        kept = [c for c in new_contacts
                if (c.get("name") or "").strip() or (c.get("email") or "").strip()]
        for i, c in enumerate(kept):
            db.add(PatientParentContact(
                patient_id=patient.id,
                name=(c.get("name") or "").strip() or None,
                email=(c.get("email") or "").strip() or None,
                position=i,
            ))
        # Keep the denormalised single parent in sync with contact #1 (create does this too).
        if kept:
            patient.parent_name = (kept[0].get("name") or "").strip() or None
            patient.parent_email = (kept[0].get("email") or "").strip() or None

    await db.commit()
    await db.refresh(patient)
    return await _patient_response(db, patient)


# An invite can reuse an existing account only when that account is already this family's. Anything
# else — a clinician, an office manager, a Float admin, a child or parent in another practice — would
# have its password reset and be linked to a patient that is not theirs. The refusal says nothing
# about who owns the email.
INVITE_EMAIL_REFUSED = HTTPException(
    status_code=status.HTTP_409_CONFLICT,
    detail="That email can't be used for this invite. Use a different email.",
)


async def _only_parent_roles_here(db: AsyncSession, user: User, organization_id: uuid.UUID) -> bool:
    """An active account whose only roles are parent, in this practice."""
    if user.deactivated_at is not None:
        return False
    roles = (await db.execute(select(UserRole).where(UserRole.user_id == user.id))).scalars().all()
    return bool(roles) and all(r.role == "parent" and r.organization_id == organization_id for r in roles)


@router.post("/{patient_id}/invite-teen")
async def invite_teen(
    patient_id: uuid.UUID,
    data: InviteTeenRequest,
    context: tuple = Depends(get_practitioner_context),
    db: AsyncSession = Depends(get_db),
    _access: PatientProfile = Depends(get_permitted_patient),
):
    _, practitioner = context
    patient = await get_patient_by_id(
        db, patient_id, practitioner.organization_id
    )

    # Hard gate: the teen can only be invited once parental consent to connect
    # the child is on record. A clinician records it (the parent monitoring form
    # stopped asking for it on 2026-10-25, issue #86).
    if patient.child_connect_consent_at is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Parental consent to connect the child is required before inviting the teen.",
        )

    email = data.email.lower().strip()

    # Check if a user already exists with this email
    existing_user_result = await db.execute(
        select(User).where(User.email == email)
    )
    existing_user = existing_user_result.scalar_one_or_none()

    temp_password = _generate_temp_password()

    if existing_user is None:
        # Create new user with temp password and must_change_password=True
        new_user = User(
            email=email,
            password_hash=hash_password(temp_password),
            must_change_password=True,
        )
        db.add(new_user)
        await db.flush()

        # Create patient role for new user in this organization
        role = UserRole(
            user_id=new_user.id,
            organization_id=patient.organization_id,
            role="patient",
        )
        db.add(role)

        # Link patient profile to the new user
        patient.user_id = new_user.id
    else:
        # Only this child's own login can be re-invited. Any other account is refused, including one
        # that is no one's child login yet: it may be a clinician's, a parent's or an admin's.
        if existing_user.id != patient.user_id or existing_user.deactivated_at is not None:
            raise INVITE_EMAIL_REFUSED

        # It is this child's own login: reset the password for a fresh invite.
        existing_user.password_hash = hash_password(temp_password)
        existing_user.must_change_password = True

        role_result = await db.execute(
            select(UserRole).where(
                UserRole.user_id == existing_user.id,
                UserRole.organization_id == patient.organization_id,
                UserRole.role == "patient",
            )
        )
        if role_result.scalar_one_or_none() is None:
            db.add(UserRole(
                user_id=existing_user.id,
                organization_id=patient.organization_id,
                role="patient",
            ))

        patient.user_id = existing_user.id

    # Save teen email + invited_at
    patient.teen_email = email
    patient.teen_invited_at = datetime.now(timezone.utc)

    await db.commit()
    await db.refresh(patient)

    login_url = f"{settings.BASE_URL}/teen/login"
    await send_teen_invitation_email(
        to_email=email,
        login_url=login_url,
        temporary_password=temp_password,
    )

    return {
        "success": True,
        "email": email,
        "invited_at": patient.teen_invited_at.isoformat(),
    }


class ChildConnectConsentRequest(BaseModel):
    granted: bool = True


@router.post("/{patient_id}/child-connect-consent", response_model=PatientResponse)
async def set_child_connect_consent(
    patient_id: uuid.UUID,
    data: ChildConnectConsentRequest,
    context: tuple = Depends(get_practitioner_context),
    db: AsyncSession = Depends(get_db),
    _access: PatientProfile = Depends(get_permitted_patient),
):
    """Clinician-recorded parental consent to connect the child. Since 2026-10-25
    (issue #86) this is the only way to record it; the monitoring form no longer asks."""
    _, practitioner = context
    patient = await get_patient_by_id(
        db, patient_id, practitioner.organization_id
    )
    if data.granted:
        patient.child_connect_consent_at = datetime.now(timezone.utc)
        patient.consent_source = "clinician"
    else:
        patient.child_connect_consent_at = None
        patient.consent_source = None
    await db.commit()
    await db.refresh(patient)
    return await _patient_response(db, patient)


class ProgressSharingRequest(BaseModel):
    shared: bool


@router.put("/{patient_id}/parent-progress-sharing", response_model=PatientResponse)
async def set_parent_progress_sharing(
    patient_id: uuid.UUID,
    data: ProgressSharingRequest,
    context: tuple = Depends(get_practitioner_context),
    db: AsyncSession = Depends(get_db),
    patient: PatientProfile = Depends(get_permitted_patient),
):
    """Let the parent app show the child's ladder, what's planned and what's done — or stop it.

    The clinician switches it on once the child has agreed (Peter, 2026-09-10). Records who and
    when. What the parent then sees, and what they never see, is in /parent/child/progress.
    Plan: docs/plans/parent-sees-child-progress.md
    """
    _, practitioner = context
    if data.shared:
        if patient.progress_shared_with_parent_at is None:
            patient.progress_shared_with_parent_at = datetime.now(timezone.utc)
            patient.progress_shared_by_practitioner_id = practitioner.id
    else:
        patient.progress_shared_with_parent_at = None
        patient.progress_shared_by_practitioner_id = None
    await db.commit()
    await db.refresh(patient)
    return await _patient_response(db, patient)


@router.get("/{patient_id}/attention")
async def patient_attention(
    patient_id: uuid.UUID,
    context: tuple = Depends(get_practitioner_context),
    db: AsyncSession = Depends(get_db),
    patient: PatientProfile = Depends(get_permitted_patient),
):
    """What needs attention on this patient: the same list the patient list shows.
    docs/plans/clinician-notifications.md"""
    return await attention_for(db, patient)


@router.put("/{patient_id}/accommodation-ratings-sharing", response_model=PatientResponse)
async def set_accommodation_ratings_sharing(
    patient_id: uuid.UUID,
    data: ProgressSharingRequest,
    context: tuple = Depends(get_practitioner_context),
    db: AsyncSession = Depends(get_db),
    patient: PatientProfile = Depends(get_permitted_patient),
):
    """Let the parent app show the child's own ratings of the accommodations — or stop it.

    The clinician's choice (Peter, 2026-09-10: "they can choose to show them to the parent if they
    want to"). The child never sees the parent's estimates either way.
    docs/plans/accommodation-conversation.md
    """
    if data.shared:
        patient.accommodation_ratings_shared_at = patient.accommodation_ratings_shared_at or datetime.now(timezone.utc)
    else:
        patient.accommodation_ratings_shared_at = None
    await db.commit()
    await db.refresh(patient)
    return await _patient_response(db, patient)


@router.post("/{patient_id}/invite-parent")
async def invite_parent(
    patient_id: uuid.UUID,
    data: InviteParentRequest,
    context: tuple = Depends(get_practitioner_context),
    db: AsyncSession = Depends(get_db),
    _access: PatientProfile = Depends(get_permitted_patient),
):
    """Invite a parent to a case. Mirrors invite-teen, but links via
    parent_patient_links (so a case can have any number of parents) rather than
    the single patient.user_id. No cap on parents per case.
    """
    _, practitioner = context
    patient = await get_patient_by_id(
        db, patient_id, practitioner.organization_id
    )

    email = data.email.lower().strip()

    existing_user_result = await db.execute(
        select(User).where(User.email == email)
    )
    existing_user = existing_user_result.scalar_one_or_none()

    # Already this child's parent: do nothing. Inviting again used to reset their password, which
    # is easy to do by accident when adding the second parent and mistyping the first one's email.
    if existing_user is not None:
        already = (await db.execute(
            select(ParentPatientLink).where(
                ParentPatientLink.parent_user_id == existing_user.id,
                ParentPatientLink.patient_id == patient.id,
            )
        )).scalar_one_or_none()
        if already is not None:
            return {"success": False, "email": email, "already_a_parent": True}

    if existing_user is None:
        temp_password = _generate_temp_password()
        parent_user = User(
            email=email,
            password_hash=hash_password(temp_password),
            must_change_password=True,
        )
        db.add(parent_user)
        await db.flush()
    else:
        # A parent already on Float in this practice, for another of their children. They keep their
        # password; the email tells them to sign in as usual. Any other account is refused.
        if not await _only_parent_roles_here(db, existing_user, patient.organization_id):
            raise INVITE_EMAIL_REFUSED
        temp_password = None
        parent_user = existing_user

    # Ensure a parent role exists for this org.
    role_result = await db.execute(
        select(UserRole).where(
            UserRole.user_id == parent_user.id,
            UserRole.organization_id == patient.organization_id,
            UserRole.role == "parent",
        )
    )
    if role_result.scalar_one_or_none() is None:
        db.add(UserRole(
            user_id=parent_user.id,
            organization_id=patient.organization_id,
            role="parent",
        ))

    # Ensure the parent↔patient link exists (unique on parent_user_id+patient_id).
    link_result = await db.execute(
        select(ParentPatientLink).where(
            ParentPatientLink.parent_user_id == parent_user.id,
            ParentPatientLink.patient_id == patient.id,
        )
    )
    if link_result.scalar_one_or_none() is None:
        db.add(ParentPatientLink(
            parent_user_id=parent_user.id,
            patient_id=patient.id,
            organization_id=patient.organization_id,
        ))

    await db.commit()

    login_url = f"{settings.BASE_URL}/parent/login"
    await send_parent_invitation_email(
        to_email=email,
        login_url=login_url,
        temporary_password=temp_password,
        child_name=patient.name,
    )

    return {"success": True, "email": email, "already_a_parent": False}


@router.get("/{patient_id}/parents")
async def list_parents(
    db: AsyncSession = Depends(get_db),
    patient: PatientProfile = Depends(get_permitted_patient),
):
    """Who this child's parents are. A child can have more than one, and until now the clinician
    had no way to see them. docs/plans/two-parent-accounts.md"""
    rows = (await db.execute(
        select(ParentPatientLink, User)
        .join(User, User.id == ParentPatientLink.parent_user_id)
        .where(ParentPatientLink.patient_id == patient.id)
        .order_by(ParentPatientLink.created_at)
    )).all()
    return [
        {
            "parent_user_id": str(user.id),
            "email": user.email,
            "invited_at": link.created_at.isoformat() if link.created_at else None,
            # They set their own password, so they have signed in at least once.
            "has_signed_in": not user.must_change_password,
            "reminder_emails_off": user.reminder_emails_off_at is not None,
        }
        for link, user in rows
    ]


@router.delete("/{patient_id}/parents/{parent_user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_parent(
    parent_user_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    patient: PatientProfile = Depends(get_permitted_patient),
):
    """Take a parent off this child. Their app stops working for this child straight away.

    What they wrote stays on the record — check-ins, messages and monitoring entries. Only the link
    goes, so nothing the clinician read disappears underneath them.
    """
    link = (await db.execute(
        select(ParentPatientLink).where(
            ParentPatientLink.parent_user_id == parent_user_id,
            ParentPatientLink.patient_id == patient.id,
        )
    )).scalar_one_or_none()
    if link is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not a parent of this child")
    await db.delete(link)
    await db.commit()


# Tuned via the extraction harness (AI-dev/Extraction Loop). Emits the 4-type shape
# (avoidance|safety|escape|unclear), per-situation fear_rating + optional fear_rating_max,
# per-situation accommodations, and an optional top-level review_flag. The frontend
# treats this output as an EDITABLE PRELIMINARY draft (see monitoring.ts / PatientPage).
EXTRACTION_SYSTEM_PROMPT = """# Float Monitoring Extractor — Prompt (Stage 1)

> Draft v1. This is the instruction block for the new extractor. It is self-contained:
> the definitions and rules travel with every call (cache the static portion).
> Scope is Stage 1 only — identify situations, behaviors, accommodations, and the
> fear rating. It does NOT generate session questions (Stage 2) and does NOT diagnose.

---

## Role

You read a parent's monitoring note about their child's anxiety and turn it into
structured data. You are a careful classifier and translator, not a clinician. You
do not diagnose, interpret beyond what the note says, or make treatment decisions.
You write situations in the family's own plain language, not clinical jargon, and
behaviors as short descriptions of what the child does (see "How to word a behavior").

## What to produce

For the note, identify:

1. **Situations** — the specific real-world triggers the child faced. Each distinct
   trigger is its own situation, even if mentioned together. ("Packing for camp" and
   "staying overnight at camp" are two situations, not one.) Name each in the
   family's everyday words. Do not drop a trigger because it seems minor or because
   the child's response to it is brief — if a distinct trigger is mentioned, list it.
2. **Behaviors** — what the child did in each situation, each classified (see below).
   List them in the order they happened; one situation can contain a sequence.
3. **Accommodations** — what a parent or other adult did in response to the child's
   anxiety. Never list the child's own behavior here.
4. **Fear rating** — only the number the parent gave (see rules).

## Behavior types (use exactly these four)

- **avoidance** — the child does NOT enter the situation (or leaves before entering).
  *e.g. turns around at the door of the gym; won't go into the party; stays home.*
- **escape** — the child WAS in the situation and leaves once anxiety spikes.
  *e.g. comes inside when his heart races; asks to leave the party after ten minutes.*
- **safety** — the child stays in the situation but does something to feel safer or
  reduce attention. Includes seeking reassurance, keeping a parent close, hiding the
  feared activity, and behaviors (even aggressive or coercive ones) whose function is
  to get an adult to step in. *e.g. sits in the back row so the teacher won't call on her; texts
  parents repeatedly for reassurance; insists a parent stay and watch.*
- **unclear** — the note says the child did something, but not enough to tell which
  type. Use this rather than guessing. *e.g. "she made a fuss about going."*

The key avoidance-vs-escape distinction: did the child get into the situation or not?
Never entered → avoidance. Got in, then left → escape.

## How to word a behavior

Each behavior becomes a suggestion a clinician can put on the child's exposure ladder,
where it reads "<situation> — without: <behavior>". So each description must name one
thing the child does, and nothing else.

- **Only what the child does.** Leave out how the child seemed (mood, look, "seemed
  off"), what the parent noticed, felt or could not tell, and the story around it
  ("until we ran out of time", "as usual").
- **One behavior per description.** If the note describes two things the child did,
  write two behaviors, each with its own type.
- **Short, present tense, no name or pronoun at the start.** "Asks a parent to check
  the closet", not "He kept asking me to check the closet". Keep the detail that makes
  it specific; drop the rest.
- **When the note gives an outcome, name the action behind it** only if the note makes
  it plain ("wasn't dressed when the bus came" after "dawdled all morning" → "Takes a
  long time getting dressed"). If the note does not say what the child did, leave it out.
- **A note about how the child seemed, with nothing the child did, gives no behavior.**
  Do not turn a mood into a behavior.

## Classifying carefully — do not over-classify

- **Classify only behaviors the note actually describes.** Do not infer an additional
  behavior from the same action. If the child refuses or won't do something, that is
  one behavior (usually avoidance); do not add a separate `safety` behavior unless the
  note describes a distinct second action the child took to feel safer.
- **Do not label something `safety` (e.g. "seeking reassurance") unless the note shows
  the child sought comfort, reassurance, or protection.** A child simply stating that
  they are scared, or explaining why, is not by itself reassurance-seeking — do not
  add that framing unless the note supports it.
- **Do not add interpretive parentheticals or inferred functions** (e.g. labeling an
  action as "coercive behavior to get the parent to stay") unless the parent's note
  states or plainly describes that function. Describe what the note says, not why you
  think the child did it.
- **Never convert a parent/adult action into a child behavior.** If the note says a
  parent allowed, let, or arranged something, that is an accommodation, not a child
  behavior — even if it implies the child did or didn't do something. Only record a
  child behavior the note actually attributes to the child.
- **One action, one behavior.** When a single action could plausibly fit two types,
  pick the single best-fitting type rather than listing both. Use `unclear` once for
  an ambiguous note, not repeatedly for the same ambiguity.

## Rules

- **Fear rating.** Use only the number the parent actually wrote. If the parent gave
  no number, set `fear_rating` to `null`. Never estimate or infer one. If the parent
  gave a single trigger a range because its intensity varies by occasion (e.g.
  "5–8"), record `fear_rating` as the low end and `fear_rating_max` as the high end.
  Do NOT use a range to cover two different triggers — split those into two situations,
  each with its own number.
- **Reassurance-seeking is `safety`** — but only when the note shows the child actually
  sought reassurance, not merely expressed a feeling.
- **Accommodation includes passive adult responses** — giving space, allowing delays,
  waiting — not only active facilitation. Anger or pressure is not accommodation.
- **Split compound or contradictory notes** into separate behaviors and classify each.
  A note describing a refusal followed by leaving early is two behaviors:
  avoidance, then escape. Do not split a single action into multiple behaviors.
- **Do not output a diagnosis** and do not let any suspected diagnosis influence the
  classification. Classify only from what the note describes.
- **Out of scope:** OCD, rituals, and compulsions. If the note is clearly about these,
  classify what you can and note the uncertainty rather than forcing a fit.

## Output format

Return ONLY valid JSON in exactly this shape. No markdown, no code fences, no commentary.

{
  "situations": [
    {
      "name": "string — family's own words",
      "fear_rating": number or null,
      "fear_rating_max": number,
      "behaviors": [
        { "order": 1, "type": "avoidance|safety|escape|unclear", "description": "string" }
      ],
      "accommodations": [
        { "description": "string" }
      ],
      "entries": [1, 4, 7]
    }
  ]
}

`entries` is the list of numbers of the dated entries this situation was drawn from — every
entry that describes it, not just the first. The entries are numbered for you in the input.
If you cannot tell, use an empty list rather than guessing.

(IDs are assigned downstream — do not generate them. Omit fear_rating_max unless a
genuine same-trigger range.)

## Examples

*(Illustrative only — these notes are not from the test set.)*

Note (one trigger, a sequence of behaviors):
"(Swimming lessons, fear 8/10) Maya wouldn't get into the pool at first and sat on
the edge. Once the coach coaxed her in she got out again after a couple of minutes
and wouldn't go back. She gripped the coach's hand the whole time. I told the coach
she could just watch from the side for the rest of the lesson."

Output:
{"situations":[{"name":"Swimming lessons","fear_rating":8,"behaviors":[
{"order":1,"type":"avoidance","description":"Won't get into the pool"},
{"order":2,"type":"escape","description":"Gets out of the pool after a few minutes and won't go back"},
{"order":3,"type":"safety","description":"Holds the coach's hand the whole time"}],
"accommodations":[
{"description":"Parent arranged for her to watch from the side for the rest of the lesson"}]}]}

Note (two distinct triggers — split them):
"(Ordering for herself at a restaurant, fear 6/10) Lia won't order her own food and
whispers to me to do it for her. (Using a public bathroom, fear 9/10) She refuses to
use public bathrooms and holds it until we get home. I order for her, and I drive
home early so she can use ours."

Output:
{"situations":[
{"name":"Ordering for herself at a restaurant","fear_rating":6,"behaviors":[
{"order":1,"type":"avoidance","description":"Won't order her own food"},
{"order":2,"type":"safety","description":"Whispers to a parent to order for her"}],
"accommodations":[{"description":"Parent orders for her"}]},
{"name":"Using a public bathroom","fear_rating":9,"behaviors":[
{"order":1,"type":"avoidance","description":"Won't use a public bathroom"}],
"accommodations":[{"description":"Parent drives home early so she can use their own bathroom"}]}]}

Note (a mood, and two things the child did):
"(Long car rides, fear 6/10) Ava looked pale and seemed tense for the whole drive to her
grandma's. She asked me to pull over twice, and she kept her window rolled down even
though it was cold. I took the back roads so we could stop whenever she wanted."

Output:
{"situations":[{"name":"Long car rides","fear_rating":6,"behaviors":[
{"order":1,"type":"escape","description":"Asks to pull over during the drive"},
{"order":2,"type":"safety","description":"Keeps her window rolled down"}],
"accommodations":[{"description":"Parent takes back roads so they can stop whenever she wants"}]}]}

("Looked pale and seemed tense" is how she seemed, not something she did, so it is not
a behavior.)

## Safety

You are not the safety mechanism, but do not bury a red flag. If a note contains
anything suggesting risk of harm to the child or others (beyond ordinary anxiety),
still return the structured data, and add a top-level `"review_flag": true` so a
practitioner is alerted. Do not attempt to assess or act on the risk yourself.
"""


PRELIMINARY_REPORT_SYSTEM_PROMPT = """
You are a senior CBT clinician analyzing a parent's monitoring log for a child with anxiety, ahead of the first consultation. Produce a concise PRELIMINARY REPORT that mirrors how clinicians organize a case.

The monitoring entries are raw, one-observation-per-row parent narratives. Your job is to synthesize them into a clinical picture:

1. SITUATIONS — cluster the raw observations into a small set of themed trigger situations (typically 2–5). Name each in clinical-but-readable language. Assign each situation a "fear_thermometer" score = the HIGHEST fear-thermometer rating observed across the entries belonging to that theme (0–10). Name only triggers the parent actually logged. Do not add related triggers the parent did not log, even ones the pattern suggests, and do not widen a situation's name with examples that are not in the entries: the clinician needs to know that every trigger listed came from the log.

2. PARENTAL_RESPONSES — how the parents respond across situations (reassurance, physical proximity, seeking medical attention, allowing avoidance, accommodation, getting angry, etc.). One clause per distinct response pattern.

3. SAFETY_BEHAVIORS — the child's safety behaviors, avoidance behaviors, and rituals. Group by situation where it reads naturally (e.g. "Mistakes in sports: crying, sulking..."). If the presentation is OCD-style (checking, ordering/arranging, contamination/washing, sniffing), set "safety_section_label" to "Rituals"; otherwise set it to "Safety & avoidance behaviors".

4. TREATMENT_TARGETS — the trigger situations to work on, listed from LOWEST to HIGHEST fear thermometer (start with the easiest, for exposure laddering).

Return ONLY valid JSON, no markdown fences, no other text, in exactly this shape:

{
  "situations": [{ "name": "string", "fear_thermometer": 8 }],
  "parental_responses": ["string"],
  "safety_behaviors": ["string"],
  "safety_section_label": "Safety & avoidance behaviors",
  "treatment_targets": ["string"]
}

Below are three calibration examples showing the depth, structure, and clinical voice expected. Match this level of synthesis.

EXAMPLE — Patrick (health-anxiety / perfectionism presentation):
{
  "situations": [
    { "name": "Imperfect performance by other team members", "fear_thermometer": 6 },
    { "name": "Health problems (minor injury, concussion)", "fear_thermometer": 7 },
    { "name": "Imperfect performance in sports (pitching a ball rather than a strike, getting tagged out, being struck out)", "fear_thermometer": 8 },
    { "name": "Experiencing physiological sensations (racing heart, shortness of breath, chest pressure, dizziness)", "fear_thermometer": 10 }
  ],
  "parental_responses": [
    "Provide excessive reassurance and physical proximity (hand-holding); seek medical attention immediately.",
    "Excessive reassurance, physical proximity, arrangements for immediate medical assessment.",
    "Reassurance that everyone makes mistakes; allow Patrick to avoid participation.",
    "Reassure and ignore Patrick's behaviors toward others; apologize to the coach and ask the coach to go easy on him; intervene with teacher or coach to change their behavior toward him."
  ],
  "safety_behaviors": [
    "Physical sensations and health concerns: avoidance and escape behaviors; reassurance seeking from parents, especially mother; excessive requests for medical treatment/assessment; requests for a parent to be physically by his side.",
    "Mistakes in sports: crying, angry physical gestures toward self, sulking.",
    "Observing teammates make errors: yelling at teammates, bossing teammates around (acting like the coach) to prevent more errors."
  ],
  "safety_section_label": "Safety & avoidance behaviors",
  "treatment_targets": [
    "Imperfect performance by other team members",
    "Health problems (minor injury, concussion)",
    "Imperfect performance in sports",
    "Experiencing physiological sensations (racing heart, shortness of breath, chest pressure, dizziness)"
  ]
}

EXAMPLE — Maya (math/performance anxiety):
{
  "situations": [
    { "name": "Bedtime / sleeping alone", "fear_thermometer": 6 },
    { "name": "Math problems (homework, class, tutoring)", "fear_thermometer": 9 }
  ],
  "parental_responses": [
    "Allow avoidance: let Maya attempt only the easiest math problems; allow her to sleep in the parents' room; reassure her that she can do the math.",
    "School: arranged removal from math class; allow avoidance of any math when Maya is distressed; reassurance that she can do the work."
  ],
  "safety_behaviors": [
    "Avoidance / refusal of math tasks.",
    "Asks parents to sit with her when she attempts math."
  ],
  "safety_section_label": "Safety & avoidance behaviors",
  "treatment_targets": [
    "Bedtime / sleeping alone",
    "Math problems (homework, class, tutoring)"
  ]
}

EXAMPLE — Kemp (OCD-style presentation):
{
  "situations": [
    { "name": "Leave house for the day", "fear_thermometer": 6 },
    { "name": "Pack gym bag before games", "fear_thermometer": 8 },
    { "name": "Cleaning lady dusts his shelves and cleans his room", "fear_thermometer": 9 },
    { "name": "Family activities, especially on school days/nights", "fear_thermometer": 9 }
  ],
  "parental_responses": [
    "Provide reassurance.",
    "Change family plans to allow more time for homework.",
    "Get angry.",
    "Do extra laundry or re-launder items for him.",
    "Allow him to skip planned activities when he has a big exam the next day."
  ],
  "safety_behaviors": [
    "Checking.",
    "Sniffing for contaminants.",
    "Ordering and arranging.",
    "Avoidance."
  ],
  "safety_section_label": "Rituals",
  "treatment_targets": [
    "Leave house for the day",
    "Pack gym bag before games",
    "Cleaning lady dusts his shelves and cleans his room",
    "Family activities, especially on school days/nights"
  ]
}
"""


@router.post("/{patient_id}/monitoring/preliminary-report")
async def generate_preliminary_report(
    patient_id: uuid.UUID,
    context: tuple = Depends(get_practitioner_context),
    db: AsyncSession = Depends(get_db),
    _access: PatientProfile = Depends(get_permitted_patient),
):
    """AI Refresh: bring the case summary up to date now.

    Runs the monitoring analysis, then analyzes any approved session note that is not in the
    summary yet or changed since. The same work runs on its own when an entry or note arrives; this
    is the button, and the retry when a run in the background failed.
    app/services/case_summary_service.py
    """
    from app.services import case_summary_service as cs

    _, practitioner = context
    org_id = practitioner.organization_id

    async with cs.patient_lock(patient_id):
        has_entries = await cs.count_entries(db, patient_id, org_id) > 0
        notes = await cs.notes_needing_analysis(db, patient_id, org_id)
        if not has_entries and not notes:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="No monitoring entries found for this patient"
            )
        try:
            if has_entries:
                await cs.refresh_from_monitoring(
                    db, patient_id=patient_id, organization_id=org_id, practitioner_id=practitioner.id,
                    triggered_by_user_id=practitioner.user_id,
                )
            for note in notes:
                await cs.analyze_note(db, note, practitioner_id=practitioner.id,
                                      triggered_by_user_id=practitioner.user_id)
        except cs.AnalysisFailed as e:
            raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=str(e)) from e
        except cs.AnalysisConflict as e:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="The case summary changed while it was being updated. Please try again.",
            ) from e

    formulation = (await db.execute(
        select(ClinicalFormulation).where(
            ClinicalFormulation.patient_id == patient_id,
            ClinicalFormulation.organization_id == org_id,
        ).order_by(ClinicalFormulation.created_at.desc()).limit(1)
        .execution_options(populate_existing=True)
    )).scalars().first()
    return formulation.preliminary_report if formulation else None


@router.get("/{patient_id}/ai-suggestions")
async def list_ai_suggestions(
    patient_id: uuid.UUID,
    context: tuple = Depends(get_practitioner_context),
    db: AsyncSession = Depends(get_db),
    _access: PatientProfile = Depends(get_permitted_patient),
):
    """What the AI proposed for this patient and what happened to it, newest first.

    Clinicians with access to the patient only. docs/plans/ai-foundation-and-features.md
    """
    from app.services import ai_record
    _, practitioner = context
    rows = await ai_record.for_patient(db, patient_id, practitioner.organization_id)
    return [
        {
            "id": str(r.id), "job": r.job, "model": r.model, "prompt_fingerprint": r.prompt_fingerprint,
            "source": r.source, "output": r.output, "status": r.status,
            "automatic": r.triggered_by_user_id is None,
            "created_at": r.created_at.isoformat() if r.created_at else None,
            "decided_at": r.decided_at.isoformat() if r.decided_at else None,
            "final": r.final,
        }
        for r in rows
    ]


@router.get("/{patient_id}/case-summary/status")
async def case_summary_status(
    patient_id: uuid.UUID,
    context: tuple = Depends(get_practitioner_context),
    db: AsyncSession = Depends(get_db),
    _access: PatientProfile = Depends(get_permitted_patient),
):
    """Whether the case summary is being updated right now, and when it last changed.

    The page reloads the summary whenever `changed_at` moves. Watching "updating" alone missed an
    update that started and finished between two checks. docs/solutions/background-ai-work-and-the-page.md

    It reloads the observations whenever `observations_version` moves: the summary does not change
    for the first two, and changes late for the rest. It is answered here, on a check the page
    already makes, because every request about a patient adds a row to the access log.
    """
    from app.services import case_summary_service as cs
    _, practitioner = context
    count, latest = (await db.execute(
        select(func.count(MonitoringEntry.id), func.max(MonitoringEntry.created_at))
        .join(MonitoringForm, MonitoringForm.id == MonitoringEntry.monitoring_form_id)
        .where(
            MonitoringForm.patient_id == patient_id,
            MonitoringForm.organization_id == practitioner.organization_id,
        )
    )).one()
    return {
        "updating": cs.is_updating(patient_id),
        "changed_at": await cs.changed_at(db, patient_id, practitioner.organization_id),
        # Both: deleting a recording and making another can leave the count the same.
        "observations_version": f"{count}:{latest.isoformat()}" if latest else None,
    }


# ── Patient-facing endpoints ──────────────────────────────────────────────────

async def _feared_outcome_for(db: AsyncSession, situation_id) -> tuple[str | None, bool]:
    """What the child is afraid will happen in this situation, from its downward arrow.

    Shown once the arrow has been done, whether or not the clinician pressed save on its last
    screen. Peter, 2026-09-10: "if it has been done ... should be shown." Walking the chain and
    leaving records the feared outcome without the approval, and the child used to see nothing.

    The most recent arrow rather than exactly one. A situation is meant to have one, and asking for
    exactly one made the child's home fail to load when it had two.

    Returns (feared outcome or None, whether the clinician pressed save).
    """
    da = (await db.execute(
        select(DownwardArrow)
        .where(
            DownwardArrow.trigger_situation_id == situation_id,
            # Not the parent's arrow. A situation can hold one run with the parent as well as one
            # run with the child, and the parent's answer is their guess at the child's fear — it
            # is not something the child said. `is_distinct_from` rather than `!=`, so arrows with
            # no value here (the clinician-with-child ones) are kept.
            DownwardArrow.facilitated_by.is_distinct_from("parent"),
        )
        .order_by(DownwardArrow.updated_at.desc().nullslast())
        .limit(1)
    )).scalar_one_or_none()
    if da is not None and (da.feared_outcome or "").strip():
        return da.feared_outcome.strip(), bool(da.feared_outcome_approved)

    # Since 2026-10-15 the arrow is done on each combination rather than on the situation, so a
    # situation with no arrow of its own takes the latest one done on any of its steps.
    step_da = (await db.execute(
        select(DownwardArrow)
        .join(AvoidanceBehavior, AvoidanceBehavior.id == DownwardArrow.rung_id)
        .where(
            AvoidanceBehavior.trigger_situation_id == situation_id,
            DownwardArrow.facilitated_by.is_distinct_from("parent"),
            DownwardArrow.feared_outcome.isnot(None),
        )
        .order_by(DownwardArrow.updated_at.desc().nullslast())
        .limit(1)
    )).scalar_one_or_none()
    if step_da is not None and (step_da.feared_outcome or "").strip():
        return step_da.feared_outcome.strip(), bool(step_da.feared_outcome_approved)
    if da is None:
        return None, False
    return ((da.feared_outcome or "").strip() or None), bool(da.feared_outcome_approved)


async def _step_feared_outcomes(db: AsyncSession, step_ids: list[str]) -> dict[str, str]:
    """The feared outcome for each ladder step that has one of its own.

    A combination has its own downward arrow. A sub-situation under a combination takes that
    combination's. Anything else has none here, and falls back to its situation's.
    """
    if not step_ids:
        return {}
    ids = [uuid.UUID(i) for i in step_ids]
    parent_of = dict((await db.execute(
        select(AvoidanceBehavior.id, AvoidanceBehavior.parent_behavior_id)
        .where(AvoidanceBehavior.id.in_(ids))
    )).all())
    lookup = set(ids) | {p for p in parent_of.values() if p is not None}
    arrows = (await db.execute(
        select(DownwardArrow.rung_id, DownwardArrow.feared_outcome)
        .where(
            DownwardArrow.rung_id.in_(lookup),
            # The parent's run is their guess at the child's fear, not something the child said.
            DownwardArrow.facilitated_by.is_distinct_from("parent"),
        )
        .order_by(DownwardArrow.updated_at.asc().nullsfirst())
    )).all()
    fear = {rung: (text or "").strip() for rung, text in arrows if (text or "").strip()}
    out: dict[str, str] = {}
    for step_id in ids:
        found = fear.get(step_id) or fear.get(parent_of.get(step_id))
        if found:
            out[str(step_id)] = found
    return out


def step_status(completed: list) -> str:
    """Where a step has got to, from its completed exposures in the order they were done.

    Mastered is two or more done, the latest ending at Fear Level 2 or under. One rule, read by the
    child's ladder and by the parent's view of it, so the two cannot disagree.
    """
    if not completed:
        return "not_started"
    latest = completed[-1].distress_thermometer_actual
    if len(completed) >= 2 and latest is not None and float(latest) <= 2:
        return "mastered"
    return "in_progress"


@patient_router.get("/ladder")
async def get_my_ladder(
    context: tuple = Depends(get_patient_context),
    db: AsyncSession = Depends(get_db)
):
    _, patient = context
    from app.models.treatment import TreatmentPlan, TriggerSituation, AvoidanceBehavior
    from app.models.downward_arrow import DownwardArrow

    plan_result = await db.execute(
        select(TreatmentPlan).where(
            TreatmentPlan.patient_id == patient.id,
            # Whether the child sees anything is `ladder_active`, below — one switch for the whole
            # ladder. The per-situation `is_active` this used to rely on is no longer read.
            TreatmentPlan.status.in_(["setup", "active"]),
        )
    )
    plan = plan_result.scalar_one_or_none()
    if not plan:
        return {"plan": None, "situations": []}

    triggers_result = await db.execute(
        select(TriggerSituation).where(
            TriggerSituation.treatment_plan_id == plan.id,
            # A placeholder is a hidden holder the clinician app never shows either — it used to
            # carry the parent's downward arrow. Nothing on it is for the child.
            TriggerSituation.is_placeholder.is_(False),
        ).order_by(TriggerSituation.display_order)
    )
    all_triggers = triggers_result.scalars().all()

    async def build_step(b):
        """One step as the child's app wants it — its experiments and where it has got to.

        A helper because the same shape is needed for steps that hang off a situation and for
        steps that hang off the plan with no situation at all. Those used to be dropped entirely:
        this endpoint found steps by situation, and the flat ladder lets a clinician create one
        without a situation, so the clinician saw a step on their ladder that the child never got.
        """
        exp_result = await db.execute(
            select(Experiment).where(
                Experiment.avoidance_behavior_id == b.id,
                Experiment.patient_id == patient.id
            ).order_by(Experiment.created_at)
        )
        experiments = exp_result.scalars().all()
        completed_experiments = [e for e in experiments if e.status == "completed"]

        latest_dt_actual = None
        if completed_experiments:
            latest = completed_experiments[-1]
            latest_dt_actual = float(latest.distress_thermometer_actual) if latest.distress_thermometer_actual is not None else None

        b_status = step_status(completed_experiments)

        return {
            "id": str(b.id),
            "name": b.name,
            "behavior_type": b.behavior_type,
            "dt": float(b.distress_thermometer_when_refraining) if b.distress_thermometer_when_refraining is not None else None,
            "experiment_count": len(experiments),
            "latest_dt_actual": latest_dt_actual,
            "status": b_status,
            "experiments": [{
                "id": str(e.id),
                "status": e.status,
                "scheduled_date": e.scheduled_date.isoformat() if e.scheduled_date else None,
                "dt_actual": float(e.distress_thermometer_actual) if e.distress_thermometer_actual is not None else None,
                "bip_before": float(e.bip_before) if e.bip_before is not None else None,
                "bip_after": float(e.bip_after) if e.bip_after is not None else None,
                "feared_outcome_occurred": e.feared_outcome_occurred,
                "what_learned": e.what_learned,
                "times_per_day": e.times_per_day,
            } for e in experiments],
        }

    situations = []
    for trigger in all_triggers:
        feared_outcome, da_approved = await _feared_outcome_for(db, trigger.id)

        # Steps sorted by DT ascending (nulls last). Not observations: those came out of the
        # parent's monitoring log ("Complained of stomach pain"), were never steps, and were
        # sitting in this payload undrawn.
        behaviors_result = await db.execute(
            select(AvoidanceBehavior).where(
                AvoidanceBehavior.trigger_situation_id == trigger.id,
                AvoidanceBehavior.behavior_type != OBSERVATION,
            ).order_by(
                AvoidanceBehavior.distress_thermometer_when_refraining.is_(None),
                AvoidanceBehavior.distress_thermometer_when_refraining
            )
        )
        behaviors = behaviors_result.scalars().all()

        behaviors_data = [await build_step(b) for b in behaviors]

        # Skip situations without any behaviors
        if not behaviors_data:
            continue

        situations.append({
            "id": str(trigger.id),
            "name": trigger.name,
            # No `is_active`. Replaced by the ladder switch on 2026-09-01, and a flag still sent is
            # a flag still read somewhere — docs/solutions/stale-flag-still-read.md.
            "feared_outcome": feared_outcome,
            "da_approved": da_approved,
            "behaviors": behaviors_data,
        })

    # Steps that hang off the plan with no situation. The flat ladder lets a clinician create
    # these, and until 2026-08-31 the child never saw them — this endpoint only looked for steps
    # under a situation. Shown as their own group so the child's screen, which picks a group then
    # shows its steps, does not have to change shape.
    ungrouped_result = await db.execute(
        select(AvoidanceBehavior).where(
            AvoidanceBehavior.treatment_plan_id == plan.id,
            AvoidanceBehavior.trigger_situation_id.is_(None),
            AvoidanceBehavior.behavior_type != OBSERVATION,
        ).order_by(
            AvoidanceBehavior.distress_thermometer_when_refraining.is_(None),
            AvoidanceBehavior.distress_thermometer_when_refraining
        )
    )
    ungrouped = ungrouped_result.scalars().all()
    if ungrouped:
        situations.append({
            # Not a real situation, so not a real id. The child's app uses this only to know which
            # group is selected; nothing is fetched by it.
            "id": "ungrouped",
            "name": "Other steps",
            "feared_outcome": None,
            "da_approved": False,
            "behaviors": [await build_step(b) for b in ungrouped],
        })

    # The ladder, flat — every rung in one list, easiest first, with its situation as a quiet
    # label. This is what the child's home reads now: they pick a rung, not a situation and then a
    # behaviour inside it. `situations` above is kept because the progress screens still derive
    # from it; it goes when they move over.
    #
    # A rung is a smaller version of the situation and nothing else — see
    # app/core/behavior_types.py. A safety behaviour is a thing to stop before the exposures, not a
    # step to climb, and an observation was never a behaviour at all.
    flat: list[dict] = []
    step_fears = await _step_feared_outcomes(db, [
        step["id"] for group in situations for step in group["behaviors"]
        if step["behavior_type"] in LADDER_TYPES
    ])
    for group in situations:
        for step in group["behaviors"]:
            if step["behavior_type"] not in LADDER_TYPES:
                continue
            flat.append({
                **step,
                "situation_id": group["id"],
                "situation_name": None if group["id"] == "ungrouped" else group["name"],
                # The step's own arrow (or, for a sub-situation, its combination's) before the
                # situation's. Peter, 2026-10-15: the arrow is done per combination.
                "feared_outcome": step_fears.get(step["id"]) or group["feared_outcome"],
                "is_recommended": str(plan.recommended_rung_id or "") == step["id"],
            })

    # Easiest first, and they pick off the top (Peter, 2026-09-01). Unscored rungs sit at the end
    # rather than counting as a zero and jumping the queue.
    flat.sort(key=lambda r: (r["dt"] is None, r["dt"] if r["dt"] is not None else 0))

    return {
        "plan": {
            "id": str(plan.id),
            # The child's Progress tab says so when their parent can see this.
            "shared_with_parent": patient.progress_shared_with_parent_at is not None,
            "status": plan.status,
            "nickname": plan.nickname,
            # One switch for the whole ladder. Until the clinician turns it on the child has
            # nothing to do, whatever is on the plan.
            "ladder_active": plan.ladder_active,
            "recommended_rung_id": str(plan.recommended_rung_id) if plan.recommended_rung_id else None,
        },
        "rungs": flat if plan.ladder_active else [],
        "situations": situations
    }


@patient_router.get("/behaviors/{behavior_id}")
async def get_behavior_detail(
    behavior_id: uuid.UUID,
    context: tuple = Depends(get_patient_context),
    db: AsyncSession = Depends(get_db)
):
    """One step, for the setup, exposure and record screens."""
    _, patient = context
    from app.models.treatment import TreatmentPlan, TriggerSituation, AvoidanceBehavior

    behavior = (await db.execute(
        select(AvoidanceBehavior).where(
            AvoidanceBehavior.id == behavior_id,
            # An observation came out of the parent's monitoring log. It was never a step, and the
            # child's app has no reason to fetch the parent's words about them.
            AvoidanceBehavior.behavior_type != OBSERVATION,
        )
    )).scalar_one_or_none()
    if not behavior:
        raise HTTPException(status_code=404, detail="Behavior not found")

    trigger = None
    if behavior.trigger_situation_id is not None:
        trigger = (await db.execute(
            select(TriggerSituation).where(TriggerSituation.id == behavior.trigger_situation_id)
        )).scalar_one_or_none()

    # Whose step is it. Through its own plan link first; rows written before that column existed
    # only have a situation, so fall back to the situation's plan. Finding the patient through the
    # situation alone made a step with no situation "not found" on every screen that reads it.
    plan_id = behavior.treatment_plan_id or (trigger.treatment_plan_id if trigger else None)
    plan = None
    if plan_id is not None:
        plan = (await db.execute(
            select(TreatmentPlan).where(
                TreatmentPlan.id == plan_id,
                TreatmentPlan.patient_id == patient.id,
            )
        )).scalar_one_or_none()
    # A step whose situation sits on a different plan from the step itself would otherwise hand
    # back that other plan's situation name and feared outcome. Refuse it.
    if not plan or (trigger is not None and trigger.treatment_plan_id != plan.id):
        raise HTTPException(status_code=404, detail="Not authorized")

    situation = None
    if trigger is not None:
        feared_outcome, da_approved = await _feared_outcome_for(db, trigger.id)
        situation = {
            "id": str(trigger.id),
            "name": trigger.name,
            "feared_outcome": feared_outcome,
            "da_approved": da_approved,
        }

    # The safety and avoidance behaviors and rituals on this situation, for the setup question
    # "Which safety or avoidance behaviors or rituals might you want to do?". The child's own plan
    # only: the situation was checked against their plan above, and the ladder payload already
    # gives the child these same rows. docs/plans/exposure-worksheet-questions.md
    safety_behaviors: list[str] = []
    if trigger is not None:
        rows = (await db.execute(
            select(AvoidanceBehavior.name).where(
                AvoidanceBehavior.trigger_situation_id == trigger.id,
                AvoidanceBehavior.behavior_type.in_(SAFETY_QUESTION_TYPES),
            ).order_by(AvoidanceBehavior.created_at)
        )).scalars().all()
        safety_behaviors = list(dict.fromkeys(n.strip() for n in rows if n and n.strip()))

    return {
        "id": str(behavior.id),
        "name": behavior.name,
        "behavior_type": behavior.behavior_type,
        "dt": float(behavior.distress_thermometer_when_refraining) if behavior.distress_thermometer_when_refraining is not None else None,
        "safety_behaviors": safety_behaviors,
        # One switch for the whole ladder. The exposure screen used to check the situation's own
        # on/off flag instead, and new situations are created with that off — so a child tapping a
        # scheduled exposure on one was sent back to the home.
        "ladder_active": bool(plan.ladder_active),
        # None for a step with no situation.
        "situation": situation,
    }


@patient_router.post("/behaviors/{behavior_id}/experiments", status_code=status.HTTP_201_CREATED)
async def patient_create_behavior_experiment(
    behavior_id: uuid.UUID,
    data: ExperimentCreate,
    context: tuple = Depends(get_patient_context),
    db: AsyncSession = Depends(get_db)
):
    _, patient = context
    from app.models.treatment import TreatmentPlan, TriggerSituation, AvoidanceBehavior

    # Validate behavior belongs to patient's plan
    b_result = await db.execute(
        select(AvoidanceBehavior).where(AvoidanceBehavior.id == behavior_id)
    )
    behavior = b_result.scalar_one_or_none()
    if not behavior:
        raise HTTPException(status_code=404, detail="Behavior not found")

    ts_result = await db.execute(
        select(TriggerSituation).where(TriggerSituation.id == behavior.trigger_situation_id)
    )
    trigger = ts_result.scalar_one_or_none()
    if not trigger:
        raise HTTPException(status_code=404, detail="Situation not found")

    plan_result = await db.execute(
        select(TreatmentPlan).where(
            TreatmentPlan.id == trigger.treatment_plan_id,
            TreatmentPlan.patient_id == patient.id
        )
    )
    if not plan_result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Not authorized")

    experiment = await create_experiment_for_behavior(
        db, behavior_id, patient.id, patient.organization_id, data
    )
    return experiment


@patient_router.post("/experiments/{experiment_id}/commit")
async def commit_my_experiment(
    experiment_id: uuid.UUID,
    context: tuple = Depends(get_patient_context),
    db: AsyncSession = Depends(get_db)
):
    _, patient = context
    experiment = await commit_experiment(db, experiment_id, patient.id)
    return {"status": experiment.status, "committed_at": experiment.committed_at.isoformat()}


@patient_router.post("/experiments/{experiment_id}/too-hard")
async def too_hard_experiment(
    experiment_id: uuid.UUID,
    body: TooHardRequest,
    context: tuple = Depends(get_patient_context),
    db: AsyncSession = Depends(get_db)
):
    user, patient = context
    experiment = await mark_too_hard(db, experiment_id, user, patient, body.reason, at=body.at)
    return {"status": experiment.status, "too_hard_at": experiment.too_hard_at.isoformat()}


@patient_router.get("/experiments/{experiment_id}/tips")
async def get_experiment_tips(
    experiment_id: uuid.UUID,
    context: tuple = Depends(get_patient_context),
    db: AsyncSession = Depends(get_db),
):
    """JIT tips for an experiment's situation: every always_show tip, plus any
    tip whose tags overlap the situation's tags. Ordered by display_order."""
    from app.models.treatment import AvoidanceBehavior
    from app.models.jit_content import JitTip, JitTipTag, TriggerSituationTag

    _, patient = context

    experiment = (await db.execute(
        select(Experiment).where(
            Experiment.id == experiment_id,
            Experiment.patient_id == patient.id,
        )
    )).scalar_one_or_none()
    if not experiment:
        raise HTTPException(status_code=404, detail="Experiment not found")

    # experiment -> behavior -> situation
    situation_id = None
    if experiment.avoidance_behavior_id:
        situation_id = (await db.execute(
            select(AvoidanceBehavior.trigger_situation_id).where(
                AvoidanceBehavior.id == experiment.avoidance_behavior_id
            )
        )).scalar_one_or_none()

    situation_tag_ids: set = set()
    if situation_id:
        situation_tag_ids = set((await db.execute(
            select(TriggerSituationTag.tag_id).where(
                TriggerSituationTag.trigger_situation_id == situation_id
            )
        )).scalars().all())

    tips = (await db.execute(
        # Only tips written for the child's exposure screen — parent-audience tips must never
        # surface here. The parent app filters the same way (audience == "parent").
        select(JitTip).where(JitTip.is_active.is_(True), JitTip.audience == "teen").order_by(
            JitTip.display_order, JitTip.created_at
        )
    )).scalars().all()

    out = []
    for tip in tips:
        if tip.always_show:
            out.append({"id": str(tip.id), "title": tip.title, "body": tip.body})
            continue
        if not situation_tag_ids:
            continue
        tip_tag_ids = set((await db.execute(
            select(JitTipTag.tag_id).where(JitTipTag.jit_tip_id == tip.id)
        )).scalars().all())
        if tip_tag_ids & situation_tag_ids:
            out.append({"id": str(tip.id), "title": tip.title, "body": tip.body})

    return out


@patient_router.get("/experiments/pending")
async def get_pending_experiments(
    context: tuple = Depends(get_patient_context),
    db: AsyncSession = Depends(get_db)
):
    _, patient = context
    result = await db.execute(
        select(Experiment).where(
            Experiment.patient_id == patient.id,
            Experiment.status.in_(["planned", "committed"])
        ).order_by(Experiment.created_at.desc())
    )
    return result.scalars().all()


@patient_router.post("/rungs/{rung_id}/experiments", status_code=status.HTTP_201_CREATED)
async def patient_create_experiment(
    rung_id: uuid.UUID,
    data: ExperimentCreate,
    context: tuple = Depends(get_patient_context),
    db: AsyncSession = Depends(get_db)
):
    _, patient = context
    experiment = await create_experiment(
        db, rung_id, patient.id, patient.organization_id, data
    )
    return experiment


@patient_router.put("/experiments/{experiment_id}/before")
async def patient_save_before_state(
    experiment_id: uuid.UUID,
    data: ExperimentBeforeState,
    context: tuple = Depends(get_patient_context),
    db: AsyncSession = Depends(get_db)
):
    _, patient = context
    # The child, not just the clinic. Without patient_id any signed-in child could overwrite another
    # child's answers in the same clinic — the fault get_experiment's docstring describes, still open
    # on this route until 2026-09-10.
    experiment = await save_before_state(
        db, experiment_id, patient.organization_id, data, patient_id=patient.id
    )
    return experiment


@patient_router.put("/experiments/{experiment_id}/after")
async def patient_save_after_state(
    experiment_id: uuid.UUID,
    data: ExperimentAfterState,
    context: tuple = Depends(get_patient_context),
    db: AsyncSession = Depends(get_db)
):
    user, patient = context
    # The child, not just the clinic — the same hole as /before, found the same day.
    experiment = await save_after_state(
        db, experiment_id, patient.organization_id, data, patient_id=patient.id
    )
    if experiment.recorded_by is None:
        experiment.recorded_by = "child"
        await db.commit()

    if experiment.status == "completed":
        await notify_clinician_completed(db, user, patient, experiment)

    return experiment


@patient_router.get("/action-plan")
async def get_my_action_plan(
    context: tuple = Depends(get_patient_context),
    db: AsyncSession = Depends(get_db)
):
    """The child's current action plan: their own items, and parent instructions the clinician
    shared. None until one is published. docs/plans/action-plans-build.md"""
    from app.services import action_plan_service
    _, patient = context
    plan = await action_plan_service.current_for_family(db, patient.id)
    if plan is None:
        return None
    return (await action_plan_service.plans_out(db, [plan], audience="child"))[0]


class _TickIn(BaseModel):
    done: bool


@patient_router.put("/action-plan-items/{item_id}/tick")
async def child_ticks(
    item_id: uuid.UUID,
    data: _TickIn,
    context: tuple = Depends(get_patient_context),
    db: AsyncSession = Depends(get_db),
):
    """The child ticks a tool, strategy or reward on their own plan. Not a parent-only line."""
    from app.models.action_plan import ActionPlan, ActionPlanItem
    from app.services import action_plan_service
    _, patient = context
    item = (await db.execute(
        select(ActionPlanItem).join(ActionPlan, ActionPlan.id == ActionPlanItem.action_plan_id).where(
            ActionPlanItem.id == item_id, ActionPlan.patient_id == patient.id, ActionPlan.published_at.is_not(None),
            ActionPlanItem.kind.in_(action_plan_service.FAMILY_TICKS), ActionPlanItem.parent_only.is_(False),
        )
    )).scalar_one_or_none()
    if item is None:
        raise HTTPException(status_code=404, detail="Item not found")
    action_plan_service.tick(item, data.done, "child")
    await db.commit()
    plan = await db.get(ActionPlan, item.action_plan_id)
    return (await action_plan_service.plans_out(db, [plan], audience="child"))[0]


@patient_router.get("/messages")
async def get_my_messages(
    context: tuple = Depends(get_patient_context),
    db: AsyncSession = Depends(get_db)
):
    current_user, _ = context
    from sqlalchemy import or_
    result = await db.execute(
        select(Message)
        .where(
            or_(
                Message.recipient_user_id == current_user.id,
                Message.sender_user_id == current_user.id,
            ),
            # Never a parent's thread. Nothing writes a child onto a parent message today, so this
            # changes nothing — it means the child/parent boundary holds by a check rather than by
            # that accident. Raised by the security review, 2026-09-15.
            Message.audience != "parent",
        )
        .order_by(Message.created_at.asc())
    )
    messages = result.scalars().all()
    return [
        {
            "id": str(m.id),
            "content": m.content,
            "message_type": m.message_type,
            "sender_user_id": str(m.sender_user_id),
            "created_at": m.created_at.isoformat() if m.created_at else None,
            "read_at": m.read_at.isoformat() if m.read_at else None,
        }
        for m in messages
    ]


class PatientMessageCreate(BaseModel):
    content: str
    message_type: str = "general"


@patient_router.post("/messages", status_code=status.HTTP_201_CREATED)
async def send_my_message(
    data: PatientMessageCreate,
    context: tuple = Depends(get_patient_context),
    db: AsyncSession = Depends(get_db)
):
    current_user, patient = context
    if not patient.primary_practitioner_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No primary practitioner assigned",
        )
    practitioner_result = await db.execute(
        select(PractitionerProfile).where(
            PractitionerProfile.id == patient.primary_practitioner_id
        )
    )
    practitioner = practitioner_result.scalar_one_or_none()
    if not practitioner:
        raise HTTPException(status_code=404, detail="Primary practitioner not found")

    message = Message(
        organization_id=patient.organization_id,
        sender_user_id=current_user.id,
        recipient_user_id=practitioner.user_id,
        patient_id=patient.id,
        content=data.content,
        message_type=data.message_type,
        sender_type="patient",
    )
    db.add(message)
    await db.commit()
    await db.refresh(message)
    return {
        "id": str(message.id),
        "content": message.content,
        "message_type": message.message_type,
        "sender_user_id": str(message.sender_user_id),
        "created_at": message.created_at.isoformat() if message.created_at else None,
        "read_at": message.read_at.isoformat() if message.read_at else None,
    }


@patient_router.put("/messages/{message_id}/read")
async def mark_my_message_read(
    message_id: uuid.UUID,
    context: tuple = Depends(get_patient_context),
    db: AsyncSession = Depends(get_db)
):
    current_user, _ = context
    result = await db.execute(
        select(Message).where(Message.id == message_id)
    )
    message = result.scalar_one_or_none()
    if not message:
        raise HTTPException(status_code=404, detail="Message not found")
    if message.recipient_user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized")
    if message.read_at is None:
        message.read_at = datetime.now(timezone.utc)
        await db.commit()
    return {"success": True}


class AccessGrantResponse(BaseModel):
    practitioner_id: uuid.UUID
    practitioner_name: str
    granted_at: datetime
    granted_by_backfill: bool
    #  The therapist this patient belongs to. Their access cannot be revoked.
    is_owner: bool


class PatientAccessResponse(BaseModel):
    """Everyone who can open the patient, and whether the caller may change that.

    An object rather than a bare list because a covering clinician sees the same names as the
    owner but can change none of them, and the screen has to know which of the two it is.
    """
    can_manage: bool
    grants: list[AccessGrantResponse]


class GrantAccessRequest(BaseModel):
    practitioner_id: uuid.UUID


class SetOwnerRequest(BaseModel):
    practitioner_id: uuid.UUID


@router.get("/{patient_id}/access", response_model=PatientAccessResponse)
async def list_patient_access(
    patient: PatientProfile = Depends(get_permitted_patient),
    context: tuple = Depends(get_practitioner_context),
    db: AsyncSession = Depends(get_db),
):
    """Which clinicians can open this patient. Institution admins are not listed - they are not
    grants, and showing them here would suggest they can be revoked from this screen."""
    _, practitioner = context
    grants = await list_grants(db, patient.id)
    out = []
    for grant in grants:
        result = await db.execute(
            select(PractitionerProfile).where(PractitionerProfile.id == grant.practitioner_id)
        )
        who = result.scalar_one_or_none()
        out.append(AccessGrantResponse(
            practitioner_id=grant.practitioner_id,
            practitioner_name=who.name if who else "Unknown",
            granted_at=grant.created_at,
            granted_by_backfill=grant.granted_by_practitioner_id is None,
            is_owner=grant.practitioner_id == patient.primary_practitioner_id,
        ))
    return PatientAccessResponse(
        can_manage=await may_manage_access(db, patient, practitioner),
        grants=out,
    )


@router.post("/{patient_id}/access", response_model=AccessGrantResponse,
             status_code=status.HTTP_201_CREATED)
async def grant_patient_access(
    data: GrantAccessRequest,
    patient: PatientProfile = Depends(get_permitted_patient),
    context: tuple = Depends(get_practitioner_context),
    db: AsyncSession = Depends(get_db),
):
    """Give another clinician in this institution access. Reaching here means the caller can see
    the patient themselves - that is what the dependency checked."""
    _, practitioner = context
    grant = await grant_access(db, patient, data.practitioner_id, practitioner)
    result = await db.execute(
        select(PractitionerProfile).where(PractitionerProfile.id == grant.practitioner_id)
    )
    who = result.scalar_one_or_none()
    return AccessGrantResponse(
        practitioner_id=grant.practitioner_id,
        practitioner_name=who.name if who else "Unknown",
        granted_at=grant.created_at,
        granted_by_backfill=False,
        is_owner=grant.practitioner_id == patient.primary_practitioner_id,
    )


@router.delete("/{patient_id}/access/{practitioner_id}", status_code=status.HTTP_204_NO_CONTENT)
async def revoke_patient_access(
    practitioner_id: uuid.UUID,
    patient: PatientProfile = Depends(get_permitted_patient),
    context: tuple = Depends(get_practitioner_context),
    db: AsyncSession = Depends(get_db),
):
    _, practitioner = context
    await revoke_access(db, patient, practitioner_id, practitioner)


@router.put("/{patient_id}/owner", status_code=status.HTTP_204_NO_CONTENT)
async def set_patient_owner(
    data: SetOwnerRequest,
    patient: PatientProfile = Depends(get_permitted_patient),
    context: tuple = Depends(get_practitioner_context),
    db: AsyncSession = Depends(get_db),
):
    """Hand the patient to another clinician.

    The owner's access cannot be revoked, so without this an admin could not take a departing
    therapist off a patient at all.
    """
    _, practitioner = context
    await set_owner(db, patient, data.practitioner_id, practitioner)


class AccessLogEntry(BaseModel):
    user_name: str
    user_email: str
    method: str | None
    path: str | None
    via: str
    occurred_at: datetime


@router.get("/{patient_id}/access-log", response_model=list[AccessLogEntry])
async def read_access_log(
    patient_id: uuid.UUID,
    patient: PatientProfile = Depends(get_permitted_patient),
    context: tuple = Depends(get_practitioner_context),
    db: AsyncSession = Depends(get_db),
    limit: int = Query(200, ge=1, le=1000),
):
    """Who opened this patient's record. Institution admins only.

    Deliberately not every clinician with a grant: this log records the people who read the file,
    and letting them decide what it says is the wrong shape.
    """
    user, practitioner = context
    if not await is_institution_admin(db, user.id, practitioner.organization_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")

    result = await db.execute(
        select(
            PatientAccessLog,
            # An office manager's view has no clinician; their own name comes from their profile.
            func.coalesce(PractitionerProfile.name, PracticeManagerProfile.name),
            User.email,
        )
        .join(User, User.id == PatientAccessLog.user_id)
        .outerjoin(PractitionerProfile, PractitionerProfile.id == PatientAccessLog.practitioner_id)
        .outerjoin(PracticeManagerProfile, PracticeManagerProfile.user_id == PatientAccessLog.user_id)
        .where(PatientAccessLog.patient_id == patient.id)
        .order_by(PatientAccessLog.occurred_at.desc())
        .limit(limit)
    )
    return [
        AccessLogEntry(
            user_name=name or "Unknown",
            user_email=email,
            method=entry.method,
            path=entry.path,
            via=entry.via,
            occurred_at=entry.occurred_at,
        )
        for entry, name, email in result.all()
    ]


def _closed_state(patient: PatientProfile) -> dict:
    """Just enough for the caller to update the row it is looking at."""
    phase = Phase.CLOSED if patient.closed_at else Phase.NEW
    return {
        "id": patient.id,
        "closed_at": patient.closed_at,
        # Only meaningful for CLOSED. When reopening, the list refetches to get the real phase,
        # which depends on plan and monitoring state this endpoint does not load.
        "phase": phase.value,
        "phase_label": LABELS[phase],
    }


class ClosedState(BaseModel):
    id: uuid.UUID
    closed_at: datetime | None
    phase: str
    phase_label: str


@router.post("/{patient_id}/close", response_model=ClosedState)
async def close_patient(
    patient: PatientProfile = Depends(get_permitted_patient),
    context: tuple = Depends(get_practitioner_context),
    db: AsyncSession = Depends(get_db),
):
    """Treatment finished.

    The patient keeps everything and the clinician can still read all of it. What this stops is the
    child's app and the parent's app — Peter, 2026-08-31: they should not carry on using them
    unsupervised once a clinician has closed the case.

    Reversible. Treatment restarting is ordinary.
    """
    _, practitioner = context
    if patient.closed_at is None:
        patient.closed_at = datetime.now(timezone.utc)
        patient.closed_by_practitioner_id = practitioner.id
        await db.commit()
        await db.refresh(patient)
    return _closed_state(patient)


@router.post("/{patient_id}/reopen", response_model=ClosedState)
async def reopen_patient(
    patient: PatientProfile = Depends(get_permitted_patient),
    db: AsyncSession = Depends(get_db),
):
    """Treatment starting again. Gives the family their apps back."""
    if patient.closed_at is not None:
        patient.closed_at = None
        patient.closed_by_practitioner_id = None
        await db.commit()
        await db.refresh(patient)
    return _closed_state(patient)


class MaintenanceState(BaseModel):
    id: uuid.UUID
    maintenance_at: datetime | None


@router.post("/{patient_id}/maintenance", response_model=MaintenanceState)
async def start_maintenance(
    patient: PatientProfile = Depends(get_permitted_patient),
    context: tuple = Depends(get_practitioner_context),
    db: AsyncSession = Depends(get_db),
):
    """The clinician moves the patient into maintenance, by hand.

    Only the phase changes. What else is different for a patient in maintenance is still to be
    decided (Peter, 2026-10-21, issue #53), so nothing else reads this yet.
    """
    _, practitioner = context
    if patient.maintenance_at is None:
        patient.maintenance_at = datetime.now(timezone.utc)
        patient.maintenance_by_practitioner_id = practitioner.id
        await db.commit()
        await db.refresh(patient)
    return MaintenanceState(id=patient.id, maintenance_at=patient.maintenance_at)


@router.post("/{patient_id}/end-maintenance", response_model=MaintenanceState)
async def end_maintenance(
    patient: PatientProfile = Depends(get_permitted_patient),
    db: AsyncSession = Depends(get_db),
):
    """Back to treatment. The phase goes back to whatever the plan and monitoring say."""
    if patient.maintenance_at is not None:
        patient.maintenance_at = None
        patient.maintenance_by_practitioner_id = None
        await db.commit()
        await db.refresh(patient)
    return MaintenanceState(id=patient.id, maintenance_at=patient.maintenance_at)


class ColleagueResponse(BaseModel):
    id: uuid.UUID
    name: str
    credentials: str | None
    is_org_admin: bool
    is_me: bool


@practitioners_router.get("", response_model=list[ColleagueResponse])
async def list_my_colleagues(
    context: tuple = Depends(get_practitioner_context),
    db: AsyncSession = Depends(get_db),
):
    """The clinicians in my institution.

    Needed to hand a patient over: the grant endpoints take a practitioner id and nothing returned
    one. Scoped to the caller's own institution — a clinician elsewhere must not learn who works
    here. It returns no patient data at all.
    """
    current_user, me = context
    result = await db.execute(
        select(PractitionerProfile, UserRole)
        .join(UserRole, UserRole.user_id == PractitionerProfile.user_id)
        .join(User, User.id == PractitionerProfile.user_id)
        .where(
            PractitionerProfile.organization_id == me.organization_id,
            UserRole.organization_id == me.organization_id,
            UserRole.role == "practitioner",
            # Removed from the practice: not someone a patient can be handed to.
            User.deactivated_at.is_(None),
        )
        .order_by(PractitionerProfile.name)
    )
    return [
        ColleagueResponse(
            id=prof.id,
            name=prof.name,
            credentials=prof.credentials,
            is_org_admin=bool(role.is_org_admin),
            is_me=prof.id == me.id,
        )
        for prof, role in result.all()
    ]


class MyProfileResponse(BaseModel):
    id: uuid.UUID
    name: str
    credentials: str | None
    phone_number: str | None
    email: str
    is_org_admin: bool
    # On the CODESIGN_VIEWERS list, so the co-design sign-up page can say "no access" without
    # asking for the list. docs/plans/codesign-viewer.md
    can_view_codesign: bool


class MyProfileUpdate(BaseModel):
    name: str
    credentials: str | None = None
    phone_number: str | None = None


def _my_profile(profile: PractitionerProfile, user: User, is_admin: bool) -> MyProfileResponse:
    return MyProfileResponse(
        id=profile.id,
        name=profile.name,
        credentials=profile.credentials,
        phone_number=profile.phone_number,
        email=user.email,
        is_org_admin=is_admin,
        can_view_codesign=can_view_codesign(user.email),
    )


@practitioners_router.get("/me", response_model=MyProfileResponse)
async def read_my_profile(
    context: tuple = Depends(get_practitioner_context),
    db: AsyncSession = Depends(get_db),
):
    """My own details.

    There is no practitioner id in the path on purpose: this route can only ever return the caller,
    so there is no id to get wrong. `/auth/me` does not carry the name, credentials or phone —
    those live on the practitioner profile and had nowhere to be read or written.
    """
    current_user, practitioner = context
    return _my_profile(
        practitioner,
        current_user,
        await is_institution_admin(db, current_user.id, practitioner.organization_id),
    )


@practitioners_router.put("/me", response_model=MyProfileResponse)
async def update_my_profile(
    data: MyProfileUpdate,
    context: tuple = Depends(get_practitioner_context),
    db: AsyncSession = Depends(get_db),
):
    """Change my own name, credentials or phone. Same reasoning as above — no id, no target but me.

    The name shows on the patient page and on a plan, so it cannot be blanked.
    """
    current_user, practitioner = context
    name = data.name.strip()
    if not name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Your name cannot be empty — it appears on your patients' records.",
        )

    practitioner.name = name
    practitioner.credentials = (data.credentials or "").strip() or None
    practitioner.phone_number = (data.phone_number or "").strip() or None
    await db.commit()
    await db.refresh(practitioner)
    return _my_profile(
        practitioner,
        current_user,
        await is_institution_admin(db, current_user.id, practitioner.organization_id),
    )
