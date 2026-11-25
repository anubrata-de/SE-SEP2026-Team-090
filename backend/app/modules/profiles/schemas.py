"""Profile request and response bodies. Field names match frontend/src/types/models.ts."""

from pydantic import Field, ValidationInfo, field_validator

from app.common.clock import utcnow
from app.common.schemas import Model
from app.modules.profiles.constants import (
    CAREER_EARLIEST_YEAR,
    CAREER_MAX_STEPS,
    CAREER_ORGANISATION_MAX,
    CAREER_ORGANISATION_MIN,
    CAREER_SUMMARY_MAX,
    CAREER_TITLE_MAX,
    CAREER_TITLE_MIN,
    CURRENT_ROLE_MAX,
    CURRENT_ROLE_MIN,
    EXPECTED_GRADUATION_PATTERN,
    EXPERIENCE_MAX,
    EXPERIENCE_MIN,
    FIRST_GRADUATION_YEAR,
    ORGANISATION_MAX,
    ORGANISATION_MIN,
    STUDENT_SUMMARY_MAX,
    CareerKind,
    ModesOffered,
    StudentLevel,
)
from app.modules.tags.schemas import TagGroups

# ---- Career path -------------------------------------------------------------------------


class CareerEntry(Model):
    """One step on a student's or mentor's career timeline, shown on their profile."""

    kind: CareerKind
    title: str = Field(min_length=CAREER_TITLE_MIN, max_length=CAREER_TITLE_MAX)
    organisation: str = Field(min_length=CAREER_ORGANISATION_MIN, max_length=CAREER_ORGANISATION_MAX)
    start_year: int
    end_year: int | None = None
    summary: str = Field(default="", max_length=CAREER_SUMMARY_MAX)

    @field_validator("start_year")
    @classmethod
    def _start(cls, year: int) -> int:
        this_year = utcnow().year
        if not CAREER_EARLIEST_YEAR <= year <= this_year:
            raise ValueError(f"Choose a start year from {CAREER_EARLIEST_YEAR} to {this_year}.")
        return year

    @field_validator("end_year")
    @classmethod
    def _end(cls, year: int | None, info: ValidationInfo) -> int | None:
        if year is None:
            return None
        this_year = utcnow().year
        start = info.data.get("start_year", CAREER_EARLIEST_YEAR)
        if not start <= year <= this_year:
            raise ValueError(f"Choose an end year from {start} to {this_year}, or leave it empty while it's current.")
        return year


def _at_most_steps(career: list[CareerEntry] | None) -> list[CareerEntry] | None:
    if career is not None and len(career) > CAREER_MAX_STEPS:
        raise ValueError(f"Add at most {CAREER_MAX_STEPS} steps to your timeline.")
    return career


# ---- Students ----------------------------------------------------------------------------


class StudentProfileIn(Model):
    level: StudentLevel
    expected_graduation: str = Field(pattern=EXPECTED_GRADUATION_PATTERN)
    summary: str = ""
    # Replaces the whole experience timeline when given; left unchanged when omitted.
    career: list[CareerEntry] | None = None
    tag_ids: list[int]

    _career = field_validator("career")(_at_most_steps)

    @field_validator("summary")
    @classmethod
    def _cut(cls, summary: str) -> str:
        return summary[:STUDENT_SUMMARY_MAX]


class StudentProfileOut(TagGroups):
    user_id: int
    level: StudentLevel
    expected_graduation: str
    summary: str
    career: list[CareerEntry]


class StudentView(TagGroups):
    """What a mentor or admin sees about a student: never contact details (R7)."""

    id: int
    name: str
    level: StudentLevel
    expected_graduation: str
    summary: str
    career: list[CareerEntry]


# ---- Mentors -----------------------------------------------------------------------------


class MentorDetailsIn(Model):
    """What a mentor says about themselves: the same checks on the application and on every profile save."""

    graduation_year: int
    current_role: str = Field(min_length=CURRENT_ROLE_MIN, max_length=CURRENT_ROLE_MAX)
    organisation: str = Field(min_length=ORGANISATION_MIN, max_length=ORGANISATION_MAX)
    experience: str = Field(min_length=EXPERIENCE_MIN, max_length=EXPERIENCE_MAX)
    modes_offered: ModesOffered

    @field_validator("graduation_year")
    @classmethod
    def _graduated(cls, year: int) -> int:
        this_year = utcnow().year
        if not FIRST_GRADUATION_YEAR <= year <= this_year:
            raise ValueError(f"Choose a graduation year from {FIRST_GRADUATION_YEAR} to {this_year}.")
        return year


class MentorProfileIn(MentorDetailsIn):
    # Replaces the whole career path when given; left unchanged when omitted.
    career: list[CareerEntry] | None = None
    tag_ids: list[int]

    _career = field_validator("career")(_at_most_steps)


class AvailabilityIn(Model):
    capacity: int | None = None
    accepting_requests: bool | None = None


class MentorProfileOut(TagGroups):
    user_id: int
    graduation_year: int
    current_role: str
    organisation: str
    experience: str
    career: list[CareerEntry]
    modes_offered: ModesOffered
    capacity: int
    accepting_requests: bool
    places_used: int
