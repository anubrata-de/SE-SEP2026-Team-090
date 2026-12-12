"""Mentorships and their message threads (E5). Their sessions are in app/modules/sessions/router.py."""

from fastapi import APIRouter, status

from app.deps import DbDep
from app.middlewares.auth import AnyRole, StudentOrMentor
from app.modules.accounts.constants import Role
from app.modules.mentorships import service as mentorships
from app.modules.mentorships.constants import MentorshipStatus
from app.modules.mentorships.schemas import AdminMentorshipOut, EndMentorshipIn, MentorshipOut, MessageOut, PostMessageIn

router = APIRouter(prefix="/mentorships", tags=["mentorships"])


@router.get("")
def list_mentorships(user: StudentOrMentor, db: DbDep, status: MentorshipStatus | None = None) -> list[MentorshipOut]:
    """Your mentorships: active, paused, suspended, completed, ended, then latest activity first."""
    return mentorships.list_for(db, user, status)


@router.get("/{mentorship_id}")
def read_mentorship(mentorship_id: int, viewer: AnyRole, db: DbDep) -> MentorshipOut | AdminMentorshipOut:
    """Its student or mentor gets the whole mentorship. An admin gets only its status and its number of agreed
    sessions, never messages, agendas, links or notes (R9, D-12). 404 for anyone else."""
    if viewer.role == Role.ADMIN:
        return mentorships.read_as_admin(db, mentorship_id)
    return mentorships.read(db, viewer, mentorship_id)


@router.post("/{mentorship_id}/pause")
def pause_mentorship(mentorship_id: int, user: StudentOrMentor, db: DbDep) -> MentorshipOut:
    """ACTIVE → PAUSED, by either participant. It still uses the mentor's place (R3). Notifies the other one."""
    return mentorships.pause(db, user, mentorship_id)


@router.post("/{mentorship_id}/resume")
def resume_mentorship(mentorship_id: int, user: StudentOrMentor, db: DbDep) -> MentorshipOut:
    """PAUSED → ACTIVE, by either participant. Only an admin can reinstate a SUSPENDED one. Notifies the other one."""
    return mentorships.resume(db, user, mentorship_id)


@router.post("/{mentorship_id}/complete")
def complete_mentorship(mentorship_id: int, user: StudentOrMentor, db: DbDep) -> MentorshipOut:
    """ACTIVE or PAUSED → COMPLETED, by either participant. Closes the thread. Notifies the other one."""
    return mentorships.complete(db, user, mentorship_id)


@router.post("/{mentorship_id}/end")
def end_mentorship(mentorship_id: int, body: EndMentorshipIn, user: StudentOrMentor, db: DbDep) -> MentorshipOut:
    """ACTIVE or PAUSED → ENDED with a reason, by either participant. Closes the thread. Notifies the other one."""
    return mentorships.end(db, user, mentorship_id, body.reason)


@router.get("/{mentorship_id}/messages")
def list_messages(mentorship_id: int, user: StudentOrMentor, db: DbDep) -> list[MessageOut]:
    """The thread, oldest first. Its two participants only: never an admin (R9)."""
    return mentorships.list_messages(db, user, mentorship_id)


@router.post("/{mentorship_id}/messages", status_code=status.HTTP_201_CREATED)
def post_message(mentorship_id: int, body: PostMessageIn, user: StudentOrMentor, db: DbDep) -> MessageOut:
    """Adds to the thread while the mentorship is ACTIVE or PAUSED (409 THREAD_CLOSED otherwise), unless either
    participant has blocked the other (BLOCKED). Notifies the other one with a short preview."""
    return mentorships.post_message(db, user, mentorship_id, body.body)
