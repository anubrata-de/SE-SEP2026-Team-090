"""Tag rules: admins manage the lists; students and mentors pick active tags for their profiles."""

from collections.abc import Iterable

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.common.locks import get_for_update
from app.errors import ApiError, conflict, not_found
from app.modules.accounts.models import User
from app.modules.audit import service as audit
from app.modules.audit.constants import AuditEntity
from app.modules.tags.constants import ACTIVE, INACTIVE, TAG_NAME_MAX, TAG_NAME_MIN, TagAuditAction, TagType
from app.modules.tags.models import Tag
from app.modules.tags.schemas import TagGroups, TagOut
from app.modules.tags.terms import term_name

_BY_NAME = (func.lower(Tag.name), Tag.id)


def list_active(db: Session, kind: TagType | None = None) -> list[Tag]:
    """Tags anyone can pick, sorted by name."""
    query = select(Tag).where(Tag.active.is_(True)).order_by(*_BY_NAME)
    if kind is not None:
        query = query.where(Tag.type == kind)
    return list(db.scalars(query))


def list_all(db: Session) -> list[Tag]:
    """Every tag, inactive ones included, by type and then name (the admin list)."""
    return list(db.scalars(select(Tag).order_by(Tag.type, *_BY_NAME)))


def _taken(name: str) -> ApiError:
    return conflict("TAG_EXISTS", f"“{name}” already exists in this list.")


def _name_in_use(db: Session, kind: TagType, name: str, except_id: int | None = None) -> bool:
    query = select(Tag.id).where(Tag.type == kind, func.lower(Tag.name) == name.lower())
    if except_id is not None:
        query = query.where(Tag.id != except_id)
    return db.scalar(query) is not None


def _flush_unique(db: Session, name: str) -> None:
    try:
        db.flush()
    except IntegrityError as exc:  # Another admin saved the same name at the same moment.
        db.rollback()
        raise _taken(name) from exc


def create(db: Session, actor: User, kind: TagType, name: str) -> Tag:
    if _name_in_use(db, kind, name):
        raise _taken(name)
    tag = Tag(type=kind, name=name, active=True)
    db.add(tag)
    _flush_unique(db, name)
    audit.record(
        db, actor_id=actor.id, entity=AuditEntity.TAG, entity_id=tag.id, action=TagAuditAction.CREATE, to_status=ACTIVE
    )
    db.commit()
    return tag


def student_term(db: Session, student: User, kind: TagType, raw: str) -> Tag:
    """The active tag for a term a student typed: an existing one with the same normalized name, or a new one (D-18)."""
    name = term_name(raw)
    if not TAG_NAME_MIN <= len(name) <= TAG_NAME_MAX or not name.isprintable() or not any(c.isalnum() for c in name):
        message = "Enter a term with a letter or number and 2 to 40 characters after normalization."
        raise ApiError(400, "VALIDATION", message, {"name": message})

    # Older admin labels may use a plural or an abbreviation. Preserve their profile links.
    candidates = select(Tag).where(Tag.type == kind).order_by(Tag.active.desc(), Tag.id)
    for tag in db.scalars(candidates):
        if term_name(tag.name) == name:
            if not tag.active:
                raise conflict("TAG_INACTIVE", "This term has been retired.")
            return tag
    try:
        return create(db, student, kind, name)
    except ApiError as exc:
        if exc.code == "TAG_EXISTS":
            # A simultaneous submission can win the unique insert between lookup and flush.
            winner = db.scalar(select(Tag).where(Tag.type == kind, Tag.name == name, Tag.active.is_(True)))
            if winner is not None:
                return winner
        raise


def update(db: Session, admin: User, tag_id: int, name: str | None, active: bool | None) -> Tag:
    """Rename a tag, or switch it on or off. Each change writes its own audit row."""
    tag = get_for_update(db, Tag, tag_id)
    if tag is None:
        raise not_found("That tag")

    if name is not None and name != tag.name:
        if _name_in_use(db, tag.type, name, except_id=tag.id):
            raise _taken(name)
        audit.record(
            db,
            actor_id=admin.id,
            entity=AuditEntity.TAG,
            entity_id=tag.id,
            action=TagAuditAction.RENAME,
            from_status=tag.name,
            to_status=name,
        )
        tag.name = name

    if active is not None and active != tag.active:
        audit.record(
            db,
            actor_id=admin.id,
            entity=AuditEntity.TAG,
            entity_id=tag.id,
            action=TagAuditAction.ACTIVATE if active else TagAuditAction.DEACTIVATE,
            from_status=ACTIVE if tag.active else INACTIVE,
            to_status=ACTIVE if active else INACTIVE,
        )
        tag.active = active

    _flush_unique(db, tag.name)
    db.commit()
    return tag


def resolve_for_profile(db: Session, tag_ids: Iterable[int]) -> list[Tag]:
    """The tags a profile save asks for, duplicates dropped. Unknown or inactive ones are refused (400)."""
    wanted = list(dict.fromkeys(tag_ids))
    found = {tag.id: tag for tag in db.scalars(select(Tag).where(Tag.id.in_(wanted)))} if wanted else {}
    if any(tag_id not in found or not found[tag_id].active for tag_id in wanted):
        message = "Pick tags from the list."
        raise ApiError(400, "VALIDATION", message, {"tag_ids": message})
    return [found[tag_id] for tag_id in wanted]


def group(tags: Iterable[Tag]) -> TagGroups:
    ordered = sorted(tags, key=lambda tag: (tag.name.lower(), tag.id))
    by_type = {kind: [TagOut.model_validate(tag) for tag in ordered if tag.type == kind] for kind in TagType}
    return TagGroups(pathways=by_type[TagType.PATHWAY], domains=by_type[TagType.DOMAIN], skills=by_type[TagType.SKILL])
