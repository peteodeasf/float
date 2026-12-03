"""Co-design sign-ups from floatcbt.com/codesign. docs/plans/codesign-signup.md

Two groups, kept apart. High school (13 to 17): a teen signs up, and their parent gets a link to
give permission. College (18 to 20): a student ticks the two boxes under the agreement and is
confirmed at once.

Open, with no dates (Peter, 2026-12-03: "remove the sign up deadline and change so that people can
just sign up for a session (without mentioning dates)"). A sign-up has no session, and Sally
arranges the dates by hand. The November sign-ups keep their dates and seats, and the list shows
them as before.

The public routes take no login: signing up, the college agreement, and the permission link (an
unguessable token). The routes without "college" in them are high school only. The list of who signed up is for Float's admins,
and for the clinician logins named in the CODESIGN_VIEWERS setting (docs/plans/codesign-viewer.md).

Not patients: nothing here reads or writes a patient, family or clinician record.
"""
import hashlib
import logging
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, EmailStr, Field, StrictBool, StringConstraints
from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.routers.admin import get_admin_context
from app.api.routers.patients import get_practitioner_context
from app.core.config import settings
from app.core.database import get_db
from app.models.codesign import COLLEGE, HIGH_SCHOOL, CodesignSession, CodesignSignup
from app.models.user import User
from app.services import codesign_agreement, codesign_form, email_service
from app.services.codesign_viewers import can_view_codesign

router = APIRouter(tags=["codesign"])
logger = logging.getLogger(__name__)

EASTERN = ZoneInfo("America/New_York")
COLLEGE_AGES = range(18, 21)
# A November sign-up held its two seats this long while the parent had not given permission. A
# sign-up with no dates holds no seats, so it waits for the parent's answer with no time limit.
HOLD = timedelta(days=3)
# The same anti-bot bargain as the waitlist: a real person takes longer than this to fill the form.
MIN_FILL_MS = 3000
# At most this many sign-ups a day for one email address, so the page cannot be used to send a
# stream of emails to someone.
MAX_PER_EMAIL_PER_DAY = 3


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _when(s: CodesignSession) -> str:
    """"Tuesday, November 3 at 12pm Eastern"."""
    local = s.starts_at.astimezone(EASTERN)
    hour = local.strftime("%I").lstrip("0")
    minutes = "" if local.minute == 0 else local.strftime(":%M")
    return f"{local.strftime('%A, %B')} {local.day} at {hour}{minutes}{local.strftime('%p').lower()} Eastern"


def _holding(now: datetime):
    """Sign-ups that count against a session's seats: college (confirmed when they sign up), high
    school confirmed, or high school still inside the hold with no answer yet. A declined form frees
    its seats at once."""
    return or_(
        CodesignSignup.audience == COLLEGE,
        CodesignSignup.permission_given_at.is_not(None),
        and_(CodesignSignup.created_at > now - HOLD, CodesignSignup.form_submitted_at.is_(None)),
    )


async def _taken(db: AsyncSession, now: datetime) -> dict[uuid.UUID, int]:
    taken: dict[uuid.UUID, int] = {}
    for column in (CodesignSignup.session1_id, CodesignSignup.session2_id):
        rows = (await db.execute(
            select(column, func.count()).where(_holding(now)).group_by(column)
        )).all()
        for session_id, n in rows:
            taken[session_id] = taken.get(session_id, 0) + n
    return taken


def _status(s: CodesignSignup, now: datetime) -> str:
    if s.permission_given_at is not None:
        return "confirmed"
    if _answered(s):
        return "declined"
    if s.session1_id is None:
        return "waiting"
    return "waiting" if s.created_at > now - HOLD else "released"


def _session_out(s: CodesignSession, taken: int) -> dict:
    return {
        "id": str(s.id),
        "week": s.week,
        "starts_at": s.starts_at.isoformat(),
        "label": _when(s),
        "seats_left": max(s.seats - taken, 0),
        "full": taken >= s.seats,
    }


async def _sessions_of(db: AsyncSession, audience: str):
    """One group's November sessions in date order."""
    query = select(CodesignSession).where(CodesignSession.audience == audience)
    return (await db.execute(query.order_by(CodesignSession.starts_at))).scalars().all()


def _is_bot(company: str, elapsed_ms: int | None) -> bool:
    # `company` is hidden from people, so a value means a bot filled it.
    return bool(company.strip()) or (elapsed_ms is not None and elapsed_ms < MIN_FILL_MS)


