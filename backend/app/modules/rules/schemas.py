from pydantic import ConfigDict, StrictBool, StrictInt, field_validator

from app.common.schemas import Model
from app.modules.rules.constants import RULE_VALUE_MAX, RULE_VALUE_MIN

RuleValue = StrictInt | None


class RulesUpdateIn(Model):
    """Any subset of the rules (PUT /admin/settings). Rules left out keep their value."""

    model_config = ConfigDict(extra="forbid")

    pending_request_limit: RuleValue = None
    request_expiry_days: RuleValue = None
    reminder_first_day: RuleValue = None
    reminder_second_day: RuleValue = None
    rerequest_cooldown_days: RuleValue = None
    default_capacity: RuleValue = None
    max_capacity: RuleValue = None
    ongoing_mentorship_limit: RuleValue = None
    question_min_chars: RuleValue = None
    question_max_chars: RuleValue = None
    feedback_window_days: RuleValue = None
    rating_min_count: RuleValue = None
    inactivity_nudge_days: RuleValue = None
    stale_flag_days: RuleValue = None
    auto_verify_students: StrictBool | None = None  # A switch: true or false (D-17).

    @field_validator("*")
    @classmethod
    def _in_range(cls, value: int | bool | None) -> int | bool | None:
        if isinstance(value, bool):
            return value
        if value is not None and not RULE_VALUE_MIN <= value <= RULE_VALUE_MAX:
            raise ValueError(f"Every setting must be a whole number from {RULE_VALUE_MIN} to {RULE_VALUE_MAX}.")
        return value
