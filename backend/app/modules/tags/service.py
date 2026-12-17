"""Tag rules: admins manage the lists; students and mentors pick active tags for their profiles."""

import re
from collections.abc import Iterable

from sqlalchemy import delete, func, select, update as sql_update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.common.locks import get_for_update
from app.errors import ApiError, conflict, not_found
from app.modules.accounts.models import User
from app.modules.audit import service as audit
from app.modules.audit.constants import AuditEntity
from app.modules.discovery import embeddings
from app.modules.profiles.models import ProfileTag
from app.modules.requests.models import MentoringRequest
from app.modules.tags import duplicates
from app.modules.tags.constants import (
    ACTIVE,
    DUPLICATES_LIMIT,
    INACTIVE,
    TAG_NAME_MAX,
    TAG_NAME_MIN,
    TERM_MATCH_LIMIT,
    TERM_MATCH_MEANING_MIN,
    TERM_MATCH_MODEL_MIN_LETTERS,
    TagAuditAction,
    TagType,
)
from app.modules.tags.models import Tag, TagMerge, TagPairDismissal
from app.modules.tags.schemas import MergeTagOut, PossibleDuplicateOut, TagGroups, TagOut, TagUsageOut, TermMatchesOut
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


def _valid_term(name: str) -> bool:
    return TAG_NAME_MIN <= len(name) <= TAG_NAME_MAX and name.isprintable() and any(c.isalnum() for c in name)


def _known_term(db: Session, kind: TagType, name: str) -> tuple[Tag | None, bool]:
    """The active tag for a normalized term, if any, and whether the term was retired instead.

    Older admin labels may use a plural or an abbreviation, so tags are compared by their own normalized names. A
    merged term leads to the tag it was merged into.
    """
    candidates = select(Tag).where(Tag.type == kind).order_by(Tag.active.desc(), Tag.id)
    for tag in db.scalars(candidates):
        if term_name(tag.name) == name:
            if tag.active:
                return tag, False
            merge = db.get(TagMerge, tag.id)
            kept = db.get(Tag, merge.into_tag_id) if merge is not None else None
            return (kept, False) if kept is not None and kept.active else (None, True)
    return None, False


def student_term(db: Session, student: User, kind: TagType, raw: str) -> Tag:
    """The active tag for a term a student typed: an existing one with the same normalized name, or a new one (D-18)."""
    name = term_name(raw)
    if not _valid_term(name):
        message = "Enter a term with a letter or number and 2 to 40 characters after normalization."
        raise ApiError(400, "VALIDATION", message, {"name": message})

    known, retired = _known_term(db, kind, name)
    if known is not None:
        return known
    if retired:
        raise conflict("TAG_INACTIVE", "This term has been retired.")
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
        if active:  # Switched back on, a merged tag is its own term again.
            db.execute(delete(TagMerge).where(TagMerge.tag_id == tag.id))

    _flush_unique(db, tag.name)
    db.commit()
    return tag


def term_matches(db: Session, kind: TagType, typed: str, model_dir: str) -> TermMatchesOut:
    """Existing tags for what a student is typing, best first, and the term "Add" would save (docs/TAGS.md).

    In order: the tag with the same term; tags whose name starts with the text; tags with a word that does; then
    tags that may be the same thing (the duplicate signals, and closeness in meaning from the model when the text
    is long enough to mean something). frontend/src/mocks/tagMatches.ts follows the same order without the model.
    """
    typed = " ".join(typed.split())
    if not typed:
        return TermMatchesOut(term=None, can_add=False, suggestions=[])
    name = term_name(typed)
    valid = _valid_term(name)
    known, retired = _known_term(db, kind, name) if valid else (None, False)
    active = list_active(db, kind)
    model = embeddings.load(model_dir) if len(duplicates.letters(typed)) >= TERM_MATCH_MODEL_MIN_LETTERS else None
    cosines = None
    if model is not None and active:
        vectors = model.embed([typed] + [tag.name for tag in active])
        cosines = vectors[1:] @ vectors[0]

    start, term = typed.lower(), name.lower()
    ranked: list[tuple[int, float, int, str, Tag]] = []
    for i, tag in enumerate(active):
        lower = tag.name.lower()
        if known is not None and tag.id == known.id:
            tier, score = 0, 1.0
        elif lower.startswith((start, term)):
            tier, score = 1, 1.0
        elif any(word.startswith(start) for word in re.split(r"[^a-z0-9+#]+", lower)):
            tier, score = 2, 1.0
        else:
            likeness = duplicates.likeness(typed, tag.name)
            meaning = float(cosines[i]) if cosines is not None else 0.0
            score = max(likeness.score if likeness else 0.0, meaning if meaning >= TERM_MATCH_MEANING_MIN else 0.0)
            if not score:
                continue
            tier = 3
        ranked.append((tier, -score, len(tag.name), lower, tag))
    ranked.sort(key=lambda row: row[:4])
    return TermMatchesOut(
        term=name if valid else None,
        can_add=valid and known is None and not retired,
        suggestions=[TagOut.model_validate(row[-1]) for row in ranked[:TERM_MATCH_LIMIT]],
    )