async def _refuse_too_many(db: AsyncSession, emails: set[str], now: datetime) -> None:
    for email in emails:
        recent = (await db.execute(
            select(func.count()).select_from(CodesignSignup).where(
                or_(CodesignSignup.teen_email == email, CodesignSignup.parent_email == email),
                CodesignSignup.created_at > now - timedelta(days=1),
            )
        )).scalar()
        if recent >= MAX_PER_EMAIL_PER_DAY:
            raise HTTPException(status_code=429, detail="Too many sign-ups for this email today.")


# ── Public: high school ──────────────────────────────────────────────────────

class SignupIn(BaseModel):
    teen_first_name: str = Field(min_length=1, max_length=100)
    teen_last_name: str = Field(min_length=1, max_length=100)
    teen_age: int = Field(ge=13, le=17)
    teen_email: EmailStr
    parent_name: str = Field(min_length=1, max_length=200)
    parent_email: EmailStr
    # Anti-bot: see _is_bot.
    company: str = ""
    elapsed_ms: int | None = None


@router.post("/codesign/signups")
async def sign_up(data: SignupIn, db: AsyncSession = Depends(get_db)):
    # Drop bots silently: success, so they get no signal, but nothing saved or sent.
    if _is_bot(data.company, data.elapsed_ms):
        return {"success": True}

    now = _now()
    teen_first = data.teen_first_name.strip()
    teen_last = data.teen_last_name.strip()
    parent_name = data.parent_name.strip()
    if not (teen_first and teen_last and parent_name):
        raise HTTPException(status_code=422, detail="Please fill in every name.")
    teen_email = data.teen_email.lower().strip()
    parent_email = data.parent_email.lower().strip()

    await _refuse_too_many(db, {teen_email, parent_email}, now)

    token = secrets.token_urlsafe(32)
    signup = CodesignSignup(
        audience=HIGH_SCHOOL, teen_first_name=teen_first, teen_last_name=teen_last, teen_age=data.teen_age,
        teen_email=teen_email, parent_name=parent_name, parent_email=parent_email,
        permission_token_hash=_hash(token),
    )
    db.add(signup)
    await db.commit()

    link = f"{settings.WEBSITE_URL}/codesign/permission/?t={token}"
    await email_service.send_codesign_email(
        to_email=parent_email,
        subject=f"Your permission for {teen_first} to join Float's teen design sessions",
        heading=f"{teen_first} has signed up to help design Float",
        paragraphs=[
            f"Hi {parent_name}. {teen_first} has signed up for two virtual group sessions where "
            "teens tell us what they think about how apps should look, feel and work. Each one is "
            "45–60 minutes on video, and teens are paid $60 for joining both.",
            "We need your permission before they take part. Once you've given it, Sally will email "
            "to arrange the sessions.",
        ],
        cta_label="Read the permission form",
        cta_link=link,
    )
    await email_service.send_codesign_email(
        to_email=teen_email,
        subject="You're signed up to help design Float",
        heading=f"Thanks, {teen_first}. You're signed up.",
        paragraphs=[
            f"We've emailed {parent_name} to ask for their permission. Once they've given it, "
            "Sally will email you to arrange the sessions.",
        ],
    )
    name = _short_name(teen_first, teen_last)
    await _tell_the_team(db, f"New co-design sign-up, high school: {name}",
                         f"{name} (high school) signed up. They have no dates yet.")
    return {"success": True}


# ── Public: college ──────────────────────────────────────────────────────────

@router.get("/codesign/college/agreement")
async def college_agreement():
    """The agreement the page shows above the two boxes, with its version."""
    return codesign_agreement.agreement()


class CollegeSignupIn(BaseModel):
    first_name: str = Field(min_length=1, max_length=100)
    last_name: str = Field(min_length=1, max_length=100)
    # Checked in the route, so the refusal can say plainly who the sessions are for.
    age: int = Field(ge=0, le=150)
    email: EmailStr
    # StrictBool, so a missing box, or "yes" sent as text, is refused rather than read as ticked.
    agrees_to_recording: StrictBool
    agrees_to_take_part: StrictBool
    agreement_version: str = Field(max_length=100)
    # Anti-bot: see _is_bot.
    company: str = ""
    elapsed_ms: int | None = None


