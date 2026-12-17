"""Discovery rules (E3): who appears in search, how they're sorted, a mentor's page and suggestions.

Only verified mentors with active accounts and visible profiles can be found (R5). Mentors who are
full or not accepting requests still appear, labelled through `availability`.
"""

from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from typing import Any

from sqlalchemy import ColumnElement, exists, or_, select
from sqlalchemy.orm import Session

from app.common.pagination import Page, paginate
from app.errors import ApiError, not_found
from app.modules.accounts.constants import AccountStatus, Role, VerificationStatus
from app.modules.accounts.models import User
from app.modules.discovery import links, relevance, semantics
from app.modules.discovery.constants import (
    AVAILABILITY_ORDER,
    MATCH_WEIGHTS,
    SUGGESTION_LIMIT,
    SUGGESTION_REASONS_LIMIT,
    Availability,
    MentorSort,
)
from app.modules.discovery.links import StudentLinks
from app.modules.discovery.schemas import Eligibility, MentorCard, MentorDetail, MentorSuggestion
from app.modules.discovery.semantics import Similarity
from app.modules.profiles import service as profiles
from app.modules.profiles.constants import Mode, ModesOffered
from app.modules.profiles.models import CareerStep, MentorProfile, ProfileTag
from app.modules.profiles.schemas import CareerEntry
from app.modules.rules.service import Rules, get_rules
from app.modules.tags import service as tags
from app.modules.tags.constants import TagType
from app.modules.tags.models import Tag

# ---- Who can be found (R5) ---------------------------------------------------------------

_DISCOVERABLE = (
    User.role == Role.MENTOR,
    User.verification_status == VerificationStatus.VERIFIED,
    User.account_status == AccountStatus.ACTIVE,
    MentorProfile.is_hidden.is_(False),
)


def is_discoverable(user: User, profile: MentorProfile) -> bool:
    return (
        user.role == Role.MENTOR
        and user.verification_status == VerificationStatus.VERIFIED
        and user.account_status == AccountStatus.ACTIVE
        and not profile.is_hidden
    )


def _mentors(db: Session, *conditions: ColumnElement[bool]) -> list[tuple[User, MentorProfile]]:
    query = select(User, MentorProfile).join(MentorProfile, MentorProfile.user_id == User.id).where(*conditions)
    return [(user, profile) for user, profile in db.execute(query)]


def discoverable_mentors(db: Session) -> list[tuple[User, MentorProfile]]:
    return _mentors(db, *_DISCOVERABLE)


def _has_tag(tag_id: int) -> ColumnElement[bool]:
    return exists().where(ProfileTag.user_id == User.id, ProfileTag.tag_id == tag_id)


def _mentions(word: str) -> ColumnElement[bool]:
    """The word appears in the name, role, organisation, experience, career path or tag names (any case)."""
    escaped = word.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    pattern = f"%{escaped}%"

    def like(column: Any) -> ColumnElement[bool]:
        return column.ilike(pattern, escape="\\")

    in_career = exists().where(CareerStep.user_id == User.id, or_(like(CareerStep.title), like(CareerStep.organisation)))
    in_tags = (
        select(ProfileTag.user_id)
        .join(Tag, Tag.id == ProfileTag.tag_id)
        .where(ProfileTag.user_id == User.id, like(Tag.name))
        .exists()
    )
    return or_(
        like(User.name),
        like(MentorProfile.current_role),
        like(MentorProfile.organisation),
        like(MentorProfile.experience),
        in_career,
        in_tags,
    )


# ---- Facts worked out on every read -----------------------------------------------------


def availability(profile: MentorProfile, places_used: int) -> Availability:
    if not profile.accepting_requests:
        return Availability.NOT_ACCEPTING
    return Availability.FULL if places_used >= profile.capacity else Availability.OPEN


def match(student_tags: Iterable[Tag], mentor_tag_ids: frozenset[int] | set[int]) -> tuple[int, list[str]]:
    """US-10: 3 points for each shared pathway, 2 for each shared domain, 1 for each shared skill, with the reasons."""
    groups = tags.group(student_tags)
    score, reasons = 0, []
    for tag in groups.pathways:
        if tag.id in mentor_tag_ids:
            score += MATCH_WEIGHTS[TagType.PATHWAY]
            reasons.append(f"Same pathway: {tag.name}")
    for tag in groups.domains:
        if tag.id in mentor_tag_ids:
            score += MATCH_WEIGHTS[TagType.DOMAIN]
            reasons.append(f"Same domain: {tag.name}")
    shared_skills = sum(1 for tag in groups.skills if tag.id in mentor_tag_ids)
    if shared_skills:
        score += shared_skills * MATCH_WEIGHTS[TagType.SKILL]
        reasons.append(f"{shared_skills} of your skills match")
    return score, reasons


def _first_name(user: User) -> str:
    return user.name.split(" ")[0]


