"""Profile rules (E2): reading and saving profiles, their tags, a mentor's career path and availability.

A saved change to a student or mentor profile counts as a profile edit, which lets a rejected
account resubmit for verification (D-11). Saving the same values again doesn't, and nor does
changing availability. An admin hiding a profile isn't one either.
"""

import math
from collections.abc import Iterable, Sequence

from sqlalchemy import delete, exists, func, select
from sqlalchemy.orm import Session

from app.common.clock import utcnow
from app.common.locks import get_for_update
from app.errors import ApiError, forbidden, not_found
from app.modules.accounts import verification
from app.modules.accounts.constants import AUTO_VERIFY_REASON, Role, UserAuditAction, VerificationStatus
from app.modules.accounts.models import User
from app.modules.audit import service as audit
from app.modules.audit.constants import AuditEntity
from app.modules.mentorships.constants import OPEN_STATUSES
from app.modules.mentorships.models import Mentorship
from app.modules.profiles.constants import (
    FILLED_IN_TAG_TYPES,
    MIN_CAPACITY,
    PROFILE_LINK_FIELDS,
    STUDY_ROLE_PATTERN,
    CareerKind,
)
from app.modules.profiles.models import CareerStep, MentorProfile, ProfileTag, StudentProfile
from app.modules.profiles.schemas import (
    AvailabilityIn,
    CareerEntry,
    MentorProfileIn,
    MentorProfileOut,
    StudentProfileIn,
    StudentProfileOut,
    StudentView,
)
from app.modules.requests.models import MentoringRequest
from app.modules.rules.service import get_rules
from app.modules.tags import service as tags
from app.modules.tags.models import Tag

# ---- Tags on a profile -------------------------------------------------------------------


def tags_by_user(db: Session, user_ids: Iterable[int]) -> dict[int, list[Tag]]:
    """Each user's profile tags, in one query."""
    ids = list(user_ids)
    found: dict[int, list[Tag]] = {user_id: [] for user_id in ids}
    if ids:
        query = select(ProfileTag.user_id, Tag).join(Tag, Tag.id == ProfileTag.tag_id).where(ProfileTag.user_id.in_(ids))
        for user_id, tag in db.execute(query):
            found[user_id].append(tag)
    return found


def filled_in(db: Session, user_ids: Iterable[int]) -> set[int]:
    """The users among `user_ids` whose profile has at least one pathway and one domain."""
    return {
        user_id
        for user_id, chosen in tags_by_user(db, user_ids).items()
        if _is_filled_in(chosen)
    }


def _tags_of(db: Session, user_id: int) -> list[Tag]:
    return tags_by_user(db, [user_id])[user_id]


def _is_filled_in(chosen: Iterable[Tag]) -> bool:
    return FILLED_IN_TAG_TYPES <= {tag.type for tag in chosen}


def _replace_tags(db: Session, user_id: int, chosen: Sequence[Tag]) -> None:
    db.execute(delete(ProfileTag).where(ProfileTag.user_id == user_id))
    db.add_all(ProfileTag(user_id=user_id, tag_id=tag.id) for tag in chosen)


def _ids(items: Iterable[Tag]) -> frozenset[int]:
    return frozenset(tag.id for tag in items)


def _mark_edited(user: User) -> None:
    user.profile_edited_at = utcnow()


def _links(profile: MentorProfile | StudentProfile) -> dict[str, str | None]:
    return {name: getattr(profile, name) for name in PROFILE_LINK_FIELDS}


def _save_links(profile: MentorProfile | StudentProfile, body: StudentProfileIn | MentorProfileIn) -> None:
    """Links the request names are saved (an empty one clears it); links it leaves out are kept."""
    for name in set(PROFILE_LINK_FIELDS) & body.model_fields_set:
        setattr(profile, name, getattr(body, name))


# ---- Career path -------------------------------------------------------------------------


def sort_career(entries: Iterable[CareerEntry]) -> list[CareerEntry]:
    """Newest first: current entries, then by end year, then by start year (frontend/src/lib/career.ts)."""
    return sorted(
        entries, key=lambda entry: (-(entry.end_year if entry.end_year is not None else math.inf), -entry.start_year)
    )


def starting_career(current_role: str, organisation: str, graduation_year: int) -> list[CareerStep]:
    """A new mentor's path: what they do now, since they graduated."""
    kind = CareerKind.STUDY if STUDY_ROLE_PATTERN.search(current_role) else CareerKind.WORK
    return [
        CareerStep(
            kind=kind, title=current_role, organisation=organisation, start_year=graduation_year, end_year=None, summary=""
        )
    ]