def _college_copy(signup: CodesignSignup) -> list[str]:
    """The student's copy of what they agreed to: the wording, both answers, when, and the version."""
    a = codesign_agreement
    return [
        "Sally will email you to arrange the session.",
        f"This is your copy of what you agreed to when you signed up on {_stamp(signup.agreed_at)}:",
        *a.as_paragraphs(),
        *(f"{text} {_yes(getattr(signup, key))}" for key, text in a.BOXES.items()),
        f"Version: {signup.agreement_version}",
        "If you have questions, or want to withdraw, email Sally McCarthy at sally@floatcbt.com.",
    ]


@router.post("/codesign/college/signups")
async def college_sign_up(data: CollegeSignupIn, db: AsyncSession = Depends(get_db)):
    """A college student signs up. No parent: they agree for themselves, so a sign-up with both
    boxes ticked is confirmed at once."""
    if _is_bot(data.company, data.elapsed_ms):
        return {"success": True}

    now = _now()

    first_name, last_name = data.first_name.strip(), data.last_name.strip()
    if not (first_name and last_name):
        raise HTTPException(status_code=422, detail="Please fill in every name.")
    if data.age not in COLLEGE_AGES:
        raise HTTPException(status_code=422, detail="The college sessions are for ages 18 to 20.")
    if not (data.agrees_to_recording and data.agrees_to_take_part):
        raise HTTPException(status_code=422, detail="Please tick both boxes to sign up.")
    if data.agreement_version != codesign_agreement.AGREEMENT_VERSION:
        # Only the wording the student read may be recorded as the wording agreed to.
        raise HTTPException(status_code=409, detail="The agreement has changed since the page was "
                                                    "opened. Please reload the page.")
    email = data.email.lower().strip()
    await _refuse_too_many(db, {email}, now)
    # One sign-up each, so a second tap does not make a second one.
    already = (await db.execute(select(func.count()).select_from(CodesignSignup).where(
        CodesignSignup.audience == COLLEGE, CodesignSignup.teen_email == email))).scalar()
    if already:
        raise HTTPException(status_code=409, detail="This email is already signed up. Questions? "
                                                    "Email sally@floatcbt.com.")

    signup = CodesignSignup(
        audience=COLLEGE, teen_first_name=first_name, teen_last_name=last_name, teen_age=data.age,
        teen_email=email,
        agrees_to_recording=True, agrees_to_take_part=True, agreed_at=now,
        agreement_version=codesign_agreement.AGREEMENT_VERSION,
    )
    db.add(signup)
    await db.commit()

    await email_service.send_codesign_email(
        to_email=email,
        subject="You're signed up to help design Float",
        heading=f"Thanks, {first_name}. You're signed up.",
        paragraphs=_college_copy(signup),
    )
    name = _short_name(first_name, last_name)
    await _tell_the_team(db, f"New co-design sign-up, college: {name}",
                         f"{name} (college) signed up. They have no date yet.")
    return {"success": True}


async def _by_token(db: AsyncSession, token: str, lock: bool = False) -> CodesignSignup:
    # High school only. A college sign-up has no permission link, and must never be answered as one.
    query = select(CodesignSignup).where(CodesignSignup.permission_token_hash == _hash(token),
                                         CodesignSignup.audience == HIGH_SCHOOL)
    if lock:
        query = query.with_for_update()
    signup = (await db.execute(query)).scalar_one_or_none()
    if signup is None:
        raise HTTPException(status_code=404, detail="This link isn't valid.")
    return signup


async def _dates(db: AsyncSession, signup: CodesignSignup) -> list[str]:
    """A November sign-up's two dates, or none for one made since the dates were dropped."""
    if signup.session1_id is None:
        return []
    s1 = await db.get(CodesignSession, signup.session1_id)
    s2 = await db.get(CodesignSession, signup.session2_id)
    return [_when(s1), _when(s2)]


@router.get("/codesign/permission/{token}")
async def read_permission(token: str, db: AsyncSession = Depends(get_db)):
    """What the parent sees: the form, the teen's first name and the two dates, if any. Nothing else about
    the teen or the parent, so the link alone gives away no surname, email or age."""
    signup = await _by_token(db, token)
    dates = await _dates(db, signup)
    return {
        "teen_first_name": signup.teen_first_name,
        "dates": dates,
        "answered": _answered(signup),
        "confirmed": signup.permission_given_at is not None,
        "form": codesign_form.form_for(dates),
    }


def _answered(signup: CodesignSignup) -> bool:
    # permission_given_at alone covers sign-ups confirmed before the form existed.
    return signup.form_submitted_at is not None or signup.permission_given_at is not None


Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Phone = Annotated[str, StringConstraints(strip_whitespace=True, min_length=7, max_length=40)]


