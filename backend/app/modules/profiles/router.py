"""The logged-in student's or mentor's own profile (E2)."""

from fastapi import APIRouter

from app.deps import DbDep
from app.middlewares.auth import MentorUser, StudentUser
from app.modules.profiles import service as profiles
from app.modules.profiles.schemas import (
    AvailabilityIn,
    MentorProfileIn,
    MentorProfileOut,
    StudentProfileIn,
    StudentProfileOut,
)

router = APIRouter(prefix="/me", tags=["profiles"])


@router.get("/student-profile")
def read_student_profile(user: StudentUser, db: DbDep) -> StudentProfileOut:
    return profiles.student_profile(db, user)


@router.put("/student-profile")
def update_student_profile(body: StudentProfileIn, user: StudentUser, db: DbDep) -> StudentProfileOut:
    """Level, expected graduation, summary (cut to 600 characters) and active tags. A saved change counts
    as a profile edit (D-11)."""
    return profiles.update_student_profile(db, user, body)


@router.get("/mentor-profile")
def read_mentor_profile(user: MentorUser, db: DbDep) -> MentorProfileOut:
    return profiles.mentor_profile(db, user)


@router.put("/mentor-profile")
def update_mentor_profile(body: MentorProfileIn, user: MentorUser, db: DbDep) -> MentorProfileOut:
    """The application's checks, plus active tags and an optional career path (at most 8 steps), which
    replaces the old one when given. A saved change counts as a profile edit (D-11)."""
    return profiles.update_mentor_profile(db, user, body)


@router.patch("/mentor-profile/availability")
def update_availability(body: AvailabilityIn, user: MentorUser, db: DbDep) -> MentorProfileOut:
    """Capacity from 1 to the max_capacity setting, and whether new requests are welcome."""
    return profiles.update_availability(db, user, body)
