"""Admins manage the pathway, domain and skill lists."""

from fastapi import APIRouter, status

from app.deps import DbDep
from app.middlewares.auth import AdminUser
from app.modules.tags import service as tags
from app.modules.tags.schemas import CreateTagIn, TagOut, UpdateTagIn

router = APIRouter()


@router.get("/tags")
def list_all_tags(_: AdminUser, db: DbDep) -> list[TagOut]:
    """Every tag, inactive ones included, by type and then name."""
    return [TagOut.model_validate(tag) for tag in tags.list_all(db)]


@router.post("/tags", status_code=status.HTTP_201_CREATED)
def create_tag(body: CreateTagIn, admin: AdminUser, db: DbDep) -> TagOut:
    """409 TAG_EXISTS if the type already has this name, ignoring case."""
    return TagOut.model_validate(tags.create(db, admin, body.type, body.name))


@router.patch("/tags/{tag_id}")
def update_tag(tag_id: int, body: UpdateTagIn, admin: AdminUser, db: DbDep) -> TagOut:
    """Rename a tag, or switch it off and on. An inactive tag stays on profiles but can't be picked."""
    return TagOut.model_validate(tags.update(db, admin, tag_id, body.name, body.active))
