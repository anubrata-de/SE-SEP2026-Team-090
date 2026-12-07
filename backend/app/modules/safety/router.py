"""Reporting and blocking another student or mentor (E6). Admins review reports in admin_router.py."""

from fastapi import APIRouter, Response, status

from app.deps import DbDep
from app.middlewares.auth import StudentOrMentor
from app.modules.safety import service as safety
from app.modules.safety.schemas import CreateReportIn, ReportOut

router = APIRouter(tags=["safety"])


@router.post("/reports", status_code=status.HTTP_201_CREATED)
def create_report(body: CreateReportIn, user: StudentOrMentor, db: DbDep) -> ReportOut:
    """Reports another student or mentor to the admins, in your own words. Messages are never attached (D-12).
    `mentorship_id`, if given, must be your mentorship with that person."""
    return safety.create_report(db, user, body)


@router.post("/blocks/{user_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def block_user(user_id: int, user: StudentOrMentor, db: DbDep) -> Response:
    """Blocks another student or mentor. Whoever blocked, neither can message the other or book a session, and the
    student can't send the mentor a request or see them suggested. Only you see it, as `blocked_by_me`."""
    safety.block(db, user, user_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("/blocks/{user_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def unblock_user(user_id: int, user: StudentOrMentor, db: DbDep) -> Response:
    """Removes your own block, if there is one."""
    safety.unblock(db, user, user_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
