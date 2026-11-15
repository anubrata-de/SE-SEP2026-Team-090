"""What already links students and mentors, as discovery needs it: requests, mentorships, blocks and ratings.

The modules that own these facts arrive in later phases. Until then none of them exist, so every
function here gives the empty answer, which is the right answer for a database without them:

- requests (phase 3): pending requests, cooldowns after a decline or expiry, reply times
- mentorships, sessions and feedback (phase 4): open mentorships, the ongoing count, ratings
- blocks (phase 5)

Each phase replaces the matching function body with a query on its tables. Callers use these
functions through the module (`links.student_links(...)`), so tests can stand in for them.
"""

from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import datetime

from sqlalchemy.orm import Session

from app.modules.discovery.schemas import CooldownLink, MentorshipLink, PendingRequestLink, RatingSummary
from app.modules.rules.service import Rules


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
    """Requests (phase 3), mentorships (phase 4) and blocks (phase 5) don't exist yet, so there are no links."""
    return StudentLinks()


def rating_summary(db: Session, mentor_id: int, rules: Rules) -> RatingSummary:
    """Students' ratings of this mentor's sessions (R8). The average stays hidden below rating_min_count (D-07).

    Feedback arrives in phase 4, so there are no ratings yet.
    """
    return RatingSummary(count=0, average=None, min_count=rules.rating_min_count)


def median_reply_days(db: Session, mentor_id: int) -> float | None:
    """Median days from a request to the mentor accepting or declining it. Requests arrive in phase 3."""
    return None
