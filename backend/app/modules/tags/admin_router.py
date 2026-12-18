"""Admins manage the pathway, domain and skill lists."""

from fastapi import APIRouter, status

from app.deps import DbDep, SettingsDep
from app.middlewares.auth import AdminUser
from app.modules.tags import service as tags
from app.modules.tags.schemas import (
    CreateTagIn,
    DismissDuplicateIn,
    MergeTagIn,
    MergeTagOut,
    PossibleDuplicateOut,
    TagOut,
    UpdateTagIn,
)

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


@router.get("/tags/duplicates")
def possible_duplicate_tags(_: AdminUser, db: DbDep, settings: SettingsDep) -> list[PossibleDuplicateOut]:
    """Up to 50 pairs of active tags of one type that may name the same thing, strongest first, with the reason
    and how many profiles have each (the more used first). Leaves out pairs marked as not the same. Uses the
    local text model for meaning when it has been downloaded, and spelling alone otherwise."""
    return tags.possible_duplicates(db, settings.embedding_model_dir)


@router.post("/tags/duplicates/dismissals", status_code=status.HTTP_204_NO_CONTENT)
def dismiss_duplicate_tags(body: DismissDuplicateIn, admin: AdminUser, db: DbDep) -> None:
    """Two tags are not the same: they leave the possible-duplicates list for good. 400 for one tag twice or
    tags of different types, 404 for a missing tag."""
    tags.dismiss_duplicate(db, admin, body.tag_ids)


@router.post("/tags/{tag_id}/merge")
def merge_tag(tag_id: int, body: MergeTagIn, admin: AdminUser, db: DbDep) -> MergeTagOut:
    """Merge a tag into another of its type, which is kept. Profiles with the merged tag get the kept one,
    requests that named it as their decision name the kept one, and the merged tag is switched off and
    audited. A student who types its name later gets the kept tag. 400 for the same tag or tags of different
    types, 404 for a missing tag, 409 TAG_INACTIVE when the tag to keep is switched off."""
    return tags.merge(db, admin, tag_id, body.into_id)