def _career(profile: MentorProfile | StudentProfile) -> list[CareerEntry]:
    return [CareerEntry.model_validate(step) for step in profile.career_steps]


# ---- Students ----------------------------------------------------------------------------


def _student_profile(user: User) -> StudentProfile:
    if user.student_profile is None:
        raise not_found("Your profile")
    return user.student_profile


def _student_out(db: Session, profile: StudentProfile) -> StudentProfileOut:
    return StudentProfileOut(
        user_id=profile.user_id,
        level=profile.level,
        expected_graduation=profile.expected_graduation,
        summary=profile.summary,
        career=_career(profile),
        **_links(profile),
        **tags.group(_tags_of(db, profile.user_id)).model_dump(),
    )


def student_profile(db: Session, user: User) -> StudentProfileOut:
    return _student_out(db, _student_profile(user))


def update_student_profile(db: Session, user: User, body: StudentProfileIn) -> StudentProfileOut:
    profile = get_for_update(db, StudentProfile, _student_profile(user).user_id)
    assert profile is not None
    chosen = tags.resolve_for_profile(db, body.tag_ids)
    previous_tags = _tags_of(db, user.id)
    current_tags = _ids(previous_tags)
    current_career = _career(profile)
    before = (profile.level, profile.expected_graduation, profile.summary, current_career, _links(profile), current_tags)

    profile.level = body.level
    profile.expected_graduation = body.expected_graduation
    profile.summary = body.summary
    career = current_career if body.career is None else sort_career(body.career)
    if career != current_career:
        profile.career_steps = [CareerStep(**entry.model_dump()) for entry in career]
    _save_links(profile, body)
    if _ids(chosen) != current_tags:
        _replace_tags(db, user.id, chosen)

    if (profile.level, profile.expected_graduation, profile.summary, career, _links(profile), _ids(chosen)) != before:
        _mark_edited(user)
    if not _is_filled_in(previous_tags) and _is_filled_in(chosen):
        _verify_new_student(db, user)
    db.commit()
    db.refresh(profile, ["career_steps"])
    return _student_out(db, profile)


def _verify_new_student(db: Session, user: User) -> None:
    """D-17: while the switch is on, a student whose profile is filled in for the first time is verified
    without waiting for an admin. Their IITM Google Workspace sign-in already shows they're a student.

    Students already in the queue when it was switched on, and anyone an admin has rejected, still wait
    for an admin. Mentors always do (D-10, D-11).
    """
    if not get_rules(db).auto_verify_students:
        return
    locked = get_for_update(db, User, user.id)
    assert locked is not None
    if locked.verification_status == VerificationStatus.PENDING and locked.rejected_at is None:
        verification.mark_verified(db, locked, actor_id=None, reason=AUTO_VERIFY_REASON)


def student_view(db: Session, viewer: User, student_id: int) -> StudentView:
    """A student as a mentor or admin sees them. A mentor sees only students linked to them."""
    student = db.get(User, student_id)
    if student is None or student.role != Role.STUDENT or student.student_profile is None:
        raise not_found("That student")
    if viewer.role == Role.MENTOR and not _mentor_is_linked(db, viewer.id, student.id):
        raise forbidden("You can only see students who requested you.")
    profile = student.student_profile
    return StudentView(
        id=student.id,
        name=student.name,
        level=profile.level,
        expected_graduation=profile.expected_graduation,
        summary=profile.summary,
        career=_career(profile),
        **_links(profile),
        **tags.group(_tags_of(db, student.id)).model_dump(),
    )


def _mentor_is_linked(db: Session, mentor_id: int, student_id: int) -> bool:
    """True when the student sent this mentor a request, or they share a mentorship."""
    requested = exists().where(MentoringRequest.student_id == student_id, MentoringRequest.mentor_id == mentor_id)
    mentored = exists().where(Mentorship.student_id == student_id, Mentorship.mentor_id == mentor_id)
    return bool(db.scalar(select(requested | mentored)))


# ---- Mentors -----------------------------------------------------------------------------


def places_used_by(db: Session, mentor_ids: Iterable[int]) -> dict[int, int]:
    """R3: each mentor's ACTIVE and PAUSED mentorships, in one query."""
    used = {mentor_id: 0 for mentor_id in mentor_ids}
    if used:
        query = (
            select(Mentorship.mentor_id, func.count())
            .where(Mentorship.mentor_id.in_(used), Mentorship.status.in_(OPEN_STATUSES))
            .group_by(Mentorship.mentor_id)
        )
        for mentor_id, count in db.execute(query):
            used[mentor_id] = count
    return used