def check_eligibility(
    student: User, mentor: User, profile: MentorProfile, places_used: int, student_links: StudentLinks, rules: Rules
) -> Eligibility:
    """Whether this student can ask this mentor now. The checks run in the order a request would fail them."""

    def no(code: str, message: str) -> Eligibility:
        return Eligibility(allowed=False, code=code, message=message)

    name = _first_name(mentor)
    if student.verification_status != VerificationStatus.VERIFIED:
        return no("NOT_VERIFIED", "Your account is waiting for admin verification. You can send requests once it is verified.")
    if student.account_status != AccountStatus.ACTIVE:
        return no("ACCOUNT_SUSPENDED", "Your account is not active.")
    if not is_discoverable(mentor, profile):
        return no("NOT_FOUND", "This mentor isn't available.")
    if mentor.id in student_links.pending_requests:
        return no("DUPLICATE_PENDING", f"You already have a pending request with {name}.")
    if mentor.id in student_links.mentorships:
        return no("ALREADY_MENTORED", f"You already have a mentorship with {name}.")
    if mentor.id in student_links.cooldowns:
        until = student_links.cooldowns[mentor.id]
        return no("COOLDOWN", f"You can ask {name} again from {until.day} {until:%b}.")
    if mentor.id in student_links.blocked:
        return no("BLOCKED", "You can't send a request to this mentor.")
    if student_links.pending_count >= rules.pending_request_limit:
        return no(
            "PENDING_LIMIT",
            f"You already have {rules.pending_request_limit} pending requests, the most allowed. "
            "Withdraw one or wait for a reply before sending another.",
        )
    state = availability(profile, places_used)
    if state == Availability.NOT_ACCEPTING:
        return no("NOT_ACCEPTING", f"{name} isn't accepting requests right now.")
    if state == Availability.FULL:
        return no(
            "MENTOR_FULL",
            f"{name} is full right now. "
            "Try a suggested mentor, or check back later.",
        )
    return Eligibility(allowed=True)


# ---- Building cards ----------------------------------------------------------------------


@dataclass(frozen=True)
class _Facts:
    places: dict[int, int]
    tags: dict[int, list[Tag]]
    student_links: StudentLinks | None  # Only when a student is looking.


def _facts(db: Session, viewer: User, mentor_ids: Sequence[int]) -> _Facts:
    return _Facts(
        places=profiles.places_used_by(db, mentor_ids),
        tags=profiles.tags_by_user(db, mentor_ids),
        student_links=links.student_links(db, viewer.id) if viewer.role == Role.STUDENT else None,
    )


def _card_fields(user: User, profile: MentorProfile, facts: _Facts) -> dict[str, Any]:
    places = facts.places[user.id]
    return {
        "id": user.id,
        "name": user.name,
        "avatar_url": user.avatar_url,
        "graduation_year": profile.graduation_year,
        "current_role": profile.current_role,
        "organisation": profile.organisation,
        "modes_offered": profile.modes_offered,
        "availability": availability(profile, places),
        "relationship": facts.student_links.relationship(user.id) if facts.student_links else None,
        **tags.group(facts.tags[user.id]).model_dump(),
    }


def _name_key(user: User) -> tuple[str, int]:
    return user.name.lower(), user.id


# ---- Search -------------------------------------------------------------------------------


@dataclass(frozen=True)
class MentorSearch:
    q: str | None = None
    pathway: int | None = None
    domain: int | None = None
    skill: int | None = None
    mode: Mode | None = None
    sort: MentorSort = MentorSort.BEST
    page: int = 1
    page_size: int = 9


def list_mentors(db: Session, viewer: User, search: MentorSearch) -> Page[MentorCard]:
    """Discoverable mentors other than the caller, filtered, sorted and paginated.

    Verified mentors may search too, to pick another mentor to refer a student to (US-05, D-15).
    """
    if viewer.role == Role.MENTOR and viewer.verification_status != VerificationStatus.VERIFIED:
        # D-15: only a verified mentor has requests to refer, and unverified accounts stay out of the flow (D-11).
        raise ApiError(403, "NOT_VERIFIED", "Only verified mentors can look up other mentors.")
    conditions: list[ColumnElement[bool]] = [*_DISCOVERABLE, User.id != viewer.id]
    conditions += [_has_tag(tag_id) for tag_id in (search.pathway, search.domain, search.skill) if tag_id is not None]
    if search.mode is not None:
        conditions.append(MentorProfile.modes_offered.in_([ModesOffered.BOTH, ModesOffered(search.mode.value)]))
    searched = relevance.query_terms(search.q or "")
    if searched:
        # Any searched word: the cosine score below ranks those who share more, and rarer, words first.
        conditions.append(or_(*(_mentions(word) for word in searched)))

    rows = _mentors(db, *conditions)
    facts = _facts(db, viewer, [user.id for user, _ in rows])
    scores = _keyword_scores(db, search.q or "", rows, facts) if searched else {}

    if searched and search.sort == MentorSort.BEST:
        rows.sort(key=lambda row: (-scores[row[0].id], AVAILABILITY_ORDER[availability(row[1], facts.places[row[0].id])], *_name_key(row[0])))
    elif search.sort == MentorSort.FREE:

        def free_places(row: tuple[User, MentorProfile]) -> int:
            user, profile = row
            return profile.capacity - facts.places[user.id] if profile.accepting_requests else -1

        rows.sort(key=lambda row: (-free_places(row), *_name_key(row[0])))
    elif search.sort == MentorSort.RECENT:
        rows.sort(key=lambda row: (-row[1].graduation_year, *_name_key(row[0])))
    else:
        mine = profiles.tags_by_user(db, [viewer.id])[viewer.id] if viewer.role == Role.STUDENT else []

        def best(row: tuple[User, MentorProfile]) -> tuple:
            user, profile = row
            score = match(mine, {tag.id for tag in facts.tags[user.id]})[0] if mine else 0
            return AVAILABILITY_ORDER[availability(profile, facts.places[user.id])], -score, *_name_key(user)

        rows.sort(key=best)

    cards = [
        MentorCard(**_card_fields(user, profile, facts), keyword_match=relevance.as_percent(scores[user.id]) if searched else None)
        for user, profile in rows
    ]
    return paginate(cards, search.page, search.page_size)