def _uses(db: Session) -> dict[int, int]:
    counts = db.execute(select(ProfileTag.tag_id, func.count()).group_by(ProfileTag.tag_id))
    return {tag_id: count for tag_id, count in counts.tuples()}


def possible_duplicates(db: Session, model_dir: str) -> list[PossibleDuplicateOut]:
    """Pairs of active tags of one type that may name the same thing, strongest first, leaving out pairs an
    admin said are different. Without the text model, only the spelling signals count."""
    active = list_active(db)
    uses = _uses(db)
    dismissed = set(db.execute(select(TagPairDismissal.tag_id, TagPairDismissal.other_tag_id)).tuples())
    model = embeddings.load(model_dir)
    found: list[PossibleDuplicateOut] = []
    for kind in TagType:
        of_kind = [tag for tag in active if tag.type == kind]
        for i, j, likeness in duplicates.find([tag.name for tag in of_kind], model):
            pair = sorted((of_kind[i], of_kind[j]), key=lambda tag: (-uses.get(tag.id, 0), tag.id))
            if (min(tag.id for tag in pair), max(tag.id for tag in pair)) in dismissed:
                continue
            found.append(
                PossibleDuplicateOut(
                    tags=[TagUsageOut(**TagOut.model_validate(tag).model_dump(), uses=uses.get(tag.id, 0)) for tag in pair],
                    signal=likeness.signal,
                    score=round(likeness.score, 2),
                )
            )
    found.sort(key=lambda duplicate: (-duplicate.score, duplicate.tags[0].name.lower(), duplicate.tags[1].name.lower()))
    return found[:DUPLICATES_LIMIT]


def _two_tags(db: Session, first_id: int, second_id: int, field: str) -> tuple[Tag, Tag]:
    """Both tags, locked in id order, or 400 for one tag twice and 404 for a missing one."""
    if first_id == second_id:
        message = "Choose two different tags."
        raise ApiError(400, "VALIDATION", message, {field: message})
    locked = {ident: get_for_update(db, Tag, ident) for ident in sorted((first_id, second_id))}
    first, second = locked[first_id], locked[second_id]
    if first is None or second is None:
        raise not_found("That tag")
    if first.type != second.type:
        message = "Tags must be in the same list."
        raise ApiError(400, "VALIDATION", message, {field: message})
    return first, second


def merge(db: Session, admin: User, tag_id: int, into_id: int) -> MergeTagOut:
    """Merges one tag into another of its type: profiles with it get the kept tag instead, requests that named
    it as their decision name the kept tag, and it is switched off. A student who types its name later gets
    the kept tag. Refused (409 TAG_INACTIVE) when the tag to keep is switched off."""
    merged, kept = _two_tags(db, tag_id, into_id, "into_id")
    if not kept.active:
        raise conflict("TAG_INACTIVE", f"Switch on “{kept.name}” before merging into it.")

    has_kept = select(ProfileTag.user_id).where(ProfileTag.tag_id == kept.id)
    moved = db.execute(
        sql_update(ProfileTag)
        .where(ProfileTag.tag_id == merged.id, ProfileTag.user_id.not_in(has_kept))
        .values(tag_id=kept.id)
        .execution_options(synchronize_session=False)
    ).rowcount
    db.execute(delete(ProfileTag).where(ProfileTag.tag_id == merged.id).execution_options(synchronize_session=False))
    db.execute(
        sql_update(MentoringRequest)
        .where(MentoringRequest.decision_tag_id == merged.id)
        .values(decision_tag_id=kept.id)
        .execution_options(synchronize_session=False)
    )
    # Tags merged into this one now lead to the kept tag, so a merge is always one step.
    db.execute(sql_update(TagMerge).where(TagMerge.into_tag_id == merged.id).values(into_tag_id=kept.id))
    db.execute(delete(TagMerge).where(TagMerge.tag_id == merged.id))
    db.add(TagMerge(tag_id=merged.id, into_tag_id=kept.id, merged_by=admin.id))
    audit.record(
        db,
        actor_id=admin.id,
        entity=AuditEntity.TAG,
        entity_id=merged.id,
        action=TagAuditAction.MERGE,
        from_status=merged.name,
        to_status=kept.name,
        reason=f"Merged into tag {kept.id}; {moved} profiles moved.",
    )
    merged.active = False
    try:
        db.flush()
    except IntegrityError as exc:  # A profile gained the kept tag while the merge ran.
        db.rollback()
        raise conflict("TAG_BUSY", "Profiles changed during the merge. Try again.") from exc
    db.commit()
    return MergeTagOut(kept=TagOut.model_validate(kept), merged=TagOut.model_validate(merged), profiles_moved=moved)


def dismiss_duplicate(db: Session, admin: User, tag_ids: list[int]) -> None:
    """Marks two tags as not the same, so they leave the possible-duplicates list. Saying it twice is fine."""
    first, second = _two_tags(db, tag_ids[0], tag_ids[1], "tag_ids")
    low, high = sorted((first.id, second.id))
    if db.get(TagPairDismissal, (low, high)) is None:
        db.add(TagPairDismissal(tag_id=low, other_tag_id=high, dismissed_by=admin.id))
    db.commit()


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
