"""What an admin can do to a mentorship (E6). Every response is its status and agreed-session count only (R9, D-12)."""

from fastapi import APIRouter

from app.deps import DbDep
from app.middlewares.auth import AdminUser
from app.modules.mentorships import service as mentorships
from app.modules.mentorships.schemas import AdminMentorshipOut, EndMentorshipIn

router = APIRouter(prefix="/mentorships")


@router.post("/{mentorship_id}/suspend")
def suspend_mentorship(mentorship_id: int, admin: AdminUser, db: DbDep) -> AdminMentorshipOut:
    """ACTIVE or PAUSED → SUSPENDED. Needs an open report on this mentorship or between its two people, or a
    suspended participant. The thread and bookings close, and proposals are kept. Notifies both."""
    return mentorships.suspend_as_admin(db, admin, mentorship_id)


@router.post("/{mentorship_id}/reinstate")
def reinstate_mentorship(mentorship_id: int, admin: AdminUser, db: DbDep) -> AdminMentorshipOut:
    """SUSPENDED → ACTIVE. 409 MENTOR_FULL if the mentor has no free place (R3), or ONGOING_LIMIT if the student
    already has the most ongoing mentorships allowed (R4). Notifies both."""
    return mentorships.reinstate_as_admin(db, admin, mentorship_id)


@router.post("/{mentorship_id}/end")
def end_mentorship(mentorship_id: int, body: EndMentorshipIn, admin: AdminUser, db: DbDep) -> AdminMentorshipOut:
    """SUSPENDED → ENDED, with a reason both participants see. Notifies both."""
    return mentorships.end_as_admin(db, admin, mentorship_id, body.reason)
