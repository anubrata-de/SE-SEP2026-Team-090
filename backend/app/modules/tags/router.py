"""The tags students and mentors can pick."""

from typing import Annotated, Literal

from fastapi import APIRouter, Query

from app.deps import DbDep, SettingsDep
from app.middlewares.auth import CurrentUser, StudentUser
from app.modules.tags import service as tags
from app.modules.tags.constants import TagType
from app.modules.tags.schemas import StudentTermIn, TagOut, TermMatchesOut

router = APIRouter(prefix="/tags", tags=["tags"])


@router.get("")
def list_tags(_: CurrentUser, db: DbDep, type: TagType | None = None) -> list[TagOut]:  # noqa: A002 (the contract's name)
    """Active tags sorted by name, optionally of one type."""
    return [TagOut.model_validate(tag) for tag in tags.list_active(db, type)]


@router.post("")
def add_student_term(body: StudentTermIn, student: StudentUser, db: DbDep) -> TagOut:
    """Create or reuse an active interest or skill by its normalized English noun phrase."""
    return TagOut.model_validate(tags.student_term(db, student, body.type, body.name))


@router.get("/matches")
def match_student_term(
    student: StudentUser,
    db: DbDep,
    settings: SettingsDep,
    type: Literal[TagType.DOMAIN, TagType.SKILL],  # noqa: A002 (the contract's name)
    q: Annotated[str, Query(max_length=160)] = "",
) -> TermMatchesOut:
    """Up to 6 active interests or skills for what a student is typing, best first: the same term, then names
    that start with the text, then names with a word that does, then tags that may be the same thing. `term` is
    what adding the text would save, and `can_add` is false when a tag already has that term or it was retired."""
    return tags.term_matches(db, type, q, settings.embedding_model_dir)
