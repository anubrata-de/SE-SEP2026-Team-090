"""Reading the rule values. Handlers read them on every call, so an admin's change applies from the next request."""

from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.rules.constants import DEFAULT_RULES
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
