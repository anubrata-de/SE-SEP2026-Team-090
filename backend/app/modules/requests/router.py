"""Mentoring requests (E4). Due expiries and reminders run before each call (D-02)."""

from fastapi import APIRouter, status

from app.deps import DbDep, DueJobs, SettingsDep
from app.middlewares.auth import AnyRole, MentorUser, StudentOrMentor, StudentUser
from app.modules.requests import coach, referrals
from app.modules.requests import service as requests
from app.modules.requests.constants import RequestStatus
from app.modules.requests.schemas import CoachIn, CoachOut, CreateRequestIn, DeclineRequestIn, MentoringRequestOut, ReferralsOut

router = APIRouter(prefix="/requests", tags=["requests"], dependencies=[DueJobs])


@router.post("", status_code=status.HTTP_201_CREATED)
def create_request(body: CreateRequestIn, student: StudentUser, db: DbDep) -> MentoringRequestOut:
    """A verified student asks a discoverable mentor for help. The question is question_min_chars to
    question_max_chars long (D-06), and the mode must be one the mentor offers. Refused with the code
    `request_eligibility` gives on the mentor's page, or ONGOING_LIMIT for an ongoing request (R4).
    Expires after request_expiry_days. Notifies the mentor."""
    return requests.create(db, student, body)


@router.post("/coach")
def coach_request(body: CoachIn, student: StudentUser, db: DbDep, settings: SettingsDep) -> CoachOut:
    """Tips on a draft request before it's sent: whether the question is clear and specific, whether "what
    I've tried" says enough, and how close the question is to the mentor's experience, naming up to two open
    mentors who are closer when it isn't. Saves nothing and never blocks sending. 404 for a mentor the student
    can't see."""
    return coach.coach(db, body, settings.embedding_model_dir)


@router.get("")
def list_requests(user: StudentOrMentor, db: DbDep, status: RequestStatus | None = None) -> list[MentoringRequestOut]:
    """Requests you sent (student) or received (mentor), newest first."""
    return requests.list_for(db, user, status)


@router.get("/{request_id}")
def read_request(request_id: int, viewer: AnyRole, db: DbDep) -> MentoringRequestOut:
    """Its student, its mentor, or an admin. 404 for anyone else."""
    return requests.read(db, viewer, request_id)


@router.get("/{request_id}/referrals")
def suggest_referrals(request_id: int, mentor: MentorUser, db: DbDep, settings: SettingsDep) -> ReferralsOut:
    """Who to refer this student to, while the request is PENDING. `suggestions` has up to 3 mentors, the closest
    to the student's question first, each with its reasons. `others` has everyone else on the request's pathway.
    Both hold only mentors the student could ask now, for the kind of help they asked for. Saves nothing."""
    return referrals.suggest(db, mentor, request_id, settings.embedding_model_dir)


@router.post("/{request_id}/accept")
def accept_request(request_id: int, mentor: MentorUser, db: DbDep) -> MentoringRequestOut:
    """PENDING → ACCEPTED, starting an ACTIVE mentorship. Refused at capacity (MENTOR_FULL, R3), when the
    student is at the ongoing limit for an ongoing request (ONGOING_LIMIT, R4), or when the pair already
    has a mentorship (ALREADY_MENTORED, R2). Notifies the student."""
    return requests.accept(db, mentor, request_id)


@router.post("/{request_id}/decline")
def decline_request(request_id: int, body: DeclineRequestIn, mentor: MentorUser, db: DbDep) -> MentoringRequestOut:
    """PENDING → DECLINED with a reason, an optional note (cut to 300) and an optional referral to another
    discoverable mentor (US-05). Starts the re-request cooldown (D-03). Notifies the student."""
    return requests.decline(db, mentor, request_id, body)


@router.post("/{request_id}/withdraw")
def withdraw_request(request_id: int, student: StudentUser, db: DbDep) -> MentoringRequestOut:
    """PENDING → WITHDRAWN, by the student who sent it. No cooldown."""
    return requests.withdraw(db, student, request_id)
