"""Reading and changing the rule values (R14, D-09).

Handlers read the rules on every call, so an admin's change applies from the next request. A change
doesn't rewrite existing data: a mentor above a lowered max_capacity keeps their capacity until they
change it.
"""

from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.common.locks import advisory_lock
from app.errors import ApiError
from app.modules.accounts.models import User
from app.modules.audit import service as audit
from app.modules.audit.constants import AuditEntity
from app.modules.rules.constants import DEFAULT_RULES, RULES_LOCK_KEY, SET_ACTION, SETTING_ENTITY_ID
from app.modules.rules.models import RuleSetting


class Rules(BaseModel):
    """The current value of every rule. Field names match the frontend's Settings type."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    pending_request_limit: int
    request_expiry_days: int
    reminder_first_day: int
    reminder_second_day: int
    rerequest_cooldown_days: int
    default_capacity: int
    max_capacity: int
    ongoing_mentorship_limit: int
    question_min_chars: int
    question_max_chars: int
    feedback_window_days: int
    rating_min_count: int
    inactivity_nudge_days: int
    stale_flag_days: int


def get_rules(db: Session) -> Rules:
    stored = {key: value for key, value in db.execute(select(RuleSetting.key, RuleSetting.value)) if key in DEFAULT_RULES}
    return Rules(**{**DEFAULT_RULES, **stored})


def _refuse(field: str, message: str) -> ApiError:
    return ApiError(400, "VALIDATION", message, {field: message})


def check_consistent(rules: Rules) -> None:
    """Rules that depend on each other must stay in order (frontend/src/mocks/README.md "Rule settings")."""
    if rules.question_min_chars >= rules.question_max_chars:
        raise _refuse("question_min_chars", "The minimum question length must be below the maximum.")
    if rules.default_capacity > rules.max_capacity:
        raise _refuse("default_capacity", "The default capacity can't be above the maximum.")
    if not rules.reminder_first_day < rules.reminder_second_day < rules.request_expiry_days:
        raise _refuse("reminder_first_day", "Reminders must fall in order, before the request expires.")
    if rules.inactivity_nudge_days >= rules.stale_flag_days:
        raise _refuse("inactivity_nudge_days", "The nudge must come before a mentorship is flagged as stale.")


def update_rules(db: Session, admin: User, changes: dict[str, int]) -> Rules:
    """Saves the changed rules. Each changed value gets its own audit row: SET <key>, old → new."""
    advisory_lock(db, RULES_LOCK_KEY)
    current = get_rules(db)
    updated = current.model_copy(update=changes)
    check_consistent(updated)

    for key, value in changes.items():
        old = getattr(current, key)
        if value == old:
            continue
        row = db.get(RuleSetting, key)
        if row is None:
            db.add(RuleSetting(key=key, value=value, updated_by_id=admin.id))
        else:
            row.value = value
            row.updated_by_id = admin.id
        audit.record(
            db,
            actor_id=admin.id,
            entity=AuditEntity.SETTING,
            entity_id=SETTING_ENTITY_ID,
            action=f"{SET_ACTION} {key}",
            from_status=str(old),
            to_status=str(value),
        )
    db.commit()
    return updated
