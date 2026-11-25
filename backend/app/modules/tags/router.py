"""The tags students and mentors can pick."""

from fastapi import APIRouter

from app.deps import DbDep
from app.middlewares.auth import CurrentUser
from app.modules.tags import service as tags
from app.modules.tags.constants import TagType
from app.modules.tags.schemas import TagOut

router = APIRouter(prefix="/tags", tags=["tags"])


@router.get("")
def list_tags(_: CurrentUser, db: DbDep, type: TagType | None = None) -> list[TagOut]:  # noqa: A002 (the contract's name)
    """Active tags sorted by name, optionally of one type."""
    return [TagOut.model_validate(tag) for tag in tags.list_active(db, type)]
