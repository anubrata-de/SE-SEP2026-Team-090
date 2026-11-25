"""Students as mentors and admins see them (limited fields, never contact details)."""

from fastapi import APIRouter

from app.deps import DbDep
from app.middlewares.auth import MentorOrAdmin
from app.modules.profiles import service as profiles
from app.modules.profiles.schemas import StudentView

router = APIRouter(prefix="/students", tags=["students"])


@router.get("/{student_id}")
def read_student(student_id: int, viewer: MentorOrAdmin, db: DbDep) -> StudentView:
    """Admins see any student. A mentor sees only students who sent them a request or share a mentorship
    with them (403 otherwise)."""
    return profiles.student_view(db, viewer, student_id)