def _keyword_scores(db: Session, query: str, rows: Sequence[tuple[User, MentorProfile]], facts: _Facts) -> dict[int, float]:
    """Each found mentor's cosine similarity to the search (relevance.py)."""
    ids = [user.id for user, _ in rows]
    career: dict[int, list[str]] = {mentor_id: [] for mentor_id in ids}
    for step in db.scalars(select(CareerStep).where(CareerStep.user_id.in_(ids))):
        career[step.user_id].append(f"{step.title} {step.organisation}")
    documents = {
        user.id: relevance.document(
            user.name,
            profile.current_role,
            profile.organisation,
            profile.experience,
            career[user.id],
            [tag.name for tag in facts.tags[user.id]],
        )
        for user, profile in rows
    }
    return relevance.cosine_scores(query, documents)


# ---- A mentor's page ----------------------------------------------------------------------


def mentor_detail(db: Session, viewer: User, mentor_id: int) -> MentorDetail:
    """A mentor's full page. Students see only discoverable mentors; admins can also open hidden and inactive ones."""
    rows = _mentors(db, User.id == mentor_id, User.role == Role.MENTOR)
    if not rows:
        raise not_found("That mentor")
    user, profile = rows[0]
    if viewer.role != Role.ADMIN and not is_discoverable(user, profile):
        raise not_found("That mentor")

    rules = get_rules(db)
    facts = _facts(db, viewer, [user.id])
    if facts.student_links is not None:
        eligibility = check_eligibility(viewer, user, profile, facts.places[user.id], facts.student_links, rules)
        ongoing_limit_reached = facts.student_links.ongoing_count >= rules.ongoing_mentorship_limit
    else:
        eligibility = Eligibility(allowed=False, code="FORBIDDEN", message="Only students send requests.")
        ongoing_limit_reached = False

    return MentorDetail(
        **_card_fields(user, profile, facts),
        experience=profile.experience,
        career=[CareerEntry.model_validate(step) for step in profile.career_steps],
        linkedin_url=profile.linkedin_url,
        github_url=profile.github_url,
        cv_url=profile.cv_url,
        rating=links.rating_summary(db, user.id, rules),
        median_reply_days=links.median_reply_days(db, user.id),
        request_eligibility=eligibility,
        ongoing_limit_reached=ongoing_limit_reached,
    )


# ---- Suggestions (US-10) ------------------------------------------------------------------


def suggestions(db: Session, student: User) -> list[MentorSuggestion]:
    """Up to 3 open mentors ranked by weighted cosine similarity, counting related terms as well as shared tags.

    Mentors the student already has a pending request, mentorship, cooldown or block with are left out.
    """
    mine = [tag for tag in profiles.tags_by_user(db, [student.id])[student.id] if tag.active]
    if not mine:
        return []
    rows = discoverable_mentors(db)
    facts = _facts(db, student, [user.id for user, _ in rows])
    assert facts.student_links is not None

    found: list[tuple[Similarity, int, list[str], User, MentorProfile]] = []
    for user, profile in rows:
        if availability(profile, facts.places[user.id]) != Availability.OPEN:
            continue
        if facts.student_links.relationship(user.id) is not None or user.id in facts.student_links.blocked:
            continue
        theirs = [tag for tag in facts.tags[user.id] if tag.active]
        similar = semantics.similarity(mine, theirs, profile.current_role)
        if not similar.rank:
            continue
        overlap, reasons = match(mine, {tag.id for tag in theirs})
        found.append((similar, overlap, reasons + [semantics.reason(pair) for pair in similar.related], user, profile))

    found.sort(key=lambda row: (-row[0].rank, -row[1], *_name_key(row[3])))
    return [
        MentorSuggestion(**_card_fields(user, profile, facts), score=overlap, reasons=reasons[:SUGGESTION_REASONS_LIMIT])
        for _, overlap, reasons, user, profile in found[:SUGGESTION_LIMIT]
    ]
