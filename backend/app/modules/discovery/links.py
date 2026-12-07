"""What already links students and mentors, as discovery and requests need it.

- requests: pending requests, cooldowns after a decline or expiry, reply times
- mentorships: open mentorships and the ongoing count
- feedback: students' ratings of a mentor's sessions
- blocks: who has blocked whom. Mentorships and sessions ask here too.

Callers use these functions through the module (`links.student_links(...)`), so tests can stand in for them.
"""

from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from sqlalchemy import and_, exists, func, or_, select
from sqlalchemy.orm import Session

from app.common.clock import utcnow
from app.common.numbers import median_days, one_decimal
from app.modules.discovery.schemas import CooldownLink, MentorshipLink, PendingRequestLink, RatingSummary
from app.modules.mentorships.constants import LINKED_STATUSES, OPEN_STATUSES
from app.modules.mentorships.models import Mentorship
from app.modules.profiles.constants import Mode
from app.modules.requests.constants import COOLDOWN_STATUSES, REPLIED_STATUSES, RequestStatus
from app.modules.requests.models import MentoringRequest
from app.modules.rules.service import Rules, get_rules
from app.modules.safety.models import Block
from app.modules.sessions.models import Feedback, MentoringSession


@dataclass(frozen=True)
class StudentLinks:
    """One student's links to mentors (R1, R2, R4, D-03, safety)."""

    # Mentor id → the student's PENDING request to them.
    pending_requests: Mapping[int, int] = field(default_factory=dict)
    # Mentor id → their ACTIVE, PAUSED or SUSPENDED mentorship (R2).
    mentorships: Mapping[int, int] = field(default_factory=dict)
    # Mentor id → when the latest running cooldown ends, after a decline or expiry (D-03).
    cooldowns: Mapping[int, datetime] = field(default_factory=dict)
    # Mentors that either of them has blocked.
    blocked: frozenset[int] = frozenset()
    # R1: the student's PENDING requests to anyone.
    pending_count: int = 0
    # R4: the student's ACTIVE and PAUSED ongoing mentorships (one-off calls don't count).
    ongoing_count: int = 0

    def relationship(self, mentor_id: int) -> PendingRequestLink | MentorshipLink | CooldownLink | None:
        if mentor_id in self.pending_requests:
            return PendingRequestLink(request_id=self.pending_requests[mentor_id])
        if mentor_id in self.mentorships:
            return MentorshipLink(mentorship_id=self.mentorships[mentor_id])
        if mentor_id in self.cooldowns:
            return CooldownLink(until=self.cooldowns[mentor_id])
        return None


def student_links(db: Session, student_id: int) -> StudentLinks:
    rules = get_rules(db)
    pending = {
        mentor_id: request_id
        for mentor_id, request_id in db.execute(
            select(MentoringRequest.mentor_id, MentoringRequest.id).where(
                MentoringRequest.student_id == student_id, MentoringRequest.status == RequestStatus.PENDING
            )
        )
    }
    mentorships = {
        mentor_id: mentorship_id
        for mentor_id, mentorship_id in db.execute(
            select(Mentorship.mentor_id, Mentorship.id).where(
                Mentorship.student_id == student_id, Mentorship.status.in_(LINKED_STATUSES)
            )
        )
    }
    ongoing = db.scalar(
        select(func.count())
        .select_from(Mentorship)
        .where(Mentorship.student_id == student_id, Mentorship.mode == Mode.ONGOING, Mentorship.status.in_(OPEN_STATUSES))
    )
    window = timedelta(days=rules.rerequest_cooldown_days)
    cooldowns: dict[int, datetime] = {}
    recent = select(MentoringRequest.mentor_id, MentoringRequest.decided_at).where(
        MentoringRequest.student_id == student_id,
        MentoringRequest.status.in_(COOLDOWN_STATUSES),
        MentoringRequest.decided_at > utcnow() - window,
    )
    for mentor_id, decided_at in db.execute(recent):
        cooldowns[mentor_id] = max(cooldowns.get(mentor_id, decided_at + window), decided_at + window)
    return StudentLinks(
        pending_requests=pending,
        mentorships=mentorships,
        cooldowns=cooldowns,
        blocked=blocked_by(db, student_id) | _blockers_of(db, student_id),
        pending_count=len(pending),  # At most one PENDING request per mentor (R2).
        ongoing_count=ongoing or 0,
    )


def rating_summary(db: Session, mentor_id: int, rules: Rules) -> RatingSummary:
    """Students' ratings of this mentor's sessions (R8)."""
    count, total = db.execute(
        select(func.count(), func.coalesce(func.sum(Feedback.rating), 0))
        .select_from(Feedback)
        .join(MentoringSession, MentoringSession.id == Feedback.session_id)
        .join(Mentorship, Mentorship.id == MentoringSession.mentorship_id)
        .where(Mentorship.mentor_id == mentor_id, Feedback.given_by_id == Mentorship.student_id)
    ).one()
    return summarise_ratings(count, total, rules)


def summarise_ratings(count: int, total: int, rules: Rules) -> RatingSummary:
    """`count` ratings adding up to `total`. The average stays hidden below rating_min_count (D-07)."""
    average = one_decimal(total / count) if count and count >= rules.rating_min_count else None
    return RatingSummary(count=count, average=average, min_count=rules.rating_min_count)


def blocked_by(db: Session, user_id: int) -> frozenset[int]:
    """Everyone this user has blocked. Only they see it (`blocked_by_me`)."""
    return frozenset(db.scalars(select(Block.blocked_id).where(Block.blocker_id == user_id)))


def _blockers_of(db: Session, user_id: int) -> frozenset[int]:
    return frozenset(db.scalars(select(Block.blocker_id).where(Block.blocked_id == user_id)))


def is_blocked_pair(db: Session, a: int, b: int) -> bool:
    """Whether either of the two has blocked the other: a block works both ways."""
    either_way = or_(
        and_(Block.blocker_id == a, Block.blocked_id == b),
        and_(Block.blocker_id == b, Block.blocked_id == a),
    )
    return bool(db.scalar(select(exists().where(either_way))))


def median_reply_days(db: Session, mentor_id: int) -> float | None:
    """Median days from a request to the mentor accepting or declining it, to one decimal place."""
    replies = db.execute(
        select(MentoringRequest.created_at, MentoringRequest.decided_at).where(
            MentoringRequest.mentor_id == mentor_id,
            MentoringRequest.status.in_(REPLIED_STATUSES),
            MentoringRequest.decided_at.is_not(None),
        )
    )
    return median_days([decided_at - created_at for created_at, decided_at in replies])