def places_used(db: Session, mentor_id: int) -> int:
    return places_used_by(db, [mentor_id])[mentor_id]


def _mentor_profile(user: User) -> MentorProfile:
    if user.mentor_profile is None:
        raise not_found("Your profile")
    return user.mentor_profile


def _mentor_out(db: Session, profile: MentorProfile) -> MentorProfileOut:
    return MentorProfileOut(
        user_id=profile.user_id,
        graduation_year=profile.graduation_year,
        current_role=profile.current_role,
        organisation=profile.organisation,
        experience=profile.experience,
        career=_career(profile),
        modes_offered=profile.modes_offered,
        capacity=profile.capacity,
        accepting_requests=profile.accepting_requests,
        places_used=places_used(db, profile.user_id),
        **_links(profile),
        **tags.group(_tags_of(db, profile.user_id)).model_dump(),
    )


def mentor_profile(db: Session, user: User) -> MentorProfileOut:
    return _mentor_out(db, _mentor_profile(user))


def _mentor_snapshot(profile: MentorProfile, career: list[CareerEntry], tag_ids: frozenset[int]) -> tuple:
    return (
        profile.graduation_year,
        profile.current_role,
        profile.organisation,
        profile.experience,
        profile.modes_offered,
        tuple(entry.model_dump_json() for entry in career),
        tuple(_links(profile).values()),
        tag_ids,
    )


def update_mentor_profile(db: Session, user: User, body: MentorProfileIn) -> MentorProfileOut:
    profile = get_for_update(db, MentorProfile, _mentor_profile(user).user_id)
    assert profile is not None
    chosen = tags.resolve_for_profile(db, body.tag_ids)
    current_tags = _ids(_tags_of(db, user.id))
    current_career = _career(profile)
    before = _mentor_snapshot(profile, current_career, current_tags)

    profile.graduation_year = body.graduation_year
    profile.current_role = body.current_role
    profile.organisation = body.organisation
    profile.experience = body.experience
    profile.modes_offered = body.modes_offered
    career = current_career if body.career is None else sort_career(body.career)
    if career != current_career:
        profile.career_steps = [CareerStep(**entry.model_dump()) for entry in career]
    _save_links(profile, body)
    if _ids(chosen) != current_tags:
        _replace_tags(db, user.id, chosen)

    if _mentor_snapshot(profile, career, _ids(chosen)) != before:
        _mark_edited(user)
    db.commit()
    db.refresh(profile, ["career_steps"])
    return _mentor_out(db, profile)


def update_availability(db: Session, user: User, body: AvailabilityIn) -> MentorProfileOut:
    """Capacity from 1 to the max_capacity setting, and whether new requests are welcome. Not a profile edit.

    Capacity can't go below the places in use (R3). The profile lock is the one accepting a request takes,
    so a capacity change and an accept can't race.
    """
    profile = get_for_update(db, MentorProfile, _mentor_profile(user).user_id)
    assert profile is not None
    if body.capacity is not None:
        max_capacity = get_rules(db).max_capacity
        if not MIN_CAPACITY <= body.capacity <= max_capacity:
            message = f"Choose a capacity from {MIN_CAPACITY} to {max_capacity}."
            raise ApiError(400, "VALIDATION", message, {"capacity": message})
        in_use = places_used(db, profile.user_id)
        if body.capacity < in_use:
            message = f"You have {in_use} mentorships in progress, so your capacity can't go below {in_use}."
            raise ApiError(400, "VALIDATION", message, {"capacity": message})
        profile.capacity = body.capacity
    if body.accepting_requests is not None:
        profile.accepting_requests = body.accepting_requests
    db.commit()
    return _mentor_out(db, profile)


# ---- Hiding a mentor (R5) --------------------------------------------------------------------


def set_hidden(db: Session, admin: User, user_id: int, hidden: bool) -> None:
    """An admin takes a mentor out of search and suggestions, or puts them back.

    Their account, verification, requests and mentorships don't change. Asking for what's already so changes nothing.
    """
    user = db.get(User, user_id)
    if user is None:
        raise not_found("That user")
    if user.role != Role.MENTOR:
        message = "Only mentor profiles appear in search."
        raise ApiError(400, "VALIDATION", message, {"user_id": message})
    profile = get_for_update(db, MentorProfile, user.id)
    assert profile is not None
    if profile.is_hidden == hidden:
        return
    profile.is_hidden = hidden
    audit.record(
        db,
        actor_id=admin.id,
        entity=AuditEntity.USER,
        entity_id=user.id,
        action=UserAuditAction.HIDE if hidden else UserAuditAction.UNHIDE,
    )
    db.commit()