class PermissionIn(BaseModel):
    """Every answer on the form, all required. StrictBool, so a missing answer, or "no" sent as
    text, is refused rather than read as a yes or a no."""
    parent_consents: StrictBool
    parent_allows_recording: StrictBool
    parent_confirms_guardian: StrictBool
    parent_name: Name
    parent_relationship: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    parent_phone: Phone
    # Blank on the page means the address the link was sent to, which the page cannot show.
    parent_email: EmailStr | None = None
    parent_session_phone: Phone
    # The box "My child wants to participate in this initiative." Unticked is an answer too.
    child_wants_to_take_part: StrictBool
    form_version: str = Field(max_length=100)


def _yes(b: bool | None) -> str:
    return "Yes" if b else "No"


def _stamp(at: datetime) -> str:
    """"October 21, 2026 at 6:36pm Eastern"."""
    local = at.astimezone(EASTERN)
    return (f"{local.strftime('%B')} {local.day}, {local.year} at "
            f"{local.strftime('%I').lstrip('0')}{local.strftime(':%M%p').lower()} Eastern")


def _copy_paragraphs(signup: CodesignSignup, dates: list[str], confirmed: bool) -> list[str]:
    """The parent's copy of the form ("We will give you a copy of this form to keep"): the text they
    were shown, every answer, theirs and the teen's, and when it was sent."""
    f = codesign_form
    teen = signup.teen_first_name
    when = _stamp(signup.form_submitted_at)
    next_step = ("Sally will send the video invites before the first session." if dates else
                 "Sally will email you to arrange the sessions.")
    outcome = (f"{teen} is confirmed for both sessions. {next_step}" if confirmed else
               f"The form says no to taking part, so {teen} will not take part and their places have "
               "been released.")
    return [
        f"This is your copy of the form, sent on {when}. {outcome}",
        *f.as_paragraphs(dates),
        f.PARENT_HEADING,
        f"Child's name: {signup.teen_first_name} {signup.teen_last_name}. Child's age: {signup.teen_age}.",
        *(f"{q} {_yes(getattr(signup, key))}" for key, q in f.PARENT_QUESTIONS.items()),
        f"{f.CHILD_WANTS} {_yes(signup.teen_consents)}",
        f"{f.PARENT_CONFIRM} {_yes(signup.parent_confirms_guardian)}",
        f"Parent or guardian name: {signup.parent_signed_name}",
        f"Signature: {signup.parent_signed_name} (typed). Date: {when}",
        f"Relationship to child: {signup.parent_relationship}",
        f"Phone and email: {signup.parent_phone}, {signup.parent_contact_email}",
        f"Best number to reach you during the session: {signup.parent_session_phone}",
        f"Form version: {signup.form_version}",
        "If you have questions, or want to change an answer, contact Sally McCarthy at "
        "sally@floatcbt.com.",
    ]


