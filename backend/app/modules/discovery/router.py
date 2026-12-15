"""Finding mentors (E3): search, suggestions and a mentor's page."""

from typing import Annotated

from fastapi import APIRouter, Query

from app.common.pagination import MAX_PAGE_SIZE, Page
from app.deps import DbDep, DueJobs
from app.middlewares.auth import AnyRole, StudentOrAdmin, StudentUser
from app.modules.discovery import service as discovery
from app.modules.discovery.constants import MENTORS_PAGE_SIZE, SEARCH_TEXT_MAX, MentorSort
from app.modules.discovery.schemas import MentorCard, MentorDetail, MentorSuggestion
from app.modules.profiles.constants import Mode

router = APIRouter(prefix="/mentors", tags=["mentors"], dependencies=[DueJobs])


@router.get("")
def list_mentors(
    viewer: AnyRole,
    db: DbDep,
    q: Annotated[str | None, Query(max_length=SEARCH_TEXT_MAX, description="Every word must appear somewhere")] = None,
    pathway: int | None = None,
    domain: int | None = None,
    skill: int | None = None,
    mode: Mode | None = None,
    sort: MentorSort = MentorSort.BEST,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=MAX_PAGE_SIZE)] = MENTORS_PAGE_SIZE,
) -> Page[MentorCard]:
    """Verified, active, visible mentors (R5), other than the caller. For students and admins, and for verified
    mentors picking someone to refer a student to (D-15); any other mentor gets `NOT_VERIFIED`. Full mentors and
    those not accepting requests still appear, labelled through `availability`. For a student, each card's
    `relationship` says whether they already have a pending request, a mentorship or a cooldown with that mentor."""
    search = discovery.MentorSearch(
        q=q, pathway=pathway, domain=domain, skill=skill, mode=mode, sort=sort, page=page, page_size=page_size
    )
    return discovery.list_mentors(db, viewer, search)


@router.get("/suggestions")
def suggest_mentors(student: StudentUser, db: DbDep) -> list[MentorSuggestion]:
    """Up to 3 open mentors who share active tags with you or work in a related field, ranked by weighted
    cosine similarity. A related term, such as Data science and an AI engineer, counts for part of a shared tag.

    Each `score` is the weighted overlap of shared active tags (3 per pathway, 2 per domain, 1 per skill), so
    it's 0 for a mentor who is only related. Each suggestion has up to 4 reasons, shared tags first.
    """
    return discovery.suggestions(db, student)


@router.get("/{mentor_id}")
def read_mentor(mentor_id: int, viewer: StudentOrAdmin, db: DbDep) -> MentorDetail:
    """A mentor's page: the card plus experience, career path, rating, reply time, and for a student,
    whether they can send a request now (`request_eligibility`) and whether the ongoing limit is reached."""
    return discovery.mentor_detail(db, viewer, mentor_id)
