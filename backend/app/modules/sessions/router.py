"""Sessions and feedback (E5, D-13). Only a mentorship's two participants can use these routes: never an admin (R9)."""

from fastapi import APIRouter, status

from app.deps import DbDep
from app.middlewares.auth import MentorUser, StudentOrMentor
from app.modules.discovery.schemas import RatingSummary
from app.modules.sessions import service as sessions
from app.modules.sessions.schemas import GiveFeedbackIn, MarkMissedIn, ProposeSessionIn, SessionOut, UpdateSessionIn

router = APIRouter(tags=["sessions"])


@router.get("/mentorships/{mentorship_id}/sessions")
def list_sessions(mentorship_id: int, user: StudentOrMentor, db: DbDep) -> list[SessionOut]:
    """The mentorship's sessions, latest scheduled time first, each with your own feedback."""
    return sessions.list_for(db, user, mentorship_id)


@router.post("/mentorships/{mentorship_id}/sessions", status_code=status.HTTP_201_CREATED)
def propose_session(mentorship_id: int, body: ProposeSessionIn, user: StudentOrMentor, db: DbDep) -> SessionOut:
    """Proposes a future time, which must carry a UTC offset. It's booked only once the other participant confirms.

    409 NOT_ACTIVE unless the mentorship and both accounts are ACTIVE, or BLOCKED if either blocked the other. For
    a one-off mentorship: ONE_OFF_USED once a session has ever been confirmed, PROPOSAL_PENDING while one waits for a
    reply. Notifies the other participant."""
    return sessions.propose(db, user, mentorship_id, body)


@router.patch("/sessions/{session_id}")
def update_session(session_id: int, body: UpdateSessionIn, user: StudentOrMentor, db: DbDep) -> SessionOut:
    """Changes the agenda, meeting link (empty removes it) or shared notes (cut to 4000), by either participant,
    while the mentorship is ACTIVE or PAUSED (409 THREAD_CLOSED otherwise). Fields left out are kept."""
    return sessions.update(db, user, session_id, body)


@router.post("/sessions/{session_id}/confirm")
def confirm_session(session_id: int, user: StudentOrMentor, db: DbDep) -> SessionOut:
    """PROPOSED → SCHEDULED, by the participant who didn't propose it, which makes it an agreed session (R15). The
    checks for proposing run again, and 409 TOO_LATE if the proposed time has passed. Notifies both."""
    return sessions.confirm(db, user, session_id)


@router.post("/sessions/{session_id}/decline")
def decline_session(session_id: int, user: StudentOrMentor, db: DbDep) -> SessionOut:
    """PROPOSED → DECLINED, by the participant who didn't propose it. Notifies the proposer."""
    return sessions.decline(db, user, session_id)


@router.post("/sessions/{session_id}/cancel")
def cancel_session(session_id: int, user: StudentOrMentor, db: DbDep) -> SessionOut:
    """A proposal is withdrawn by its proposer only. A booked session can be cancelled by either participant before
    it starts (409 TOO_LATE after). Notifies the other participant."""
    return sessions.cancel(db, user, session_id)


@router.post("/sessions/{session_id}/complete")
def complete_session(session_id: int, user: StudentOrMentor, db: DbDep) -> SessionOut:
    """SCHEDULED → COMPLETED, by the mentor only (403 for the student), once its time has passed (409 TOO_EARLY
    before). Opens feedback for both for feedback_window_days (D-07), and completes a one-off mentorship. So a
    student can rate a session only after their mentor has said it happened."""
    return sessions.complete(db, user, session_id)


@router.post("/sessions/{session_id}/missed")
def mark_session_missed(session_id: int, body: MarkMissedIn, user: StudentOrMentor, db: DbDep) -> SessionOut:
    """SCHEDULED → MISSED, by the mentor only (403 for the student), once its time has passed (409 TOO_EARLY before).
    `missed_by` says who missed it: `STUDENT`, `MENTOR` or `BOTH`. Only the student's misses count against them in
    insights."""
    return sessions.mark_missed(db, user, session_id, body)


@router.post("/sessions/{session_id}/feedback", status_code=status.HTTP_201_CREATED)
def give_feedback(session_id: int, body: GiveFeedbackIn, user: StudentOrMentor, db: DbDep) -> SessionOut:
    """Rates a COMPLETED session from 1 to 5, with an optional comment (cut to 500). Once per participant (409
    FEEDBACK_EXISTS), within the window (FEEDBACK_CLOSED). It can't be edited (R8)."""
    return sessions.give_feedback(db, user, session_id, body)


@router.get("/me/feedback-summary")
def read_feedback_summary(mentor: MentorUser, db: DbDep) -> RatingSummary:
    """Students' ratings of your sessions. `average` stays null until there are rating_min_count of them (D-07)."""
    return sessions.feedback_summary(db, mentor)