@router.post("/codesign/permission/{token}")
async def send_permission_form(token: str, data: PermissionIn, db: AsyncSession = Depends(get_db)):
    # Locked, so two sends at the same moment cannot both pass the check below.
    signup = await _by_token(db, token, lock=True)
    if _answered(signup):
        # Sent already; the first answer stands. To change it, the parent emails Sally.
        return {"success": True, "confirmed": signup.permission_given_at is not None, "already": True}
    if data.form_version != codesign_form.FORM_VERSION:
        # Only the wording the parent read may be recorded as the wording agreed to.
        raise HTTPException(status_code=409, detail="This form has changed since the page was opened. "
                                                    "Please reload the page.")
    if not data.parent_confirms_guardian:
        raise HTTPException(status_code=422, detail="Please tick the box to confirm you are the "
                                                    "child's parent or legal guardian.")
    now = _now()
    confirmed = data.parent_consents and data.child_wants_to_take_part
    signup.form_submitted_at = now
    signup.form_version = codesign_form.FORM_VERSION
    signup.parent_consents = data.parent_consents
    signup.parent_allows_recording = data.parent_allows_recording
    signup.parent_confirms_guardian = data.parent_confirms_guardian
    signup.parent_signed_name = data.parent_name
    signup.parent_relationship = data.parent_relationship
    signup.parent_phone = data.parent_phone
    signup.parent_contact_email = (data.parent_email or signup.parent_email).lower().strip()
    signup.parent_session_phone = data.parent_session_phone
    # The parent's "my child wants to participate" box (Peter, 2026-10-29). The teen agreement's
    # other answers are no longer asked, so they stay empty.
    signup.teen_consents = data.child_wants_to_take_part
    if confirmed:
        signup.permission_given_at = now
        signup.permission_given_by = data.parent_name
    await db.commit()

    dates = await _dates(db, signup)
    teen = signup.teen_first_name
    # The copy goes to the address the link was sent to, not one typed on the page: it holds the
    # teen's full name and age, and a typo must not send those to a stranger.
    await email_service.send_codesign_email(
        to_email=signup.parent_email,
        subject=f"Your copy: Float co-design permission form for {teen}",
        heading=codesign_form.TITLE,
        paragraphs=_copy_paragraphs(signup, dates, confirmed),
    )
    if confirmed:
        await email_service.send_codesign_email(
            to_email=signup.teen_email,
            subject="Permission received: Float teen design sessions",
            heading=f"You're all set, {teen}.",
            paragraphs=[
                f"Permission is recorded for you to join on {dates[0]}, and {dates[1]}.",
                "Sally will send the video invites before the first session.",
            ] if dates else [
                "Permission is recorded for you to join the sessions.",
                "Sally will email you to arrange them.",
            ],
        )
    else:
        await email_service.send_codesign_email(
            to_email=signup.teen_email,
            subject="Float teen design sessions: you won't be taking part",
            heading=f"Thanks for letting us know, {teen}.",
            paragraphs=[
                "The permission form says no to taking part, so you won't be joining the sessions, "
                "and your places have been released.",
                "If this is a mistake, email Sally at sally@floatcbt.com.",
            ],
        )
    name = _short_name(signup.teen_first_name, signup.teen_last_name)
    if confirmed:
        await _tell_the_team(db, f"Co-design, high school: {name} confirmed",
                             f"{name}'s parent gave permission. " + (
                                 f"Their dates: {dates[0]}, and {dates[1]}." if dates else
                                 "They have no dates yet."))
    else:
        await _tell_the_team(db, f"Co-design, high school: {name} won't take part",
                             f"The permission form says no, so {name} won't take part." + (
                                 f" Their dates were {dates[0]}, and {dates[1]}. Those seats are free "
                                 "again." if dates else ""))
    return {"success": True, "confirmed": confirmed, "already": False}


# ── Who signed up: Float admins, and the named viewers ───────────────────────

async def _signups_by_session(db: AsyncSession) -> dict:
    """Every session with who signed up for it, high school under "sessions" (as before college
    existed) and college under "college_sessions". Sign-ups with no dates, in the order they came,
    under "unscheduled" and "college_unscheduled". The one source for both routes below, so the admin
    dashboard and the viewers' page cannot show different things."""
    now = _now()
    taken = await _taken(db, now)
    signups = (await db.execute(
        select(CodesignSignup).order_by(CodesignSignup.created_at)
    )).scalars().all()

    def high_school(s: CodesignSignup) -> dict:
        return {
            "id": str(s.id),
            "teen_first_name": s.teen_first_name,
            "teen_last_name": s.teen_last_name,
            "teen_age": s.teen_age,
            "teen_email": s.teen_email,
            "parent_name": s.parent_name,
            "parent_email": s.parent_email,
            "permission": _status(s, now),
            "permission_given_at": s.permission_given_at.isoformat() if s.permission_given_at else None,
            "permission_given_by": s.permission_given_by,
            "form_submitted_at": s.form_submitted_at.isoformat() if s.form_submitted_at else None,
            # Recording is the parent's answer (Peter, 2026-10-29: the teen agreement is dropped).
            "recording_allowed": bool(s.parent_allows_recording),
            "parent_relationship": s.parent_relationship,
            "parent_session_phone": s.parent_session_phone,
            "parent_phone": s.parent_phone,
            "parent_contact_email": s.parent_contact_email,
            # Only a November sign-up with dates held seats.
            "hold_ends_at": (s.created_at + HOLD).isoformat() if s.session1_id else None,
            "created_at": s.created_at.isoformat(),
        }

    def college(s: CodesignSignup) -> dict:
        # No parent and no permission link: they agreed for themselves when they signed up.
        return {
            "id": str(s.id),
            "first_name": s.teen_first_name,
            "last_name": s.teen_last_name,
            "age": s.teen_age,
            "email": s.teen_email,
            "confirmed_at": s.agreed_at.isoformat(),
            "recording_agreed": s.agrees_to_recording,
            "agreement_version": s.agreement_version,
            "created_at": s.created_at.isoformat(),
        }

    async def group(audience: str, out) -> list[dict]:
        return [
            {
                **_session_out(sess, taken.get(sess.id, 0)),
                "seats": sess.seats,
                "taken": taken.get(sess.id, 0),
                "signups": [out(s) for s in signups
                            if s.audience == audience and sess.id in (s.session1_id, s.session2_id)],
            }
            for sess in await _sessions_of(db, audience)
        ]

    def unscheduled(audience: str, out) -> list[dict]:
        return [out(s) for s in signups if s.audience == audience and s.session1_id is None]

    return {
        "sessions": await group(HIGH_SCHOOL, high_school),
        "college_sessions": await group(COLLEGE, college),
        "unscheduled": unscheduled(HIGH_SCHOOL, high_school),
        "college_unscheduled": unscheduled(COLLEGE, college),
    }


@router.get("/codesign/signups")
async def list_signups(
    admin: User = Depends(get_admin_context),
    db: AsyncSession = Depends(get_db),
):
    return await _signups_by_session(db)


async def get_codesign_viewer(context: tuple = Depends(get_practitioner_context)) -> User:
    """A signed-in clinician whose login email is on CODESIGN_VIEWERS. Everyone else gets 403.

    Through get_practitioner_context, so a parent's, a teen's or an office manager's login is
    refused before the list is even looked at: being on the list is not enough without a
    clinician account. docs/plans/codesign-viewer.md
    """
    user, _ = context
    if not can_view_codesign(user.email):
        raise HTTPException(status_code=403, detail="You don't have access to this list.")
    return user


@router.get("/codesign/viewer/signups")
async def list_signups_for_viewer(
    viewer: User = Depends(get_codesign_viewer),
    db: AsyncSession = Depends(get_db),
):
    """Read-only: the same list as the admin one, for the named people who run the sessions."""
    return await _signups_by_session(db)


# ── Telling the team ─────────────────────────────────────────────────────────

_STATUS_WORDS = {
    "waiting": "waiting for permission",
    "confirmed": "confirmed",
    "declined": "declined",
    "released": "seats released",
}


def _short_name(first: str, last: str) -> str:
    """"Maya R.": the most of a student's name the team summary may carry."""
    return f"{first} {last[:1].upper()}."


def _summary_lines(heading: str, sessions: list[dict], unscheduled: list[dict], name_and_status) -> list[str]:
    everyone = {s["id"] for sess in sessions for s in sess["signups"]} | {s["id"] for s in unscheduled}
    lines = [f"{heading}: {len(everyone)} signed up so far."]
    if unscheduled:
        lines.append(f"{heading} · no dates yet: "
                     + ", ".join(name_and_status(s) for s in unscheduled) + ".")
    for sess in sessions:
        people = ", ".join(name_and_status(s) for s in sess["signups"])
        lines.append(f"{heading} · {sess['label']}: {sess['taken']} of {sess['seats']} seats taken. "
                     + (f"{people}." if people else "No sign-ups yet."))
    return lines


async def _tell_the_team(db: AsyncSession, subject: str, happened: str) -> None:
    """Email everyone on CODESIGN_NOTIFY_EMAILS what just happened and every sign-up so far.

    Both groups, each under its own label, high school first. It goes to an inbox outside the
    sign-in, so it carries only each student's first name and last initial, their dates and their
    status: no surname, age, email, phone or parent. The rest is on the list behind the sign-in.
    Sent after the sign-up or the answer is saved, and a failure is only logged, so it can never
    undo or fail either.
    """
    to = [e.strip() for e in settings.CODESIGN_NOTIFY_EMAILS.split(",") if e.strip()]
    if not to:
        return
    try:
        listing = await _signups_by_session(db)
        paragraphs = [
            happened,
            *_summary_lines("High school", listing["sessions"], listing["unscheduled"], lambda s: (
                f"{_short_name(s['teen_first_name'], s['teen_last_name'])} "
                f"({_STATUS_WORDS[s['permission']]})")),
            *_summary_lines("College", listing["college_sessions"], listing["college_unscheduled"], lambda s: (
                f"{_short_name(s['first_name'], s['last_name'])} (confirmed)")),
        ]
        for address in to:
            await email_service.send_codesign_email(
                to_email=address,
                subject=subject,
                heading=subject,
                paragraphs=paragraphs,
                cta_label="See the full list",
                cta_link=f"{settings.BASE_URL}/codesign/signups",
            )
    except Exception as e:
        logger.warning("co-design team summary failed: %s", type(e).__name__)
